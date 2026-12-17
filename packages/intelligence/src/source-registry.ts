import crypto from 'node:crypto';
import type { VerbDatabase } from '@verb/database';
import type {
  AssistantLanguage,
  ContextSourceRecord,
  ConversationMessageRecord,
  ConversationRecord,
  IntelligenceTaskMode,
} from '@verb/shared-types';

interface EphemeralConversationSlot {
  conversation: ConversationRecord;
  messages: ConversationMessageRecord[];
  sources: ContextSourceRecord[];
}

/**
 * Coordinates conversation, message, and context source storage.
 * Conversations marked `isEphemeral` OR opened from a Private Window stay strictly
 * in volatile memory and are never written to SQLite.
 */
export class SourceAndConversationStore {
  private readonly ephemeralByProfile = new Map<string, Map<string, EphemeralConversationSlot>>();

  constructor(private readonly database: VerbDatabase) {}

  private getEphemeralMap(profileId: string): Map<string, EphemeralConversationSlot> {
    let map = this.ephemeralByProfile.get(profileId);
    if (!map) {
      map = new Map();
      this.ephemeralByProfile.set(profileId, map);
    }
    return map;
  }

  createConversation(
    profileId: string,
    options: {
      title?: string;
      isEphemeral?: boolean;
      isPrivateWindow?: boolean;
      taskMode?: IntelligenceTaskMode;
      languagePref?: AssistantLanguage;
    }
  ): ConversationRecord {
    const forceEphemeral = Boolean(options.isPrivateWindow || options.isEphemeral);
    if (!forceEphemeral) {
      return this.database.createConversation(profileId, {
        title: options.title,
        isEphemeral: false,
        taskMode: options.taskMode,
        languagePref: options.languagePref,
      });
    }

    const now = Date.now();
    const record: ConversationRecord = {
      id: `ephem-${crypto.randomUUID().slice(0, 8)}`,
      profileId,
      title: (options.title?.trim() || (options.isPrivateWindow ? 'Private Session' : 'Ephemeral Chat')).slice(0, 120),
      isEphemeral: true,
      taskMode: options.taskMode ?? 'chat',
      languagePref: options.languagePref ?? 'en',
      createdAt: now,
      updatedAt: now,
    };
    this.getEphemeralMap(profileId).set(record.id, {
      conversation: record,
      messages: [],
      sources: [],
    });
    return record;
  }

  listConversations(profileId: string, isPrivateWindow: boolean, search?: string): ConversationRecord[] {
    const ephem = Array.from(this.getEphemeralMap(profileId).values()).map((s) => s.conversation);
    const persistent = isPrivateWindow ? [] : this.database.listConversations(profileId, search);
    const needle = search?.trim().toLowerCase() ?? '';
    const filteredEphem = needle
      ? ephem.filter((c) => c.title.toLowerCase().includes(needle))
      : ephem;
    return [...filteredEphem, ...persistent].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  getConversation(
    profileId: string,
    conversationId: string,
    isPrivateWindow: boolean
  ): ConversationRecord | null {
    const ephem = this.getEphemeralMap(profileId).get(conversationId);
    if (ephem) return ephem.conversation;
    if (isPrivateWindow) return null;
    return (
      this.database
        .listConversations(profileId)
        .find((c) => c.id === conversationId && c.profileId === profileId) ?? null
    );
  }

  renameConversation(
    profileId: string,
    conversationId: string,
    title: string,
    isPrivateWindow: boolean
  ): boolean {
    const clean = title.trim().slice(0, 120);
    if (!clean) return false;
    const ephem = this.getEphemeralMap(profileId).get(conversationId);
    if (ephem) {
      ephem.conversation = { ...ephem.conversation, title: clean, updatedAt: Date.now() };
      return true;
    }
    if (isPrivateWindow) return false;
    return this.database.renameConversation(profileId, conversationId, clean);
  }

  deleteConversation(profileId: string, conversationId: string, isPrivateWindow: boolean): boolean {
    const ephem = this.getEphemeralMap(profileId);
    if (ephem.has(conversationId)) {
      return ephem.delete(conversationId);
    }
    if (isPrivateWindow) return false;
    return this.database.deleteConversation(profileId, conversationId);
  }

  clearAllForProfile(profileId: string, isPrivateWindow: boolean): number {
    const ephem = this.getEphemeralMap(profileId);
    const ephemCount = ephem.size;
    ephem.clear();
    if (isPrivateWindow) return ephemCount;
    return ephemCount + this.database.clearConversations(profileId);
  }

  listMessages(
    profileId: string,
    conversationId: string,
    isPrivateWindow: boolean
  ): ConversationMessageRecord[] {
    const ephem = this.getEphemeralMap(profileId).get(conversationId);
    if (ephem) return [...ephem.messages].sort((a, b) => a.createdAt - b.createdAt);
    if (isPrivateWindow) return [];
    return this.database.listConversationMessages(profileId, conversationId);
  }

  upsertMessage(
    profileId: string,
    conversationId: string,
    msg: ConversationMessageRecord,
    isPrivateWindow: boolean
  ): void {
    const ephem = this.getEphemeralMap(profileId).get(conversationId);
    if (ephem) {
      const idx = ephem.messages.findIndex((m) => m.id === msg.id);
      if (idx >= 0) {
        ephem.messages[idx] = msg;
      } else {
        ephem.messages.push(msg);
      }
      ephem.conversation = { ...ephem.conversation, updatedAt: Date.now() };
      return;
    }
    if (isPrivateWindow) {
      return;
    }
    this.database.upsertConversationMessage(msg);
  }

  deleteMessagesFrom(
    profileId: string,
    conversationId: string,
    fromCreatedAt: number,
    isPrivateWindow: boolean
  ): number {
    const ephem = this.getEphemeralMap(profileId).get(conversationId);
    if (ephem) {
      const before = ephem.messages.length;
      ephem.messages = ephem.messages.filter((m) => m.createdAt < fromCreatedAt);
      return before - ephem.messages.length;
    }
    if (isPrivateWindow) return 0;
    return this.database.deleteMessagesFromCreatedAt(profileId, conversationId, fromCreatedAt);
  }

  listSources(
    profileId: string,
    conversationId: string,
    isPrivateWindow: boolean
  ): ContextSourceRecord[] {
    const ephem = this.getEphemeralMap(profileId).get(conversationId);
    if (ephem) return [...ephem.sources];
    if (isPrivateWindow) return [];
    return this.database.listConversationSources(profileId, conversationId);
  }

  upsertSource(
    profileId: string,
    conversationId: string,
    src: ContextSourceRecord,
    isPrivateWindow: boolean
  ): void {
    const ephem = this.getEphemeralMap(profileId).get(conversationId);
    if (ephem) {
      const idx = ephem.sources.findIndex((s) => s.id === src.id);
      if (idx >= 0) {
        ephem.sources[idx] = src;
      } else {
        ephem.sources.push(src);
      }
      return;
    }
    if (isPrivateWindow) return;
    this.database.upsertConversationSource(conversationId, src);
  }

  deleteSource(
    profileId: string,
    conversationId: string,
    sourceId: string,
    isPrivateWindow: boolean
  ): boolean {
    const ephem = this.getEphemeralMap(profileId).get(conversationId);
    if (ephem) {
      const before = ephem.sources.length;
      ephem.sources = ephem.sources.filter((s) => s.id !== sourceId);
      return ephem.sources.length < before;
    }
    if (isPrivateWindow) return false;
    return this.database.deleteConversationSource(profileId, sourceId);
  }

  clearSources(profileId: string, conversationId: string, isPrivateWindow: boolean): void {
    const current = this.listSources(profileId, conversationId, isPrivateWindow);
    for (const s of current) {
      this.deleteSource(profileId, conversationId, s.id, isPrivateWindow);
    }
  }

  clearEphemeralPrivateSessions(profileId?: string): void {
    if (profileId) {
      this.ephemeralByProfile.delete(profileId);
    } else {
      this.ephemeralByProfile.clear();
    }
  }
}
