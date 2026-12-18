import type {
  VoiceLanguage,
  VoiceNoteRecord,
  VoiceResolvedLanguage,
  VoiceSessionMode,
  VoiceSnapshot,
} from '@verb/shared-types';
import { useBrowserStore } from '../store/useBrowserStore.js';

function adopt(snapshot: VoiceSnapshot): VoiceSnapshot {
  useBrowserStore.getState().setVoiceSnapshot(snapshot);
  return snapshot;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function reportError(err: unknown): null {
  useBrowserStore.getState().setVoiceError(messageOf(err));
  return null;
}

export async function refreshVoiceSnapshot(): Promise<VoiceSnapshot | null> {
  try {
    return adopt(await window.verbBrowser.getVoiceSnapshot());
  } catch (err) {
    return reportError(err);
  }
}

export async function updateVoiceSettings(patch: Partial<VoiceSnapshot['settings']>): Promise<VoiceSnapshot | null> {
  try {
    return adopt(await window.verbBrowser.updateVoiceSettings(patch));
  } catch (err) {
    return reportError(err);
  }
}

export async function enableVoice(): Promise<VoiceSnapshot | null> {
  return updateVoiceSettings({ enabled: true });
}

async function ensureEnabled(): Promise<VoiceSnapshot | null> {
  const current = useBrowserStore.getState().voiceSnapshot ?? (await refreshVoiceSnapshot());
  if (!current) return null;
  if (current.settings.enabled) return current;
  return updateVoiceSettings({ enabled: true });
}

export async function startVoiceMode(
  mode: VoiceSessionMode,
  opts: { trigger?: 'ui' | 'shortcut' | 'push_to_talk'; language?: VoiceLanguage } = {}
): Promise<VoiceSnapshot | null> {
  const current = await ensureEnabled();
  if (!current) return null;
  try {
    return adopt(
      await window.verbBrowser.startVoiceSession({
        mode,
        ...(opts.language ? { language: opts.language } : {}),
        trigger: opts.trigger ?? 'ui',
      })
    );
  } catch (err) {
    return reportError(err);
  }
}

export async function stopVoiceSessionById(sessionId?: string): Promise<VoiceSnapshot | null> {
  const state = useBrowserStore.getState();
  const snap = state.voiceSnapshot;
  const id = sessionId ?? snap?.sessionId ?? snap?.session?.id;
  if (!id) return snap;
  try {
    return adopt(await window.verbBrowser.stopVoiceSession(id));
  } catch (err) {
    return reportError(err);
  }
}

export async function interruptVoiceAction(): Promise<VoiceSnapshot | null> {
  const snap = useBrowserStore.getState().voiceSnapshot;
  try {
    return adopt(
      await window.verbBrowser.interruptVoice({
        ...(snap?.sessionId ? { sessionId: snap.sessionId } : {}),
        reason: 'user_interrupt',
      })
    );
  } catch (err) {
    return reportError(err);
  }
}

export async function toggleVoiceMute(): Promise<VoiceSnapshot | null> {
  const snap = useBrowserStore.getState().voiceSnapshot;
  if (!snap?.sessionId) return snap;
  try {
    return adopt(await window.verbBrowser.setVoiceMuted(!snap.isMuted));
  } catch (err) {
    return reportError(err);
  }
}

export async function toggleVoiceConversation(
  trigger: 'ui' | 'shortcut' = 'ui'
): Promise<VoiceSnapshot | null> {
  const snap = useBrowserStore.getState().voiceSnapshot;
  if (snap?.sessionId && !['ended', 'idle', 'error'].includes(snap.state)) {
    return stopVoiceSessionById(snap.sessionId);
  }
  return startVoiceMode('conversation', { trigger });
}

export async function readAloudAction(
  source: 'selection' | 'article' | 'text',
  text?: string
): Promise<VoiceSnapshot | null> {
  const current = await ensureEnabled();
  if (!current) return null;
  try {
    return adopt(
      await window.verbBrowser.readAloudVoice({
        source,
        ...(text ? { text } : {}),
      })
    );
  } catch (err) {
    return reportError(err);
  }
}

export async function sendVoiceTextAction(
  text: string,
  opts: { sessionId?: string; language?: VoiceLanguage; submit?: boolean } = {}
): Promise<VoiceSnapshot | null> {
  const current = await ensureEnabled();
  if (!current) return null;
  try {
    return adopt(
      await window.verbBrowser.sendVoiceText({
        text,
        submit: opts.submit ?? true,
        ...(opts.sessionId ? { sessionId: opts.sessionId } : {}),
        ...(opts.language ? { language: opts.language } : {}),
      })
    );
  } catch (err) {
    return reportError(err);
  }
}

export async function setVoiceMutedExplicit(muted: boolean): Promise<VoiceSnapshot | null> {
  try {
    return adopt(await window.verbBrowser.setVoiceMuted(muted));
  } catch (err) {
    return reportError(err);
  }
}

export async function setPushToTalkHeld(held: boolean): Promise<VoiceSnapshot | null> {
  try {
    return adopt(await window.verbBrowser.setVoicePushToTalk(held));
  } catch (err) {
    return reportError(err);
  }
}

export async function stopVoiceNotesAction(input: {
  sessionId: string;
  title?: string;
  saveAudio?: boolean;
  tags?: string[];
}): Promise<{ note: VoiceNoteRecord | null; text: string } | null> {
  try {
    const res = await window.verbBrowser.stopVoiceNotesRecording({
      sessionId: input.sessionId,
      ...(input.title ? { title: input.title } : {}),
      saveAudio: Boolean(input.saveAudio),
      ...(input.tags && input.tags.length > 0 ? { tags: input.tags } : {}),
    });
    adopt(res.snapshot);
    return { note: res.note, text: res.text };
  } catch (err) {
    return reportError(err);
  }
}

export async function stopDictationAction(input: {
  sessionId: string;
  save?: boolean;
}): Promise<{ text: string; note: VoiceNoteRecord | null } | null> {
  try {
    const res = await window.verbBrowser.stopVoiceDictation({
      sessionId: input.sessionId,
      save: Boolean(input.save),
    });
    adopt(res.snapshot);
    return { text: res.text, note: res.note };
  } catch (err) {
    return reportError(err);
  }
}

export async function createVoiceNoteAction(input: {
  title?: string;
  transcript: string;
  language?: VoiceResolvedLanguage;
  durationMs?: number;
  tags?: string[];
  sourceUrl?: string | null;
}): Promise<{ note: VoiceNoteRecord | null; snapshot: VoiceSnapshot } | null> {
  try {
    const res = await window.verbBrowser.createVoiceNote(input);
    adopt(res.snapshot);
    return res;
  } catch (err) {
    return reportError(err);
  }
}

export async function updateVoiceNoteAction(input: {
  noteId: string;
  title?: string;
  transcript?: string;
  tags?: string[];
}): Promise<{ note: VoiceNoteRecord | null; snapshot: VoiceSnapshot } | null> {
  try {
    const res = await window.verbBrowser.updateVoiceNote(input);
    adopt(res.snapshot);
    return res;
  } catch (err) {
    return reportError(err);
  }
}

export async function deleteVoiceNoteAction(
  noteId: string
): Promise<{ deleted: boolean; snapshot: VoiceSnapshot } | null> {
  try {
    const res = await window.verbBrowser.deleteVoiceNote(noteId);
    adopt(res.snapshot);
    return res;
  } catch (err) {
    return reportError(err);
  }
}

export async function listVoiceNotesAction(filter: {
  query?: string;
  tag?: string;
  limit?: number;
} = {}): Promise<VoiceNoteRecord[] | null> {
  try {
    return await window.verbBrowser.listVoiceNotes(filter);
  } catch (err) {
    return reportError(err);
  }
}

export async function exportVoiceNoteAction(
  noteId: string,
  format: 'markdown' | 'text'
): Promise<{ saved: boolean; path?: string } | null> {
  try {
    return await window.verbBrowser.exportVoiceNote({ noteId, format });
  } catch (err) {
    return reportError(err);
  }
}

export async function downloadVoiceModelAction(modelId: string): Promise<VoiceSnapshot | null> {
  try {
    return adopt(await window.verbBrowser.downloadVoiceModel(modelId));
  } catch (err) {
    return reportError(err);
  }
}

export async function cancelVoiceModelDownloadAction(modelId: string): Promise<VoiceSnapshot | null> {
  try {
    return adopt(await window.verbBrowser.cancelVoiceModelDownload(modelId));
  } catch (err) {
    return reportError(err);
  }
}

export async function deleteVoiceModelAction(modelId: string): Promise<VoiceSnapshot | null> {
  try {
    return adopt(await window.verbBrowser.deleteVoiceModel(modelId));
  } catch (err) {
    return reportError(err);
  }
}

export async function clearVoiceHistoryAction(includeNotes: boolean): Promise<VoiceSnapshot | null> {
  try {
    return adopt(await window.verbBrowser.clearVoiceHistory(includeNotes));
  } catch (err) {
    return reportError(err);
  }
}
