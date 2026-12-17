import crypto from 'node:crypto';
import type { VerbDatabase } from '@verb/database';
import type {
  AiProviderId,
  AssistantLanguage,
  ContextSourceRecord,
  ConversationMessageRecord,
  ConversationRecord,
  IntelligenceTaskMode,
} from '@verb/shared-types';
import { AssistantError } from './assistant-errors.js';
import { SourceAndConversationStore } from './source-registry.js';

export class ConversationManager {
  public readonly store: SourceAndConversationStore;
  private readonly activeConversationByProfile = new Map<string, string>();

  constructor(private readonly database: VerbDatabase) {
    this.store = new SourceAndConversationStore(database);
  }

  private getScopeKey(profileId: string, isPrivateWindow: boolean): string {
    return `${profileId}::${isPrivateWindow ? 'private' : 'regular'}`;
  }

  getActiveConversationId(profileId: string, isPrivateWindow: boolean): string | null {
    return this.activeConversationByProfile.get(this.getScopeKey(profileId, isPrivateWindow)) ?? null;
  }

  setActiveConversationId(
    profileId: string,
    isPrivateWindow: boolean,
    conversationId: string | null
  ): void {
    const key = this.getScopeKey(profileId, isPrivateWindow);
    if (!conversationId) {
      this.activeConversationByProfile.delete(key);
      return;
    }
    this.activeConversationByProfile.set(key, conversationId);
  }

  ensureActiveConversation(
    profileId: string,
    isPrivateWindow: boolean,
    defaults?: {
      title?: string;
      isEphemeral?: boolean;
      taskMode?: IntelligenceTaskMode;
      languagePref?: AssistantLanguage;
    }
  ): ConversationRecord {
    const existingId = this.getActiveConversationId(profileId, isPrivateWindow);
    if (existingId) {
      const found = this.store.getConversation(profileId, existingId, isPrivateWindow);
      if (found) return found;
    }

    const list = this.store.listConversations(profileId, isPrivateWindow);
    if (list.length > 0 && !defaults?.title) {
      this.setActiveConversationId(profileId, isPrivateWindow, list[0]!.id);
      return list[0]!;
    }

    const created = this.store.createConversation(profileId, {
      title: defaults?.title,
      isEphemeral: isPrivateWindow ? true : defaults?.isEphemeral,
      isPrivateWindow,
      taskMode: defaults?.taskMode,
      languagePref: defaults?.languagePref,
    });
    this.setActiveConversationId(profileId, isPrivateWindow, created.id);
    return created;
  }

  createConversation(
    profileId: string,
    isPrivateWindow: boolean,
    options?: {
      title?: string;
      isEphemeral?: boolean;
      taskMode?: IntelligenceTaskMode;
      languagePref?: AssistantLanguage;
    }
  ): ConversationRecord {
    const created = this.store.createConversation(profileId, {
      ...options,
      isEphemeral: isPrivateWindow ? true : options?.isEphemeral,
      isPrivateWindow,
    });
    this.setActiveConversationId(profileId, isPrivateWindow, created.id);
    return created;
  }

  selectConversation(
    profileId: string,
    isPrivateWindow: boolean,
    conversationId: string
  ): ConversationRecord {
    const conv = this.store.getConversation(profileId, conversationId, isPrivateWindow);
    if (!conv) {
      throw new AssistantError('CONVERSATION_NOT_FOUND', 'Conversation not found in current profile.');
    }
    this.setActiveConversationId(profileId, isPrivateWindow, conv.id);
    return conv;
  }

  createUserMessage(input: {
    conversationId: string;
    profileId: string;
    content: string;
    taskMode: IntelligenceTaskMode;
  }): ConversationMessageRecord {
    return {
      id: `msg-${crypto.randomUUID().slice(0, 10)}`,
      conversationId: input.conversationId,
      profileId: input.profileId,
      role: 'user',
      content: input.content,
      status: 'completed',
      taskMode: input.taskMode,
      citations: [],
      groundingNote: null,
      modelId: null,
      provider: null,
      stats: null,
      error: null,
      createdAt: Date.now(),
    };
  }

  createAssistantPlaceholder(input: {
    conversationId: string;
    profileId: string;
    taskMode: IntelligenceTaskMode;
    modelId: string;
    provider: AiProviderId;
  }): ConversationMessageRecord {
    return {
      id: `msg-${crypto.randomUUID().slice(0, 10)}`,
      conversationId: input.conversationId,
      profileId: input.profileId,
      role: 'assistant',
      content: '',
      status: 'streaming',
      taskMode: input.taskMode,
      citations: [],
      groundingNote: null,
      modelId: input.modelId,
      provider: input.provider,
      stats: null,
      error: null,
      createdAt: Date.now() + 1,
    };
  }

  applyRetentionPolicy(profileId: string, retentionDays: number): number {
    if (retentionDays <= 0) return 0;
    return this.database.purgeExpiredConversations(profileId, retentionDays);
  }

  exportConversationMarkdown(
    profileId: string,
    isPrivateWindow: boolean,
    conversationId: string
  ): { filename: string; markdown: string } {
    const conv = this.store.getConversation(profileId, conversationId, isPrivateWindow);
    if (!conv) {
      throw new AssistantError('CONVERSATION_NOT_FOUND', 'Conversation not found for export.');
    }
    const messages = this.store.listMessages(profileId, conv.id, isPrivateWindow);
    const sources: ContextSourceRecord[] = this.store.listSources(
      profileId,
      conv.id,
      isPrivateWindow
    );

    const lines: string[] = [
      `# Verb Intelligence — ${conv.title}`,
      '',
      `- **Conversation ID:** ${conv.id}`,
      `- **Mode:** ${conv.taskMode}`,
      `- **Ephemeral:** ${conv.isEphemeral ? 'Yes (session-only)' : 'No'}`,
      `- **Exported:** ${new Date().toISOString()}`,
      '',
    ];

    if (sources.length > 0) {
      lines.push('## Attached Sources', '');
      for (const s of sources) {
        lines.push(
          `- **${s.sourceLabel}**: ${s.title}${s.url ? ` (${s.url})` : ''} — ${s.coveragePct}% coverage`
        );
      }
      lines.push('');
    }

    lines.push('## Transcript', '');
    for (const m of messages) {
      const speaker = m.role === 'user' ? 'User' : `Verb (${m.modelId ?? 'local AI'})`;
      lines.push(`### ${speaker} [${m.status}]`);
      lines.push('');
      lines.push(m.content || '_Empty_');
      if (m.groundingNote) {
        lines.push('', `> _Note:_ ${m.groundingNote}`);
      }
      lines.push('');
    }

    const slug = conv.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48);

    return {
      filename: `verb-conversation-${slug || conv.id}.md`,
      markdown: lines.join('\n'),
    };
  }
}
