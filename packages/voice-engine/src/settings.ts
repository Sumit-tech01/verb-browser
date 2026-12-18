import type { VoiceSettings } from '@verb/shared-types';

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  enabled: true,
  setupCompleted: false,
  setupSkipped: false,
  language: 'auto',
  recognitionModelId: 'whisper-base-q5_1',
  synthesisVoice: null,
  speechRate: 180,
  outputVolume: 0.9,
  inputDeviceId: null,
  outputDeviceId: null,
  conversationMode: 'turn_based',
  bargeInEnabled: true,
  sensitivity: 0.55,
  partialTranscripts: true,
  autoSpeakResponses: true,
  autopilotSpokenUpdates: true,
  persistTranscripts: true,
  transcriptRetentionDays: 30,
  retainNoteAudioDefault: false,
  saveDictationHistory: false,
};

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function clamp(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : fallback;
}

function optionalString(value: unknown, fallback: string | null, max: number): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, max);
}

/** Defensive normalization for persisted or IPC-supplied settings. */
export function normalizeVoiceSettings(raw: unknown): VoiceSettings {
  const d = DEFAULT_VOICE_SETTINGS;
  if (!raw || typeof raw !== 'object') return { ...d };
  const r = raw as Record<string, unknown>;
  const language =
    r.language === 'en' || r.language === 'hi' || r.language === 'mr' || r.language === 'auto'
      ? r.language
      : d.language;
  const modelId =
    typeof r.recognitionModelId === 'string' && /^[a-z0-9._-]{1,80}$/i.test(r.recognitionModelId)
      ? r.recognitionModelId
      : d.recognitionModelId;
  const conversationMode =
    r.conversationMode === 'full_duplex_experimental' || r.conversationMode === 'turn_based'
      ? r.conversationMode
      : d.conversationMode;
  return {
    enabled: bool(r.enabled, d.enabled),
    setupCompleted: bool(r.setupCompleted, d.setupCompleted),
    setupSkipped: bool(r.setupSkipped, d.setupSkipped),
    language,
    recognitionModelId: modelId,
    synthesisVoice: optionalString(r.synthesisVoice, d.synthesisVoice, 80),
    speechRate: Math.round(clamp(r.speechRate, d.speechRate, 100, 320)),
    outputVolume: clamp(r.outputVolume, d.outputVolume, 0, 1),
    inputDeviceId: optionalString(r.inputDeviceId, d.inputDeviceId, 200),
    outputDeviceId: optionalString(r.outputDeviceId, d.outputDeviceId, 200),
    conversationMode,
    bargeInEnabled: bool(r.bargeInEnabled, d.bargeInEnabled),
    sensitivity: clamp(r.sensitivity, d.sensitivity, 0, 1),
    partialTranscripts: bool(r.partialTranscripts, d.partialTranscripts),
    autoSpeakResponses: bool(r.autoSpeakResponses, d.autoSpeakResponses),
    autopilotSpokenUpdates: bool(r.autopilotSpokenUpdates, d.autopilotSpokenUpdates),
    persistTranscripts: bool(r.persistTranscripts, d.persistTranscripts),
    transcriptRetentionDays: Math.round(clamp(r.transcriptRetentionDays, d.transcriptRetentionDays, 0, 3650)),
    retainNoteAudioDefault: bool(r.retainNoteAudioDefault, d.retainNoteAudioDefault),
    saveDictationHistory: bool(r.saveDictationHistory, d.saveDictationHistory),
  };
}

export function mergeVoiceSettings(
  current: VoiceSettings,
  patch: Partial<VoiceSettings>
): VoiceSettings {
  return normalizeVoiceSettings({ ...current, ...patch });
}
