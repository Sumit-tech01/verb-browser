import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { VerbDatabase } from '@verb/database';
import type { AssistantSendOptions } from '@verb/intelligence';
import {
  AdaptiveEnergyVad,
  SampleRingBuffer,
  UtteranceBuffer,
  VOICE_SAMPLE_RATE,
  concatInt16,
  encodeWavFromInt16,
  peak,
  rms,
} from '@verb/audio-engine';
import {
  ChunkedTranscriptionSession,
  resolveDetectedLanguage,
  type SpeechRecognizer,
} from '@verb/speech-recognition';
import {
  MacOsSaySynthesizer,
  splitIntoSpeakableSegments,
  supportedTtsLanguages,
  type SpeechSynthesizer,
} from '@verb/speech-synthesis';
import {
  DEFAULT_VOICE_SETTINGS,
  IncrementalSentenceChunker,
  VoiceLatencyTracker,
  VoiceSessionStateMachine,
  VoiceTurnTracker,
  buildObjectiveRevision,
  deriveNoteTitle,
  describeAutopilotProgress,
  extractInlineTags,
  extractAutopilotObjective,
  formatVoiceNoteAsMarkdown,
  formatVoiceNoteAsText,
  hasActiveAutopilot,
  languageLabel,
  mergeVoiceSettings,
  normalizeVoiceSettings,
  normalizeVoiceTags,
  routeVoiceUtterance,
  sanitizeVoiceExportFilename,
  summarizeAutopilotTask,
} from '@verb/voice-engine';
import type {
  ActivePanelId,
  AgentSnapshot,
  AssistantStreamEvent,
  BrowserWindowState,
  ConversationMessageRecord,
  DeterministicCommandType,
  InstalledVoiceModelRecord,
  IntelligenceTaskMode,
  ReaderArticle,
  SecurityGuardState,
  TabSnapshot,
  VoiceDiagnostics,
  VoiceEvent,
  VoiceLanguage,
  VoiceModelDownloadState,
  VoiceNoteRecord,
  VoiceResolvedLanguage,
  VoiceRouteDecision,
  VoiceRouteKind,
  VoiceSessionMode,
  VoiceSessionRecord,
  VoiceSessionState,
  VoiceSettings,
  VoiceSnapshot,
  VoiceTurnRecord,
} from '@verb/shared-types';
import type { VoiceModelManager } from './voice-model-manager.js';

const MAX_AUDIO_CHUNK_SAMPLES = VOICE_SAMPLE_RATE * 2;
const MAX_NOTE_AUDIO_MS = 10 * 60 * 1000;
const MAX_NOTE_AUDIO_SAMPLES = Math.round((MAX_NOTE_AUDIO_MS / 1000) * VOICE_SAMPLE_RATE);
const MAX_READ_ALOUD_CHARS = 30_000;
const SAFE_PROFILE_RE = /^[A-Za-z0-9._-]{1,128}$/;
const SAFE_ID_RE = /^[A-Za-z0-9._-]{1,80}$/;
const DIAGNOSTICS_TTL_MS = 15_000;
const RETENTION_INTERVAL_MS = 60_000;
const MAX_PARTIAL_TURNS = 80;

export type VoiceControllerState = Pick<
  BrowserWindowState,
  | 'windowId'
  | 'isPrivateWindow'
  | 'activeProfile'
  | 'activeWorkspace'
  | 'activeTabId'
  | 'readerArticle'
  | 'settings'
>;

/** Minimal browser-controller surface used by VoiceService (fakeable in tests). */
export interface VoiceWindowController {
  readonly windowId: number;
  readonly isPrivateWindow: boolean;
  getActiveProfileId(): string;
  getState(): VoiceControllerState;
  listTabs(): TabSnapshot[];
  executeDeterministicCommand(
    command: DeterministicCommandType,
    targetName?: string
  ): Promise<{ kind: string; message?: string; openPanel?: ActivePanelId }>;
  submitIntent(
    rawInput: string,
    targetTabId?: string,
    mode?: 'auto' | 'navigate' | 'search' | 'ask' | 'act'
  ): Promise<{ kind: string; message?: string; openPanel?: ActivePanelId; openSidebar?: boolean }>;
  extractTabContextSnapshot(tabId: string): Promise<{
    title: string;
    url: string;
    excerpt: string;
    headings: string[];
    links: Array<{ text: string; url: string }>;
    selection: string;
  } | null>;
  extractTabSelectionText(tabId: string): Promise<string>;
  openAutopilotSidebar(forceOpen?: boolean): void;
}

export interface VoiceAssistantServiceLike {
  sendMessage(
    profileId: string,
    isPrivateWindow: boolean,
    input: AssistantSendOptions
  ): Promise<ConversationMessageRecord>;
  stopRequest(profileId: string, isPrivateWindow: boolean, requestId?: string): Promise<unknown> | void;
  stopProfileStreams(profileId: string): Promise<unknown> | void;
  attachTabs(
    profileId: string,
    isPrivateWindow: boolean,
    input: { conversationId?: string; tabIds: string[]; sourceType?: 'webpage' }
  ): Promise<unknown>;
}

export interface VoiceAutopilotServiceLike {
  getSnapshot(profileId: string, workspaceId: string, isPrivateWindow: boolean): AgentSnapshot;
  startTask(
    profileId: string,
    workspaceId: string,
    isPrivateWindow: boolean,
    input: {
      objective: string;
      workflowKind?: VoiceRouteDecision['payload']['workflowKind'];
      requirePlanReview?: boolean;
    }
  ): Promise<AgentSnapshot>;
  pauseTask(profileId: string, workspaceId: string, taskId: string): Promise<AgentSnapshot>;
  resumeTask(profileId: string, workspaceId: string, taskId: string): Promise<AgentSnapshot>;
  cancelTask(profileId: string, workspaceId: string, taskId: string): Promise<AgentSnapshot>;
  updateObjective(
    profileId: string,
    workspaceId: string,
    input: { taskId: string; objective: string; additionalOrigins?: string[] }
  ): Promise<AgentSnapshot>;
}

export interface VoiceServiceOptions {
  db: VerbDatabase;
  modelManager: VoiceModelManager;
  recognizer: SpeechRecognizer;
  synthesizer?: SpeechSynthesizer;
  assistantService?: VoiceAssistantServiceLike;
  autopilotService?: VoiceAutopilotServiceLike;
  getGuardState: () => SecurityGuardState;
  onEvent: (windowId: number, event: VoiceEvent) => void;
  listControllers?: () => VoiceWindowController[];
  notesRoot: string;
  now?: () => number;
}

interface SpeechTask {
  segmentId: string;
  sequence: number;
  text: string;
  language: VoiceResolvedLanguage;
  preferredVoice: string | null;
  rate: number;
  isLast: boolean;
}

interface AssistantCapture {
  turnId: string;
  assistantTurnId: string;
  requestId: string | null;
  conversationId: string | null;
  messageId: string | null;
  startedAt: number;
  language: VoiceResolvedLanguage;
  fullText: string;
  sawDelta: boolean;
  finalized: boolean;
  cancelled: boolean;
  chunker: IncrementalSentenceChunker;
}

interface VoiceRuntime {
  controller: VoiceWindowController;
  session: VoiceSessionRecord;
  sm: VoiceSessionStateMachine;
  settings: VoiceSettings;
  language: VoiceLanguage;
  micAuthorized: boolean;
  muted: boolean;
  paused: boolean;
  pushToTalkHeld: boolean;
  ending: boolean;
  noteSaved: boolean;
  error: string | null;
  vad: AdaptiveEnergyVad;
  preRoll: SampleRingBuffer;
  utterance: UtteranceBuffer;
  partialSession: ChunkedTranscriptionSession | null;
  partialAbort: AbortController | null;
  partialInFlight: boolean;
  captureActive: boolean;
  finalizing: boolean;
  lastSequence: number;
  lastLevelEmitAt: number;
  turns: VoiceTurnRecord[];
  turnTracker: VoiceTurnTracker;
  latency: VoiceLatencyTracker;
  notesActive: boolean;
  notesTranscript: string;
  notesStartedAt: number | null;
  notesAudioChunks: Int16Array[];
  notesAudioSamples: number;
  notesAudioLimitReached: boolean;
  dictationText: string;
  assistantCapture: AssistantCapture | null;
  turnAbort: AbortController | null;
  partialTranscript: string;
  finalTranscript: string;
  speechRequestId: string | null;
  speechEpoch: number;
  speechAbort: AbortController | null;
  speechLanguage: VoiceResolvedLanguage;
  speechVoice: string | null;
  speechRate: number;
  speechQueue: SpeechTask[];
  speechSourceComplete: boolean;
  speechPumping: boolean;
  speechDrainedRequestId: string | null;
  speechTerminalEmitted: boolean;
  speechEmittedAny: boolean;
  speechHadAudio: boolean;
  speechSeq: number;
  speechStartedAt: number;
  speechFirstAudioRecorded: boolean;
  endAfterSpeech: boolean;
  lastAssistantText: string;
  activeRouteKind: VoiceRouteKind | null;
  activeAutopilotTaskId: string | null;
  lastAutopilotAnnouncementKey: string | null;
}

export interface VoiceModelDownloadStateLike {
  modelId: string;
  status: string;
  bytesDownloaded: number;
  totalBytes: number;
  speedBps: number;
  etaSeconds: number | null;
  error: string | null;
  updatedAt: number;
}

function newId(prefix: string): string {
  const raw =
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now()}${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${raw.slice(0, 24)}`;
}

function safeError(err: unknown, max = 400): string {
  if (err instanceof Error) return err.message.slice(0, max);
  return String(err).slice(0, max);
}

function isHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(?:br|hr)\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|tr|blockquote|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function cloneSettings(settings: VoiceSettings): VoiceSettings {
  return { ...settings };
}

function guardedDefaultSettings(): VoiceSettings {
  return { ...DEFAULT_VOICE_SETTINGS, enabled: false };
}

function safeFileSegment(value: string, max = 60): string {
  return (
    value
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, max) || 'note'
  );
}

function languageForText(
  requested: VoiceLanguage,
  text: string,
  fallback: VoiceResolvedLanguage
): VoiceResolvedLanguage {
  if (requested !== 'auto') return requested;
  if (/[\u0900-\u097F]/.test(text)) return resolveDetectedLanguage('auto', text);
  return fallback;
}

export class VoiceService {
  private readonly db: VerbDatabase;
  private readonly modelManager: VoiceModelManager;
  private readonly recognizer: SpeechRecognizer;
  private readonly synthesizer: SpeechSynthesizer;
  private readonly assistantService: VoiceAssistantServiceLike | null;
  private readonly autopilotService: VoiceAutopilotServiceLike | null;
  private readonly getGuardState: () => SecurityGuardState;
  private readonly onEvent: (windowId: number, event: VoiceEvent) => void;
  private readonly listControllers: (() => VoiceWindowController[]) | null;
  private readonly notesRoot: string;
  private readonly now: () => number;
  private readonly runtimes = new Map<number, VoiceRuntime>();
  private readonly windowErrors = new Map<number, string>();
  private readonly snapshotTimers = new Map<number, NodeJS.Timeout>();
  private readonly diagnosticsCache = new Map<
    string,
    { at: number; value: VoiceDiagnostics }
  >();
  private readonly verifiedRecognition = new Set<VoiceResolvedLanguage>();
  private readonly verifiedSynthesis = new Set<VoiceResolvedLanguage>();
  private readonly lastRetentionRun = new Map<string, number>();

  constructor(opts: VoiceServiceOptions) {
    this.db = opts.db;
    this.modelManager = opts.modelManager;
    this.recognizer = opts.recognizer;
    this.synthesizer = opts.synthesizer ?? new MacOsSaySynthesizer();
    this.assistantService = opts.assistantService ?? null;
    this.autopilotService = opts.autopilotService ?? null;
    this.getGuardState = opts.getGuardState;
    this.onEvent = opts.onEvent;
    this.listControllers = opts.listControllers ?? null;
    this.notesRoot = path.resolve(opts.notesRoot);
    this.now = opts.now ?? (() => Date.now());
  }

  // ---------------------------------------------------------------------------
  // Public snapshot / settings / session lifecycle
  // ---------------------------------------------------------------------------

  async getSnapshot(controller: VoiceWindowController): Promise<VoiceSnapshot> {
    return await this.buildSnapshot(controller);
  }

  async updateSettings(
    controller: VoiceWindowController,
    patch: Partial<VoiceSettings>
  ): Promise<VoiceSnapshot> {
    if (controller.isPrivateWindow) {
      return await this.reject(
        controller,
        'VOICE_PRIVATE_WINDOW',
        'Voice settings are unavailable in a Private Window.',
        false
      );
    }
    const profileId = controller.getActiveProfileId();
    const current = this.ensureSettings(profileId);
    if (
      patch.recognitionModelId !== undefined &&
      !this.modelManager.getManifest(patch.recognitionModelId)
    ) {
      return await this.reject(
        controller,
        'VOICE_UNKNOWN_MODEL',
        'That speech recognition model is not in the verified local catalog.',
        true
      );
    }
    const next = mergeVoiceSettings(current, patch);
    this.db.saveVoiceSettings(profileId, next);
    this.diagnosticsCache.delete(this.diagnosticsKey(profileId, next));
    this.windowErrors.delete(controller.windowId);

    const runtime = this.activeRuntime(controller.windowId, profileId);
    if (runtime) {
      const sensitivityChanged = Math.abs(runtime.settings.sensitivity - next.sensitivity) > 0.0001;
      runtime.settings = next;
      runtime.language = next.language;
      runtime.session.language = next.language;
      if (sensitivityChanged) {
        if (runtime.captureActive) {
          this.interruptInternal(runtime, 'interrupted', { toListening: true });
        }
        this.configureVad(runtime, next.sensitivity);
      }
      if (!next.enabled) {
        await this.endRuntime(runtime, 'ended', { autoSaveNotes: true });
      }
    }
    return await this.buildSnapshot(controller);
  }

  async startSession(
    controller: VoiceWindowController,
    input: { mode: VoiceSessionMode; language?: VoiceLanguage; trigger?: 'ui' | 'shortcut' | 'push_to_talk' }
  ): Promise<VoiceSnapshot> {
    const block = this.voiceStartBlock(controller);
    if (block) return await this.reject(controller, block.code, block.message, true);

    const profileId = controller.getActiveProfileId();
    const settings = this.ensureSettings(profileId);
    const existing = this.runtimes.get(controller.windowId);
    if (existing && !existing.ending && existing.sm.state !== 'ended' && existing.sm.state !== 'idle') {
      await this.endRuntime(existing, 'ended', {
        autoSaveNotes: existing.session.profileId === profileId,
      });
    }
    this.windowErrors.delete(controller.windowId);

    const language = input.language ?? settings.language;
    const runtime = this.createRuntime(controller, input.mode, language, settings);
    if (input.mode === 'read_aloud') {
      this.setState(runtime, 'connecting_engine');
      this.setState(runtime, 'listening');
      if (input.trigger === 'push_to_talk') runtime.pushToTalkHeld = true;
      this.scheduleSnapshot(controller.windowId);
      return await this.buildSnapshot(controller);
    }

    this.setState(runtime, 'requesting_permission');
    if (input.trigger === 'push_to_talk') runtime.pushToTalkHeld = true;
    this.scheduleSnapshot(controller.windowId);
    return await this.buildSnapshot(controller);
  }

  async reportPermission(
    controller: VoiceWindowController,
    input: { sessionId: string; granted: boolean; error?: string }
  ): Promise<VoiceSnapshot> {
    const runtime = this.runtimeForSession(controller, input.sessionId);
    if (!runtime) return await this.buildSnapshot(controller);
    if (runtime.sm.state !== 'requesting_permission') {
      return await this.buildSnapshot(controller);
    }
    const block = this.voiceStartBlock(controller);
    if (block) {
      runtime.error = block.message;
      await this.endRuntime(runtime, 'ended', { autoSaveNotes: true });
      return await this.reject(controller, block.code, block.message, true);
    }
    if (!input.granted) {
      runtime.micAuthorized = false;
      runtime.error = input.error?.trim() || 'Microphone permission was denied.';
      this.setState(runtime, 'error');
      this.emitEvent(controller.windowId, {
        type: 'error',
        sessionId: runtime.session.id,
        code: 'VOICE_MIC_DENIED',
        message: runtime.error,
        recoverable: true,
      });
      this.scheduleSnapshot(controller.windowId);
      return await this.buildSnapshot(controller);
    }

    runtime.micAuthorized = true;
    runtime.error = null;
    this.setState(runtime, 'connecting_engine');
    this.setState(runtime, 'listening');
    if (runtime.muted) {
      this.setState(runtime, 'muted');
    } else if (runtime.paused) {
      this.setState(runtime, 'paused');
    }
    this.scheduleSnapshot(controller.windowId);
    return await this.buildSnapshot(controller);
  }

  getPendingMicPermissionSession(windowId: number, profileId?: string): string | null {
    const runtime = this.activeRuntime(windowId, profileId);
    if (!runtime || runtime.controller.isPrivateWindow) return null;
    if (runtime.sm.state !== 'requesting_permission') return null;
    if (runtime.muted || runtime.paused) return null;
    const guard = this.safeGuard();
    if (guard.safeMode || guard.lockdownActive) return null;
    if (!runtime.settings.enabled) return null;
    return runtime.session.id;
  }

  async handleAudioChunk(
    controller: VoiceWindowController,
    input: { sessionId: string; sequence: number; sampleRate: 16000; pcmBase64: string }
  ): Promise<{ accepted: boolean; state: VoiceSessionState }> {
    const runtime = this.runtimeForSession(controller, input.sessionId);
    if (!runtime || runtime.ending) return { accepted: false, state: 'ended' };
    if (
      !runtime.micAuthorized ||
      runtime.muted ||
      runtime.paused ||
      runtime.session.mode === 'read_aloud'
    ) {
      return { accepted: false, state: runtime.sm.state };
    }
    const guard = this.safeGuard();
    if (guard.safeMode || guard.lockdownActive) {
      return { accepted: false, state: runtime.sm.state };
    }
    if (input.sequence <= runtime.lastSequence) {
      return { accepted: false, state: runtime.sm.state };
    }
    if (input.sampleRate !== VOICE_SAMPLE_RATE) {
      return { accepted: false, state: runtime.sm.state };
    }

    let bytes: Buffer;
    try {
      bytes = Buffer.from(input.pcmBase64, 'base64');
    } catch {
      return { accepted: false, state: runtime.sm.state };
    }
    if (bytes.length === 0 || bytes.length % 2 !== 0) {
      return { accepted: false, state: runtime.sm.state };
    }
    const samples = bytes.length / 2;
    if (samples > MAX_AUDIO_CHUNK_SAMPLES) {
      return { accepted: false, state: runtime.sm.state };
    }
    const pcm = new Int16Array(samples);
    for (let i = 0; i < samples; i += 1) {
      pcm[i] = bytes.readInt16LE(i * 2);
    }
    runtime.lastSequence = input.sequence;

    const level = rms(pcm);
    const peakLevel = peak(pcm);
    if (this.now() - runtime.lastLevelEmitAt >= 80) {
      runtime.lastLevelEmitAt = this.now();
      this.emitEvent(controller.windowId, {
        type: 'level',
        sessionId: runtime.session.id,
        rms: level,
        peak: peakLevel,
      });
    }

    if (runtime.sm.state === 'speaking' && !runtime.settings.bargeInEnabled) {
      return { accepted: true, state: runtime.sm.state };
    }
    if (!this.canAcceptCaptureAudio(runtime)) {
      return { accepted: true, state: runtime.sm.state };
    }

    runtime.preRoll.push(pcm);
    const wasCapturing = runtime.captureActive;
    let startedThisChunk = false;
    let endRequested = false;
    const playbackActive = runtime.sm.state === 'speaking';
    const results = runtime.vad.processChunk(pcm, { playbackActive });
    for (const result of results) {
      if (result.event === 'speech_start' || result.event === 'barge_in') {
        if (!runtime.captureActive) {
          const state = runtime.sm.state;
          if (
            result.event === 'barge_in' ||
            state === 'speaking' ||
            state === 'processing' ||
            state === 'waiting_response'
          ) {
            this.prepareBargeIn(runtime);
          }
          if (!this.beginCapture(runtime)) {
            return { accepted: true, state: runtime.sm.state };
          }
          startedThisChunk = true;
        }
      }
      if (result.event === 'speech_end' && runtime.captureActive) {
        endRequested = true;
      }
    }

    if (runtime.captureActive) {
      if (startedThisChunk) {
        runtime.utterance.append(runtime.preRoll.toInt16());
        runtime.preRoll.clear();
      } else if (wasCapturing) {
        runtime.utterance.append(pcm);
      }
      runtime.partialSession?.append(pcm);
      if (runtime.session.mode === 'notes' && runtime.notesActive) {
        this.appendNoteAudio(runtime, pcm);
      }
      if (runtime.settings.partialTranscripts && runtime.partialSession) {
        this.requestPartial(runtime);
      }
    }

    if (endRequested) {
      void this.finalizeUtterance(runtime, 'endpoint');
    }
    return { accepted: true, state: runtime.sm.state };
  }

  async stopSession(
    controller: VoiceWindowController,
    input: { sessionId: string }
  ): Promise<VoiceSnapshot> {
    const runtime = this.runtimeForSession(controller, input.sessionId);
    if (runtime) {
      await this.endRuntime(runtime, 'ended', { autoSaveNotes: true });
    }
    return await this.buildSnapshot(controller);
  }

  async interrupt(
    controller: VoiceWindowController,
    input: { sessionId?: string | null; reason?: 'user_interrupt' | 'stop_command' | 'ui' }
  ): Promise<VoiceSnapshot> {
    const runtime = input.sessionId
      ? this.runtimeForSession(controller, input.sessionId)
      : this.activeRuntime(controller.windowId, controller.getActiveProfileId());
    if (runtime) {
      this.interruptInternal(runtime, 'interrupted', { toListening: true });
      this.scheduleSnapshot(controller.windowId);
    }
    return await this.buildSnapshot(controller);
  }

  async setMuted(
    controller: VoiceWindowController,
    input: { muted: boolean }
  ): Promise<VoiceSnapshot> {
    const runtime = this.activeRuntime(controller.windowId, controller.getActiveProfileId());
    if (!runtime) return await this.buildSnapshot(controller);
    runtime.muted = Boolean(input.muted);
    if (runtime.muted) {
      this.cancelActiveWork(runtime, 'muted');
      if (runtime.sm.state !== 'muted') {
        if (!this.setState(runtime, 'muted')) {
          if (runtime.sm.can('interrupted')) this.setState(runtime, 'interrupted');
          if (runtime.sm.state === 'interrupted' || runtime.sm.state === 'listening') {
            this.setState(runtime, 'muted');
          }
        }
      }
    } else if (runtime.sm.state === 'muted') {
      if (runtime.paused) {
        this.setState(runtime, 'paused');
      } else {
        this.setState(runtime, 'listening');
      }
    }
    this.scheduleSnapshot(controller.windowId);
    return await this.buildSnapshot(controller);
  }

  async setPushToTalk(
    controller: VoiceWindowController,
    input: { held: boolean }
  ): Promise<VoiceSnapshot> {
    const runtime = this.activeRuntime(controller.windowId, controller.getActiveProfileId());
    if (!runtime) return await this.buildSnapshot(controller);
    runtime.pushToTalkHeld = Boolean(input.held);
    if (runtime.session.mode !== 'push_to_talk') {
      this.scheduleSnapshot(controller.windowId);
      return await this.buildSnapshot(controller);
    }
    if (!input.held && runtime.captureActive) {
      const results = runtime.vad.flush();
      const ended = results.some((r) => r.event === 'speech_end');
      if (ended || runtime.captureActive) {
        void this.finalizeUtterance(runtime, 'push_to_talk_release');
      }
    }
    this.scheduleSnapshot(controller.windowId);
    return await this.buildSnapshot(controller);
  }

  async handleTextInput(
    controller: VoiceWindowController,
    input: { sessionId?: string; text: string; language?: VoiceLanguage; submit: boolean }
  ): Promise<VoiceSnapshot> {
    const block = this.voiceStartBlock(controller);
    if (block) return await this.reject(controller, block.code, block.message, true);
    const profileId = controller.getActiveProfileId();
    const settings = this.ensureSettings(profileId);
    let runtime = input.sessionId
      ? this.runtimeForSession(controller, input.sessionId)
      : this.activeRuntime(controller.windowId, controller.getActiveProfileId());
    if (runtime?.session.mode === 'read_aloud') {
      await this.endRuntime(runtime, 'ended', { autoSaveNotes: false });
      runtime = null;
    }
    if (!runtime || runtime.sm.state === 'ended' || runtime.sm.state === 'idle') {
      const stale = this.runtimes.get(controller.windowId);
      if (stale && stale.session.profileId !== profileId && !stale.ending) {
        await this.endRuntime(stale, 'ended', { autoSaveNotes: false });
      }
      runtime = this.createRuntime(controller, 'conversation', input.language ?? settings.language, settings);
      runtime.micAuthorized = false;
      this.setState(runtime, 'connecting_engine');
      this.setState(runtime, 'listening');
    }
    if (runtime.muted || runtime.paused) {
      return await this.reject(
        controller,
        'VOICE_MUTED',
        'Unmute or resume voice before sending a text message.',
        true
      );
    }
    // Typed fallback must work even before microphone permission is resolved.
    if (input.submit && runtime.sm.state === 'requesting_permission') {
      this.setState(runtime, 'connecting_engine');
      this.setState(runtime, 'listening');
    }
    if (!this.isListeningState(runtime.sm.state)) {
      this.cancelActiveWork(runtime, 'interrupted');
      this.toListening(runtime);
    }
    this.windowErrors.delete(controller.windowId);
    runtime.error = null;
    const text = input.text.trim();
    if (!text) return await this.buildSnapshot(controller);
    const language = languageForText(input.language ?? runtime.language, text, this.runtimeLanguage(runtime));
    if (!input.submit) {
      runtime.partialTranscript = text;
      const turnId = newId('partial');
      this.emitEvent(controller.windowId, {
        type: 'transcript',
        sessionId: runtime.session.id,
        turnId,
        role: 'user',
        text,
        isFinal: false,
        language,
      });
      this.scheduleSnapshot(controller.windowId);
      return await this.buildSnapshot(controller);
    }
    runtime.partialTranscript = '';
    runtime.finalTranscript = text;
    const turnId = runtime.turnTracker.begin();
    await this.routeAndRespond(runtime, text, language, turnId, { source: 'text' });
    return await this.buildSnapshot(controller);
  }

  async readAloud(
    controller: VoiceWindowController,
    input: {
      text?: string;
      source: 'selection' | 'article' | 'text';
      language?: VoiceLanguage;
      voice?: string;
      rate?: number;
    }
  ): Promise<VoiceSnapshot> {
    const block = this.voiceStartBlock(controller);
    if (block) return await this.reject(controller, block.code, block.message, true);
    const profileId = controller.getActiveProfileId();
    const settings = this.ensureSettings(profileId);
    let runtime = this.activeRuntime(controller.windowId, controller.getActiveProfileId());
    if (runtime && (runtime.session.mode === 'notes' || runtime.session.mode === 'dictation')) {
      return await this.reject(
        controller,
        'VOICE_MODE_BUSY',
        'Stop the current voice note or dictation before starting read-aloud.',
        true
      );
    }
    if (
      !runtime ||
      runtime.sm.state === 'ended' ||
      runtime.sm.state === 'idle' ||
      runtime.sm.state === 'error' ||
      runtime.sm.state === 'requesting_permission' ||
      runtime.sm.state === 'initializing'
    ) {
      if (runtime) await this.endRuntime(runtime, 'ended', { autoSaveNotes: false });
      const stale = this.runtimes.get(controller.windowId);
      if (stale && stale.session.profileId !== profileId && !stale.ending) {
        await this.endRuntime(stale, 'ended', { autoSaveNotes: false });
      }
      runtime = this.createRuntime(controller, 'read_aloud', input.language ?? settings.language, settings);
      runtime.micAuthorized = false;
      this.setState(runtime, 'connecting_engine');
    }
    if (!this.enterProcessing(runtime)) {
      this.interruptInternal(runtime, 'interrupted', { toListening: true });
      if (!this.enterProcessing(runtime)) {
        return await this.reject(controller, 'VOICE_BUSY', 'Voice is busy and cannot read aloud right now.', true);
      }
    }

    let text = input.text?.trim() ?? '';
    if (input.source === 'selection' || (!text && input.source !== 'text')) {
      const tabId = controller.getState().activeTabId;
      if (tabId) {
        try {
          const selection = (await controller.extractTabSelectionText(tabId)).trim();
          if (selection) text = selection;
        } catch {
          // Fall through to article/text handling with an honest error below.
        }
      }
      if (!text) {
        const article = controller.getState().readerArticle;
        if (article?.contentHtml) text = stripHtmlToText(article.contentHtml);
      }
    }
    if (!text) {
      const article = controller.getState().readerArticle;
      if (article?.contentHtml) text = stripHtmlToText(article.contentHtml);
      if (!text && article?.excerpt) text = article.excerpt.trim();
    }
    if (!text) {
      this.toListening(runtime);
      return await this.reject(
        controller,
        'VOICE_NOTHING_TO_READ',
        'Select text or open Reader Mode first, then ask Verb to read aloud.',
        true
      );
    }
    text = text.slice(0, MAX_READ_ALOUD_CHARS);
    const language = languageForText(input.language ?? runtime.language, text, this.runtimeLanguage(runtime));
    runtime.activeRouteKind = 'read_aloud';
    runtime.lastAssistantText = text;
    runtime.finalTranscript = '';
    this.addTurn(runtime, 'assistant', text, language, 'final', 'read_aloud', 'Read aloud');
    this.emitEvent(controller.windowId, {
      type: 'assistant-text',
      sessionId: runtime.session.id,
      turnId: newId('read'),
      text,
      isFinal: true,
      routeKind: 'read_aloud',
    });
    await this.startSpeechForCompleteText(runtime, text, language, {
      routeKind: 'read_aloud',
      preferredVoice: input.voice ?? settings.synthesisVoice,
      rate: input.rate ?? settings.speechRate,
      force: true,
      endSessionAfterSpeech: runtime.session.mode === 'read_aloud',
    });
    return await this.buildSnapshot(controller);
  }

  async stopNotesRecording(
    controller: VoiceWindowController,
    input: { sessionId: string; title?: string; saveAudio: boolean; tags?: string[] }
  ): Promise<{ note: VoiceNoteRecord | null; text: string; snapshot: VoiceSnapshot }> {
    if (controller.isPrivateWindow) {
      return {
        note: null,
        text: '',
        snapshot: await this.reject(controller, 'VOICE_PRIVATE_WINDOW', 'Voice notes are disabled in a Private Window.', false),
      };
    }
    const runtime = this.runtimeForSession(controller, input.sessionId);
    if (!runtime || (runtime.session.mode !== 'notes' && !runtime.notesActive)) {
      return {
        note: null,
        text: '',
        snapshot: await this.reject(controller, 'VOICE_NOT_RECORDING', 'No voice note is being recorded.', true),
      };
    }
    this.interruptInternal(runtime, 'interrupted', { toListening: false });
    const transcript = runtime.notesTranscript.trim();
    let note: VoiceNoteRecord | null = null;
    if (transcript) {
      const tags = normalizeVoiceTags([...(input.tags ?? []), ...extractInlineTags(transcript)]);
      const title = input.title?.trim() || deriveNoteTitle(transcript);
      const durationMs = runtime.notesStartedAt !== null ? Math.max(0, this.now() - runtime.notesStartedAt) : 0;
      note = this.createVoiceNote(controller, {
        title,
        transcript,
        language: this.runtimeLanguage(runtime),
        durationMs,
        tags,
        sourceUrl: this.currentSourceUrl(controller),
        audio: input.saveAudio ? runtime.notesAudioChunks : null,
        audioLimitReached: runtime.notesAudioLimitReached,
      });
      runtime.noteSaved = true;
    }
    runtime.notesTranscript = '';
    runtime.notesAudioChunks = [];
    runtime.notesAudioSamples = 0;
    await this.endRuntime(runtime, 'ended', { autoSaveNotes: false });
    return { note, text: transcript, snapshot: await this.buildSnapshot(controller) };
  }

  async stopDictation(
    controller: VoiceWindowController,
    input: { sessionId: string; save: boolean }
  ): Promise<{ text: string; note: VoiceNoteRecord | null; snapshot: VoiceSnapshot }> {
    if (controller.isPrivateWindow) {
      return {
        text: '',
        note: null,
        snapshot: await this.reject(controller, 'VOICE_PRIVATE_WINDOW', 'Dictation is disabled in a Private Window.', false),
      };
    }
    const runtime = this.runtimeForSession(controller, input.sessionId);
    if (!runtime || runtime.session.mode !== 'dictation') {
      return {
        text: '',
        note: null,
        snapshot: await this.reject(controller, 'VOICE_NOT_DICTATING', 'No dictation session is active.', true),
      };
    }
    this.interruptInternal(runtime, 'interrupted', { toListening: false });
    const text = runtime.dictationText.trim();
    let note: VoiceNoteRecord | null = null;
    if (text && (input.save || runtime.settings.saveDictationHistory)) {
      note = this.createVoiceNote(controller, {
        title: deriveNoteTitle(text, 'Dictation'),
        transcript: text,
        language: this.runtimeLanguage(runtime),
        durationMs: 0,
        tags: [],
        sourceUrl: null,
        audio: null,
        audioLimitReached: false,
      });
    }
    await this.endRuntime(runtime, 'ended', { autoSaveNotes: false });
    return { text, note, snapshot: await this.buildSnapshot(controller) };
  }

  async listNotes(
    controller: VoiceWindowController,
    input: { query?: string; tag?: string; limit: number }
  ): Promise<VoiceNoteRecord[]> {
    if (controller.isPrivateWindow) return [];
    return this.db.listVoiceNotes(controller.getActiveProfileId(), input);
  }

  async createNote(
    controller: VoiceWindowController,
    input: {
      title?: string;
      transcript: string;
      language: VoiceResolvedLanguage;
      durationMs: number;
      tags?: string[];
      sourceUrl?: string | null;
    }
  ): Promise<{ note: VoiceNoteRecord | null; snapshot: VoiceSnapshot }> {
    if (controller.isPrivateWindow) {
      return {
        note: null,
        snapshot: await this.reject(controller, 'VOICE_PRIVATE_WINDOW', 'Voice notes are disabled in a Private Window.', false),
      };
    }
    const transcript = input.transcript.trim();
    if (!transcript) {
      return { note: null, snapshot: await this.reject(controller, 'VOICE_EMPTY_NOTE', 'A voice note needs text.', true) };
    }
    const note = this.createVoiceNote(controller, {
      title: input.title?.trim() || deriveNoteTitle(transcript),
      transcript,
      language: input.language,
      durationMs: input.durationMs,
      tags: normalizeVoiceTags([...(input.tags ?? []), ...extractInlineTags(transcript)]),
      sourceUrl: isHttpUrl(input.sourceUrl ?? null),
      audio: null,
      audioLimitReached: false,
    });
    return { note, snapshot: await this.buildSnapshot(controller) };
  }

  async updateNote(
    controller: VoiceWindowController,
    input: { noteId: string; title?: string; transcript?: string; tags?: string[] }
  ): Promise<{ note: VoiceNoteRecord | null; snapshot: VoiceSnapshot }> {
    if (controller.isPrivateWindow) {
      return {
        note: null,
        snapshot: await this.reject(controller, 'VOICE_PRIVATE_WINDOW', 'Voice notes are disabled in a Private Window.', false),
      };
    }
    const profileId = controller.getActiveProfileId();
    const existing = this.db.getVoiceNote(profileId, input.noteId);
    if (!existing) {
      return { note: null, snapshot: await this.reject(controller, 'VOICE_NOTE_NOT_FOUND', 'Voice note not found.', true) };
    }
    const tags =
      input.tags !== undefined
        ? normalizeVoiceTags(input.tags)
        : input.transcript !== undefined
          ? normalizeVoiceTags([...existing.tags, ...extractInlineTags(input.transcript)])
          : undefined;
    const note = this.db.updateVoiceNote(profileId, input.noteId, {
      title: input.title?.trim(),
      transcript: input.transcript?.trim(),
      tags,
    });
    this.scheduleSnapshot(controller.windowId);
    return { note, snapshot: await this.buildSnapshot(controller) };
  }

  async deleteNote(
    controller: VoiceWindowController,
    input: { noteId: string }
  ): Promise<{ deleted: boolean; snapshot: VoiceSnapshot }> {
    if (controller.isPrivateWindow) {
      return {
        deleted: false,
        snapshot: await this.reject(controller, 'VOICE_PRIVATE_WINDOW', 'Voice notes are disabled in a Private Window.', false),
      };
    }
    const profileId = controller.getActiveProfileId();
    const result = this.db.deleteVoiceNote(profileId, input.noteId);
    if (result.deleted && result.audioFilePath) {
      await this.removeNoteAudio(result.audioFilePath);
    }
    this.scheduleSnapshot(controller.windowId);
    return { deleted: result.deleted, snapshot: await this.buildSnapshot(controller) };
  }

  async prepareNoteExport(
    controller: VoiceWindowController,
    input: { noteId: string; format: 'markdown' | 'text' }
  ): Promise<{ note: VoiceNoteRecord; content: string; suggestedFileName: string; format: 'markdown' | 'text' } | null> {
    if (controller.isPrivateWindow) return null;
    const note = this.db.getVoiceNote(controller.getActiveProfileId(), input.noteId);
    if (!note) return null;
    const content = input.format === 'markdown' ? formatVoiceNoteAsMarkdown(note) : formatVoiceNoteAsText(note);
    const extension = input.format === 'markdown' ? '.md' : '.txt';
    return {
      note,
      content,
      suggestedFileName: `${sanitizeVoiceExportFilename(note.title).replace(/\s+/g, '-')}${extension}`,
      format: input.format,
    };
  }

  async startModelDownload(controller: VoiceWindowController, input: { modelId: string }): Promise<VoiceSnapshot> {
    const block = this.voiceStartBlock(controller);
    if (block) return await this.reject(controller, block.code, block.message, true);
    const profileId = controller.getActiveProfileId();
    if (!this.modelManager.getManifest(input.modelId)) {
      return await this.reject(controller, 'VOICE_UNKNOWN_MODEL', 'That model is not in the verified catalog.', true);
    }
    this.modelManager.startDownload(profileId, input.modelId);
    this.diagnosticsCache.delete(this.diagnosticsKey(profileId, this.ensureSettings(profileId)));
    this.scheduleSnapshot(controller.windowId);
    return await this.buildSnapshot(controller);
  }

  async cancelModelDownload(controller: VoiceWindowController, input: { modelId: string }): Promise<VoiceSnapshot> {
    const profileId = controller.getActiveProfileId();
    this.modelManager.cancelDownload(profileId, input.modelId);
    this.scheduleSnapshot(controller.windowId);
    return await this.buildSnapshot(controller);
  }

  async deleteModel(controller: VoiceWindowController, input: { modelId: string }): Promise<VoiceSnapshot> {
    if (controller.isPrivateWindow) {
      return await this.reject(controller, 'VOICE_PRIVATE_WINDOW', 'Voice models are unavailable in a Private Window.', false);
    }
    const profileId = controller.getActiveProfileId();
    await this.modelManager.deleteModel(profileId, input.modelId);
    this.diagnosticsCache.delete(this.diagnosticsKey(profileId, this.ensureSettings(profileId)));
    this.scheduleSnapshot(controller.windowId);
    return await this.buildSnapshot(controller);
  }

  async clearHistory(controller: VoiceWindowController, input: { includeNotes: boolean }): Promise<VoiceSnapshot> {
    if (controller.isPrivateWindow) {
      return await this.reject(controller, 'VOICE_PRIVATE_WINDOW', 'Voice history is unavailable in a Private Window.', false);
    }
    const profileId = controller.getActiveProfileId();
    const runtime = this.activeRuntime(controller.windowId, controller.getActiveProfileId());
    if (runtime) await this.endRuntime(runtime, 'ended', { autoSaveNotes: false });
    this.db.purgeVoiceHistory(profileId, { before: this.now() + 1, includeSessions: true });
    if (input.includeNotes) {
      const paths = this.db.deleteAllVoiceNotes(profileId);
      for (const filePath of paths) await this.removeNoteAudio(filePath);
    }
    this.scheduleSnapshot(controller.windowId);
    return await this.buildSnapshot(controller);
  }

  runRetentionCleanup(profileId: string): { transcripts: number; sessions: number } {
    const settings = this.ensureSettings(profileId);
    if (settings.transcriptRetentionDays <= 0) return { transcripts: 0, sessions: 0 };
    const cutoff = this.now() - settings.transcriptRetentionDays * 86_400_000;
    const result = this.db.purgeVoiceHistory(profileId, { before: cutoff, includeSessions: true });
    this.lastRetentionRun.set(profileId, this.now());
    return result;
  }

  // ---------------------------------------------------------------------------
  // External event bridges (assistant stream, Autopilot, Guard, model downloads)
  // ---------------------------------------------------------------------------

  handleModelProgress(profileId: string, _state: VoiceModelDownloadState): void {
    const settings = this.ensureSettings(profileId);
    this.diagnosticsCache.delete(this.diagnosticsKey(profileId, settings));
    for (const controller of this.allControllers()) {
      if (controller.isPrivateWindow) continue;
      if (controller.getActiveProfileId() !== profileId) continue;
      this.scheduleSnapshot(controller.windowId);
    }
  }

  handleAssistantStreamEvent(event: AssistantStreamEvent): void {
    let matched: { runtime: VoiceRuntime; capture: AssistantCapture } | null = null;
    for (const runtime of this.runtimes.values()) {
      if (runtime.session.profileId !== event.profileId) continue;
      if (runtime.ending || runtime.sm.state === 'ended' || runtime.sm.state === 'idle') continue;
      const capture = runtime.assistantCapture;
      if (!capture || capture.finalized || capture.cancelled) continue;
      if (capture.requestId === event.requestId) {
        matched = { runtime, capture };
        break;
      }
      if (capture.requestId === null) {
        capture.requestId = event.requestId;
        capture.conversationId = event.conversationId;
        capture.messageId = event.messageId;
        matched = { runtime, capture };
        break;
      }
    }
    if (!matched) return;
    const { runtime, capture } = matched;
    capture.conversationId = event.conversationId;
    capture.messageId = event.messageId;

    if (event.phase === 'delta') {
      const delta = event.delta ?? '';
      if (!delta) return;
      capture.sawDelta = true;
      capture.fullText += delta;
      runtime.lastAssistantText = capture.fullText;
      this.emitEvent(runtime.controller.windowId, {
        type: 'assistant-text',
        sessionId: runtime.session.id,
        turnId: capture.assistantTurnId,
        conversationId: capture.conversationId ?? undefined,
        messageId: capture.messageId ?? undefined,
        text: capture.fullText,
        delta,
        isFinal: false,
        routeKind: 'assistant_qa',
      });
      if (runtime.settings.autoSpeakResponses) {
        const segments = capture.chunker.push(delta);
        this.enqueueSpeechSegments(runtime, segments, { markLast: false });
      }
      this.scheduleSnapshot(runtime.controller.windowId);
      return;
    }

    if (event.phase === 'done') {
      const message = event.message;
      const finalText = (message?.content ?? capture.fullText).trim();
      const status = message?.status === 'error' ? 'error' : message?.status === 'interrupted' ? 'interrupted' : 'completed';
      this.finalizeAssistantCapture(runtime, capture, {
        finalText,
        status,
        speakOnError: true,
      });
      return;
    }

    if (event.phase === 'cancelled') {
      this.finalizeAssistantCapture(runtime, capture, {
        finalText: capture.fullText.trim(),
        status: 'interrupted',
        speakOnError: false,
      });
      return;
    }

    if (event.phase === 'error') {
      const fallback = 'I could not get a response from the local assistant.';
      const finalText = capture.fullText.trim() || (event.error ? `${fallback} ${event.error}` : `${fallback} Check local AI in Verb Pulse.`);
      this.finalizeAssistantCapture(runtime, capture, {
        finalText,
        status: 'error',
        speakOnError: true,
      });
    }
  }

  handleAutopilotSnapshot(profileId: string, snapshot: AgentSnapshot): void {
    if (!snapshot || snapshot.isPrivateWindow) return;
    const guard = this.safeGuard();
    if (guard.safeMode || guard.lockdownActive) return;
    for (const runtime of this.runtimes.values()) {
      if (runtime.session.profileId !== profileId) continue;
      if (runtime.ending || runtime.sm.state === 'ended' || runtime.sm.state === 'idle') continue;
      const summary = summarizeAutopilotTask(snapshot);
      if (snapshot.activeTask) runtime.activeAutopilotTaskId = snapshot.activeTask.taskId;
      this.emitEvent(runtime.controller.windowId, {
        type: 'autopilot-status',
        text: summary.text,
        taskId: summary.taskId,
        state: summary.state,
      });
      if (
        !runtime.settings.autopilotSpokenUpdates ||
        !summary.taskId ||
        (runtime.session.mode !== 'conversation' && runtime.session.mode !== 'push_to_talk')
      ) {
        continue;
      }
      const key = `${summary.taskId}:${summary.state}:${snapshot.pendingApproval?.approvalId ?? ''}:${
        snapshot.activeTask?.currentActionLabel ?? ''
      }:${snapshot.pendingApproval?.destinationOrigin ?? ''}`;
      if (runtime.lastAutopilotAnnouncementKey === key) continue;
      const pending = snapshot.pendingApproval?.status === 'pending' ? snapshot.pendingApproval : null;
      if (!this.isListeningState(runtime.sm.state)) {
        // Do not drop an approval prompt just because the previous reply was still playing;
        // routine progress updates are coalesced to avoid stale announcements.
        if (!pending) runtime.lastAutopilotAnnouncementKey = key;
        continue;
      }
      runtime.lastAutopilotAnnouncementKey = key;
      const announcement = pending
        ? `Autopilot needs your visual review for ${pending.actionType} on ${pending.destinationOrigin}. Voice cannot approve it. Open Verb Guard to approve or deny.`
        : summary.text;
      if (!announcement.trim()) continue;
      if (!this.enterProcessing(runtime)) continue;
      void this.deliverReply(runtime, announcement, this.runtimeLanguage(runtime), {
        routeKind: 'autopilot_progress',
        status: 'final',
      });
    }
  }

  handleGuardStateChanged(state: SecurityGuardState): void {
    if (!state.safeMode && !state.lockdownActive) return;
    const message = state.lockdownActive
      ? `Emergency Lockdown stopped voice: ${state.lockdownReason ?? 'security lockdown is active.'}`
      : 'Safe Mode stopped voice. Turn off Safe Mode in Verb Guard to use voice again.';
    const code = state.lockdownActive ? 'VOICE_GUARD_LOCKDOWN' : 'VOICE_GUARD_SAFE_MODE';
    for (const runtime of this.runtimes.values()) {
      if (runtime.ending || runtime.sm.state === 'ended' || runtime.sm.state === 'idle') continue;
      runtime.micAuthorized = false;
      runtime.error = message;
      this.emitEvent(runtime.controller.windowId, {
        type: 'speech-stop',
        reason: 'guard',
        sessionId: runtime.session.id,
      });
      this.emitEvent(runtime.controller.windowId, {
        type: 'error',
        sessionId: runtime.session.id,
        code,
        message,
        recoverable: true,
      });
      void this.endRuntime(runtime, 'ended', {
        autoSaveNotes: true,
        skipSpeechStopEvent: true,
      });
    }
  }

  handleProfileChanged(controller: VoiceWindowController, nextProfileId: string): void {
    const runtime = this.runtimes.get(controller.windowId);
    if (!runtime || runtime.ending || runtime.session.profileId === nextProfileId) return;
    void this.endRuntime(runtime, 'ended', { autoSaveNotes: false });
    this.scheduleSnapshot(controller.windowId);
  }

  disposeWindow(windowId: number): void {
    const timer = this.snapshotTimers.get(windowId);
    if (timer) {
      clearTimeout(timer);
      this.snapshotTimers.delete(windowId);
    }
    this.windowErrors.delete(windowId);
    const runtime = this.runtimes.get(windowId);
    if (!runtime) return;
    if (runtime.sm.state === 'ended' || runtime.sm.state === 'idle') {
      this.runtimes.delete(windowId);
      return;
    }
    runtime.ending = true;
    runtime.micAuthorized = false;
    try {
      runtime.partialAbort?.abort();
      runtime.turnAbort?.abort();
      runtime.speechEpoch += 1;
      runtime.speechQueue.length = 0;
      if (runtime.assistantCapture?.requestId) {
        void this.assistantService?.stopRequest(
        runtime.session.profileId,
        runtime.controller.isPrivateWindow,
        runtime.assistantCapture.requestId
      );
      }
      runtime.assistantCapture = null;
      runtime.sm.forceEnd();
      runtime.session.state = 'ending';
      this.db.updateVoiceSession(runtime.session.id, runtime.session.profileId, {
        state: 'ending',
        endedAt: this.now(),
      });
    } catch {
      // Closing a window must never throw; runtime removal proceeds.
    }
    this.runtimes.delete(windowId);
  }

  dispose(): void {
    for (const timer of this.snapshotTimers.values()) clearTimeout(timer);
    this.snapshotTimers.clear();
    for (const windowId of [...this.runtimes.keys()]) this.disposeWindow(windowId);
  }

  // ---------------------------------------------------------------------------
  // Runtime / snapshot / diagnostics helpers
  // ---------------------------------------------------------------------------

  private allControllers(): VoiceWindowController[] {
    const map = new Map<number, VoiceWindowController>();
    for (const runtime of this.runtimes.values()) map.set(runtime.controller.windowId, runtime.controller);
    if (this.listControllers) {
      try {
        for (const c of this.listControllers()) map.set(c.windowId, c);
      } catch {
        // Controller enumeration is best-effort; active runtimes still receive snapshots.
      }
    }
    return [...map.values()];
  }

  private ensureSettings(profileId: string): VoiceSettings {
    const stored = this.db.getVoiceSettings(profileId);
    const normalized = normalizeVoiceSettings(stored);
    if (!stored) this.db.saveVoiceSettings(profileId, normalized);
    return normalized;
  }

  private activeRuntime(windowId: number, profileId?: string): VoiceRuntime | null {
    const runtime = this.runtimes.get(windowId);
    if (!runtime) return null;
    if (profileId && runtime.session.profileId !== profileId) return null;
    if (runtime.ending || runtime.sm.state === 'ended' || runtime.sm.state === 'idle') return null;
    return runtime;
  }

  private runtimeForSession(
    controller: VoiceWindowController,
    sessionId: string
  ): VoiceRuntime | null {
    const runtime = this.runtimes.get(controller.windowId);
    if (!runtime || runtime.session.id !== sessionId) return null;
    if (runtime.session.profileId !== controller.getActiveProfileId()) return null;
    if (runtime.ending || runtime.sm.state === 'ended' || runtime.sm.state === 'idle') return null;
    return runtime;
  }

  private configureVad(runtime: VoiceRuntime, sensitivity: number): void {
    runtime.vad = new AdaptiveEnergyVad({ sensitivity });
    runtime.preRoll = new SampleRingBuffer(
      Math.max(1, Math.round((runtime.vad.config.preRollMs / 1000) * VOICE_SAMPLE_RATE))
    );
    runtime.utterance = new UtteranceBuffer(30_000);
  }

  private createRuntime(
    controller: VoiceWindowController,
    mode: VoiceSessionMode,
    language: VoiceLanguage,
    settings: VoiceSettings
  ): VoiceRuntime {
    const profileId = controller.getActiveProfileId();
    const startedAt = this.now();
    const session: VoiceSessionRecord = {
      id: newId('voice'),
      profileId,
      mode,
      language,
      state: 'initializing',
      startedAt,
      endedAt: null,
      turnCount: 0,
      error: null,
    };
    this.db.createVoiceSession(session);
    const sm = new VoiceSessionStateMachine('idle');
    sm.transition('initializing');
    const vad = new AdaptiveEnergyVad({ sensitivity: settings.sensitivity });
    const runtime: VoiceRuntime = {
      controller,
      session,
      sm,
      settings: cloneSettings(settings),
      language,
      micAuthorized: false,
      muted: false,
      paused: false,
      pushToTalkHeld: false,
      ending: false,
      noteSaved: false,
      error: null,
      vad,
      preRoll: new SampleRingBuffer(
        Math.max(1, Math.round((vad.config.preRollMs / 1000) * VOICE_SAMPLE_RATE))
      ),
      utterance: new UtteranceBuffer(30_000),
      partialSession: null,
      partialAbort: null,
      partialInFlight: false,
      captureActive: false,
      finalizing: false,
      lastSequence: -1,
      lastLevelEmitAt: 0,
      turns: [],
      turnTracker: new VoiceTurnTracker(() => newId('turn')),
      latency: new VoiceLatencyTracker(),
      notesActive: mode === 'notes',
      notesTranscript: '',
      notesStartedAt: mode === 'notes' ? startedAt : null,
      notesAudioChunks: [],
      notesAudioSamples: 0,
      notesAudioLimitReached: false,
      dictationText: '',
      assistantCapture: null,
      turnAbort: null,
      partialTranscript: '',
      finalTranscript: '',
      speechRequestId: null,
      speechEpoch: 0,
      speechAbort: null,
      speechLanguage: 'en',
      speechVoice: null,
      speechRate: settings.speechRate,
      speechQueue: [],
      speechSourceComplete: false,
      speechPumping: false,
      speechDrainedRequestId: null,
      speechTerminalEmitted: false,
      speechEmittedAny: false,
      speechHadAudio: false,
      speechSeq: 0,
      speechStartedAt: 0,
      speechFirstAudioRecorded: false,
      endAfterSpeech: false,
      lastAssistantText: '',
      activeRouteKind: null,
      activeAutopilotTaskId: null,
      lastAutopilotAnnouncementKey: null,
    };
    this.runtimes.set(controller.windowId, runtime);
    return runtime;
  }

  private safeGuard(): SecurityGuardState {
    try {
      const guard = this.getGuardState();
      if (guard && typeof guard.safeMode === 'boolean' && typeof guard.lockdownActive === 'boolean') {
        return guard;
      }
    } catch {
      // Fail closed when guard state cannot be verified.
    }
    return {
      safeMode: true,
      lockdownActive: false,
      lockdownReason: 'Guard state unavailable',
      lockdownAt: null,
      sentinelStatus: 'elevated',
      consecutiveDenials: 0,
      revokedCapabilities: [],
    };
  }

  private voiceStartBlock(
    controller: VoiceWindowController
  ): { code: string; message: string } | null {
    if (controller.isPrivateWindow) {
      return {
        code: 'VOICE_PRIVATE_WINDOW',
        message: 'Voice is disabled in Private Windows. Normal browsing is unaffected.',
      };
    }
    const guard = this.safeGuard();
    if (guard.lockdownActive) {
      return {
        code: 'VOICE_LOCKDOWN',
        message: 'Emergency Lockdown is active. Voice is stopped and cannot start until you unlock it in Verb Guard.',
      };
    }
    if (guard.safeMode) {
      return {
        code: 'VOICE_SAFE_MODE',
        message: 'Safe Mode is on. Voice is stopped. Turn off Safe Mode in Verb Guard to use voice.',
      };
    }
    const settings = this.ensureSettings(controller.getActiveProfileId());
    if (!settings.enabled) {
      return {
        code: 'VOICE_DISABLED',
        message: 'Voice is turned off for this profile. Enable it in Voice settings first.',
      };
    }
    return null;
  }

  private async reject(
    controller: VoiceWindowController,
    code: string,
    message: string,
    recoverable: boolean
  ): Promise<VoiceSnapshot> {
    this.windowErrors.set(controller.windowId, message);
    const runtime = this.activeRuntime(controller.windowId, controller.getActiveProfileId());
    if (runtime) runtime.error = message;
    this.emitEvent(controller.windowId, {
      type: 'error',
      sessionId: runtime?.session.id ?? null,
      code,
      message,
      recoverable,
    });
    this.scheduleSnapshot(controller.windowId);
    return await this.buildSnapshot(controller);
  }

  private scheduleSnapshot(windowId: number): void {
    if (this.snapshotTimers.has(windowId)) return;
    const timer = setTimeout(() => {
      this.snapshotTimers.delete(windowId);
      const controller = this.allControllers().find((c) => c.windowId === windowId);
      if (!controller) return;
      void this.buildSnapshot(controller)
        .then((snapshot) => this.emitEvent(windowId, { type: 'snapshot', snapshot }))
        .catch((err) => {
          this.emitEvent(windowId, {
            type: 'error',
            sessionId: null,
            code: 'VOICE_SNAPSHOT_FAILED',
            message: `Voice status could not be refreshed: ${safeError(err)}`,
            recoverable: true,
          });
        });
    }, 0);
    if (typeof timer.unref === 'function') timer.unref();
    this.snapshotTimers.set(windowId, timer);
  }

  private emitEvent(windowId: number, event: VoiceEvent): void {
    try {
      this.onEvent(windowId, event);
    } catch {
      // Renderer/window may already be destroyed during shutdown or close.
    }
  }

  private diagnosticsKey(profileId: string, settings: VoiceSettings): string {
    return `${profileId}:${settings.recognitionModelId}:${settings.synthesisVoice ?? ''}`;
  }

  private async buildDiagnostics(
    profileId: string,
    settings: VoiceSettings,
    privateWindow: boolean
  ): Promise<VoiceDiagnostics> {
    const key = `${this.diagnosticsKey(profileId, settings)}:${privateWindow ? 'private' : 'regular'}`;
    const cached = this.diagnosticsCache.get(key);
    if (cached && this.now() - cached.at < DIAGNOSTICS_TTL_MS) {
      return {
        ...cached.value,
        languages: cached.value.languages.map((l) => ({ ...l })),
        limitations: [...cached.value.limitations],
      };
    }

    let capability: Awaited<ReturnType<SpeechRecognizer['getCapability']>>;
    if (privateWindow) {
      capability = {
        available: false,
        binaryPath: null,
        binaryAvailable: false,
        modelInstalled: false,
        modelVerified: false,
        detail: 'Speech recognition model data is hidden in Private Windows.',
      };
    } else {
      try {
        capability = await this.recognizer.getCapability(settings.recognitionModelId, profileId);
      } catch (err) {
        capability = {
          available: false,
          binaryPath: null,
          binaryAvailable: false,
          modelInstalled: false,
          modelVerified: false,
          detail: `Speech recognition capability check failed: ${safeError(err)}`,
        };
      }
    }

    let ttsStatus: Awaited<ReturnType<SpeechSynthesizer['getStatus']>>;
    try {
      ttsStatus = await this.synthesizer.getStatus();
    } catch (err) {
      ttsStatus = {
        available: false,
        provider: 'unsupported',
        detail: `Speech synthesis check failed: ${safeError(err)}`,
        platform: process.platform,
      };
    }
    let voices: Awaited<ReturnType<SpeechSynthesizer['listVoices']>> = [];
    if (ttsStatus.available) {
      try {
        voices = await this.synthesizer.listVoices();
      } catch {
        voices = [];
      }
    }
    const supported = supportedTtsLanguages(voices, process.platform);

    const languageSupport = (['en', 'hi', 'mr'] as const).map((language) => {
      const voice = supported[language] ?? null;
      const recognitionSupported = Boolean(capability.available);
      const synthesisSupported = Boolean(voice);
      const label = languageLabel(language);
      let note: string;
      if (language === 'mr') {
        note = voice
          ? 'A local Marathi (mr_IN) OS voice is detected. Synthesis is marked verified on this host only after a real synthesis succeeds.'
          : 'No local Marathi (mr_IN) OS voice is installed. Marathi replies fall back to text only; Verb does not substitute Hindi or a paid cloud voice.';
      } else if (!voice) {
        note = `No local ${label} OS voice is detected. Responses in ${label} fall back to text only.`;
      } else {
        note = `Local ${label} OS voice "${voice}" is available. Host verification is recorded only after a real synthesis succeeds.`;
      }
      if (!capability.available && !privateWindow) {
        note += ` Recognition unavailable: ${capability.detail}`;
      }
      return {
        language,
        label,
        recognitionSupported,
        recognitionVerifiedOnHost: this.verifiedRecognition.has(language),
        synthesisSupported,
        synthesisVerifiedOnHost: this.verifiedSynthesis.has(language),
        synthesisVoice: voice,
        note,
      };
    });

    const limitations: string[] = [
      'Recognition runs the local whisper.cpp CLI on CPU with Metal disabled (-ng) for deterministic output; GPU acceleration is not verified on this host.',
      'No cloud speech recognition, paid TTS, or paid AI APIs are configured. Local recognition needs whisper.cpp plus a verified model; English/Hindi/Marathi use the same multilingual Whisper model.',
      'Voice audio is captured only during an explicit session. Raw audio is not stored by default; note audio is saved only when explicitly opted in (capped at 10 minutes, local profile folder, mode 0600).',
      'Barge-in uses adaptive-energy VAD plus Chromium getUserMedia echo cancellation; physical microphone and loudspeaker behavior has not been hardware-verified.',
      'OS voices are used from /usr/bin/say + /usr/bin/afconvert at runtime only; Verb does not bundle or redistribute them. No speech engine is downloaded automatically.',
      'Private Windows disable voice. Safe Mode and Emergency Lockdown stop speech, cancel turns, and block new voice processing; spoken words never approve actions.',
    ];
    if (!capability.available && !privateWindow) {
      limitations.push(`Speech recognition is not ready: ${capability.detail}`);
    }
    if (!ttsStatus.available) {
      limitations.push(`Speech synthesis is not ready: ${ttsStatus.detail}`);
    }
    if (!supported.mr) {
      limitations.push(
        'No local Marathi (mr_IN) OS voice was found; Marathi replies are text-only until a Marathi voice is installed at the OS level.'
      );
    }

    const value: VoiceDiagnostics = {
      platform: process.platform,
      architecture: process.arch,
      sttProvider: 'whisper.cpp',
      sttBinaryAvailable: capability.binaryAvailable,
      sttBinaryDetail: capability.detail,
      ttsProvider: ttsStatus.provider === 'macos_say' ? 'macos_say' : 'unsupported',
      ttsAvailable: ttsStatus.available,
      ttsDetail: ttsStatus.detail,
      selectedModelId: settings.recognitionModelId,
      selectedModelInstalled: privateWindow ? false : capability.modelInstalled,
      selectedModelVerified: privateWindow ? false : capability.modelVerified,
      cpuOnlyForced: true,
      languages: languageSupport,
      privacyNote:
        'Microphone capture is active only during an explicit voice session. Raw audio is processed in memory and is not saved unless you explicitly save note audio; transcripts and notes stay in this profile.',
      limitations,
    };
    this.diagnosticsCache.set(key, { at: this.now(), value });
    return {
      ...value,
      languages: value.languages.map((l) => ({ ...l })),
      limitations: [...value.limitations],
    };
  }

  private async buildSnapshot(controller: VoiceWindowController): Promise<VoiceSnapshot> {
    const isPrivateWindow = controller.isPrivateWindow;
    const profileId = controller.getActiveProfileId();
    const guard = this.safeGuard();
    const settings = isPrivateWindow
      ? guardedDefaultSettings()
      : this.ensureSettings(profileId);
    if (!isPrivateWindow && settings.transcriptRetentionDays > 0) {
      const last = this.lastRetentionRun.get(profileId) ?? 0;
      if (this.now() - last > RETENTION_INTERVAL_MS) {
        try {
          this.runRetentionCleanup(profileId);
        } catch {
          // Retention cleanup must not prevent the panel from rendering.
        }
      }
    }
    const candidateRuntime = isPrivateWindow ? null : (this.runtimes.get(controller.windowId) ?? null);
    const runtime =
      candidateRuntime &&
      candidateRuntime.session.profileId === profileId &&
      candidateRuntime.sm.state !== 'ended'
        ? candidateRuntime
        : null;
    const session = runtime ? { ...runtime.session, state: runtime.sm.state, error: runtime.error } : null;
    const state: VoiceSessionState = runtime ? runtime.sm.state : 'idle';
    const mode: VoiceSessionMode | null = runtime ? runtime.session.mode : null;
    const voiceAllowedInWindow =
      !isPrivateWindow && settings.enabled && !guard.safeMode && !guard.lockdownActive;
    const error = runtime?.error ?? this.windowErrors.get(controller.windowId) ?? null;
    const turns: VoiceTurnRecord[] = isPrivateWindow
      ? []
      : runtime
        ? runtime.turns.map((t) => ({ ...t }))
        : this.db.listVoiceTurns(profileId, { limit: 80 });
    const notes = isPrivateWindow ? [] : this.db.listVoiceNotes(profileId, { limit: 100 });
    const installedModels: InstalledVoiceModelRecord[] = isPrivateWindow
      ? []
      : this.db.listInstalledVoiceModels(profileId);
    const downloads = isPrivateWindow ? [] : this.modelManager.getDownloadStates(profileId);
    const diagnostics = await this.buildDiagnostics(profileId, settings, isPrivateWindow);

    let activeAutopilotTaskId = runtime?.activeAutopilotTaskId ?? null;
    if (!isPrivateWindow && this.autopilotService) {
      try {
        const snap = this.autopilotService.getSnapshot(
          profileId,
          controller.getState().activeWorkspace.id,
          false
        );
        activeAutopilotTaskId =
          snap.activeTask &&
          !['completed', 'failed', 'cancelled', 'blocked'].includes(snap.activeTask.state)
            ? snap.activeTask.taskId
            : null;
      } catch {
        // Keep the last runtime-observed task id if Autopilot is unavailable.
      }
    }

    return {
      profileId,
      isPrivateWindow,
      voiceAllowedInWindow,
      safeMode: guard.safeMode,
      lockdownActive: guard.lockdownActive,
      session,
      sessionId: runtime?.session.id ?? null,
      mode,
      state,
      isMuted: runtime?.muted ?? false,
      isListening: runtime ? this.isListeningState(state) : false,
      isSpeaking: state === 'speaking' || Boolean(runtime?.speechPumping),
      pushToTalkHeld: runtime?.pushToTalkHeld ?? false,
      partialTranscript: runtime?.partialTranscript ?? '',
      finalTranscript: runtime?.finalTranscript ?? '',
      lastAssistantText: runtime?.lastAssistantText ?? '',
      activeRouteKind: runtime?.activeRouteKind ?? null,
      turns,
      notes,
      settings,
      installedModels,
      modelCatalog: this.modelManager.getCatalog(),
      downloads,
      diagnostics,
      error,
      activeAutopilotTaskId,
    };
  }

  // ---------------------------------------------------------------------------
  // State machine transitions & capture / transcription
  // ---------------------------------------------------------------------------

  private isListeningState(state: VoiceSessionState): boolean {
    return state === 'listening';
  }

  private runtimeLanguage(runtime: VoiceRuntime): VoiceResolvedLanguage {
    const sample = `${runtime.finalTranscript} ${runtime.lastAssistantText}`.trim();
    if (!sample) {
      if (runtime.language === 'auto') return 'en';
      return runtime.language;
    }
    return resolveDetectedLanguage(runtime.language, sample);
  }

  private setState(runtime: VoiceRuntime, to: VoiceSessionState, emit = true): boolean {
    const from = runtime.sm.state;
    if (from === to) return true;
    if (!runtime.sm.can(to)) return false;
    try {
      runtime.sm.transition(to);
    } catch {
      return false;
    }
    const state = runtime.sm.state;
    runtime.session.state = state;
    runtime.session.error = runtime.error;
    if (state === 'ended') {
      runtime.session.endedAt = this.now();
    }
    try {
      this.db.updateVoiceSession(runtime.session.id, runtime.session.profileId, {
        state,
        endedAt: runtime.session.endedAt ?? undefined,
        error: runtime.error,
      });
    } catch (err) {
      this.emitEvent(runtime.controller.windowId, {
        type: 'error',
        sessionId: runtime.session.id,
        code: 'VOICE_SESSION_PERSIST_FAILED',
        message: `Voice session state could not be saved locally: ${safeError(err)}`,
        recoverable: true,
      });
    }
    if (emit) {
      this.emitEvent(runtime.controller.windowId, {
        type: 'state',
        sessionId: runtime.session.id,
        state,
        mode: runtime.session.mode,
      });
      this.scheduleSnapshot(runtime.controller.windowId);
    }
    return true;
  }

  private toListening(runtime: VoiceRuntime): void {
    if (runtime.ending) return;
    let state = runtime.sm.state;
    if (
      state === 'listening' ||
      state === 'paused' ||
      state === 'muted' ||
      state === 'requesting_permission' ||
      state === 'initializing' ||
      state === 'ending' ||
      state === 'ended' ||
      state === 'idle'
    ) {
      return;
    }
    if (
      state === 'speaking' ||
      state === 'processing' ||
      state === 'waiting_response' ||
      state === 'detecting_speech'
    ) {
      if (state === 'detecting_speech' || !runtime.sm.can('listening')) {
        if (runtime.sm.can('interrupted')) {
          this.setState(runtime, 'interrupted');
          state = runtime.sm.state;
        }
      }
    }
    if (state === 'interrupted') {
      this.setState(runtime, 'listening');
      return;
    }
    if (state === 'transcribing' || state === 'connecting_engine' || state === 'error') {
      this.setState(runtime, 'listening');
      return;
    }
    if (runtime.sm.can('listening')) {
      this.setState(runtime, 'listening');
    }
  }

  private enterProcessing(runtime: VoiceRuntime): boolean {
    if (runtime.ending) return false;
    if (runtime.sm.state === 'processing') return true;
    if (runtime.sm.state === 'paused' || runtime.sm.state === 'muted') {
      if (!this.setState(runtime, 'listening')) return false;
    }
    let state = runtime.sm.state;
    if (state === 'listening' || state === 'connecting_engine') {
      if (state === 'connecting_engine') {
        if (!this.setState(runtime, 'listening')) return false;
      }
      if (!this.setState(runtime, 'transcribing')) return false;
      state = runtime.sm.state;
    }
    if (state === 'error') {
      if (!this.setState(runtime, 'listening')) return false;
      if (!this.setState(runtime, 'transcribing')) return false;
      state = runtime.sm.state;
    }
    if (
      state === 'detecting_speech' ||
      state === 'speaking' ||
      state === 'waiting_response'
    ) {
      if (!this.setState(runtime, 'interrupted')) return false;
      state = runtime.sm.state;
    }
    if (state === 'interrupted') {
      return this.setState(runtime, 'processing');
    }
    if (state === 'transcribing') {
      return this.setState(runtime, 'processing');
    }
    return (runtime.sm.state as VoiceSessionState) === 'processing';
  }

  private canAcceptCaptureAudio(runtime: VoiceRuntime): boolean {
    if (runtime.ending || !runtime.micAuthorized || runtime.muted || runtime.paused) return false;
    if (runtime.session.mode === 'read_aloud') return false;
    if (runtime.session.mode === 'push_to_talk' && !runtime.pushToTalkHeld) return false;
    const state = runtime.sm.state;
    if (state === 'listening' || state === 'detecting_speech') return true;
    if (runtime.settings.bargeInEnabled) {
      return (
        state === 'speaking' ||
        state === 'processing' ||
        state === 'waiting_response' ||
        state === 'interrupted'
      );
    }
    return false;
  }

  private appendNoteAudio(runtime: VoiceRuntime, pcm: Int16Array): void {
    if (runtime.notesAudioLimitReached || pcm.length === 0) return;
    if (runtime.notesAudioSamples + pcm.length > MAX_NOTE_AUDIO_SAMPLES) {
      runtime.notesAudioLimitReached = true;
      return;
    }
    runtime.notesAudioChunks.push(pcm);
    runtime.notesAudioSamples += pcm.length;
  }

  private beginCapture(runtime: VoiceRuntime): boolean {
    if (runtime.captureActive || runtime.finalizing || runtime.ending) return false;
    if (!this.canAcceptCaptureAudio(runtime)) return false;
    const allowed =
      runtime.sm.state === 'listening' ||
      runtime.sm.state === 'detecting_speech' ||
      runtime.sm.state === 'interrupted';
    if (!allowed) return false;
    if (runtime.sm.state !== 'detecting_speech') {
      if (!this.setState(runtime, 'detecting_speech')) return false;
    }
    const turnId = runtime.turnTracker.begin();
    runtime.captureActive = true;
    runtime.finalizing = false;
    runtime.utterance.clear();
    runtime.partialSession = new ChunkedTranscriptionSession({
      recognizer: this.recognizer,
      modelId: runtime.settings.recognitionModelId,
      profileId: runtime.session.profileId,
      language: runtime.language,
    });
    runtime.partialAbort = null;
    runtime.partialInFlight = false;
    runtime.partialTranscript = '';
    runtime.finalTranscript = '';
    runtime.latency.record('speech_onset', 0);
    if (runtime.session.mode === 'notes') runtime.notesStartedAt ??= this.now();
    void turnId;
    this.scheduleSnapshot(runtime.controller.windowId);
    return true;
  }

  private requestPartial(runtime: VoiceRuntime): void {
    if (
      !runtime.settings.partialTranscripts ||
      !runtime.partialSession ||
      runtime.partialInFlight ||
      runtime.ending ||
      runtime.sm.state !== 'detecting_speech'
    ) {
      return;
    }
    const session = runtime.partialSession;
    if (!session.canRequestPartial()) return;
    const turnId = runtime.turnTracker.activeTurnId;
    if (!turnId) return;
    const controller = new AbortController();
    runtime.partialAbort = controller;
    runtime.partialInFlight = true;
    void session
      .requestPartial(controller.signal)
      .then((result) => {
        if (runtime.partialAbort === controller) runtime.partialAbort = null;
        if (!result || !result.text || runtime.ending || controller.signal.aborted) return;
        if (
          !runtime.turnTracker.isCurrent(turnId) ||
          runtime.sm.state !== 'detecting_speech' ||
          !runtime.captureActive
        ) {
          return;
        }
        const language = resolveDetectedLanguage(runtime.language, result.text);
        runtime.partialTranscript = result.text;
        this.emitEvent(runtime.controller.windowId, {
          type: 'transcript',
          sessionId: runtime.session.id,
          turnId,
          role: 'user',
          text: result.text,
          isFinal: false,
          language,
        });
        this.scheduleSnapshot(runtime.controller.windowId);
      })
      .catch(() => {
        // Partial transcripts are advisory; final transcription remains authoritative.
      })
      .finally(() => {
        if (runtime.partialSession === session) runtime.partialInFlight = false;
      });
  }

  private cancelAssistantCapture(runtime: VoiceRuntime, stopRequest: boolean): void {
    const capture = runtime.assistantCapture;
    if (!capture) return;
    capture.cancelled = true;
    runtime.assistantCapture = null;
    if (stopRequest && capture.requestId && this.assistantService) {
      void this.assistantService.stopRequest(
        runtime.session.profileId,
        runtime.controller.isPrivateWindow,
        capture.requestId
      );
    }
    void this.assistantService;
  }

  private prepareBargeIn(runtime: VoiceRuntime): void {
    // Preserve VAD, pre-roll and the current chunk: they belong to the new utterance.
    runtime.turnTracker.cancelActive();
    runtime.turnAbort?.abort();
    runtime.turnAbort = null;
    runtime.partialAbort?.abort();
    runtime.partialAbort = null;
    runtime.partialSession = null;
    runtime.partialInFlight = false;
    runtime.utterance.clear();
    runtime.captureActive = false;
    runtime.finalizing = false;
    runtime.partialTranscript = '';
    this.cancelAssistantCapture(runtime, true);
    this.stopSpeechInternal(runtime, 'interrupted', { emit: true });
    if (runtime.sm.state !== 'interrupted' && runtime.sm.state !== 'listening') {
      if (runtime.sm.can('interrupted')) this.setState(runtime, 'interrupted');
      else if (runtime.sm.can('listening')) this.setState(runtime, 'listening');
      else this.toListening(runtime);
    }
  }

  private async finalizeUtterance(runtime: VoiceRuntime, reason: string): Promise<void> {
    void reason;
    if (
      runtime.finalizing ||
      !runtime.captureActive ||
      runtime.ending ||
      runtime.sm.state === 'ended' ||
      runtime.sm.state === 'ending'
    ) {
      return;
    }
    runtime.finalizing = true;
    runtime.captureActive = false;
    const turnId = runtime.turnTracker.activeTurnId;
    runtime.partialAbort?.abort();
    runtime.partialAbort = null;
    runtime.partialSession = null;
    runtime.partialInFlight = false;
    const samples = runtime.utterance.read();
    runtime.utterance.clear();
    runtime.preRoll.clear();
    const minSamples = Math.round(VOICE_SAMPLE_RATE * 0.15);
    if (!turnId || samples.length < minSamples) {
      runtime.finalizing = false;
      runtime.partialTranscript = '';
      if (runtime.sm.state === 'detecting_speech') {
        this.setState(runtime, 'interrupted', false);
        this.toListening(runtime);
      }
      this.scheduleSnapshot(runtime.controller.windowId);
      return;
    }
    if (runtime.sm.state !== 'detecting_speech') {
      if (!this.setState(runtime, 'transcribing')) {
        runtime.finalizing = false;
        this.toListening(runtime);
        return;
      }
    } else if (!this.setState(runtime, 'transcribing')) {
      runtime.finalizing = false;
      return;
    }

    const abort = new AbortController();
    runtime.turnAbort = abort;
    const started = this.now();
    try {
      const result = await this.recognizer.transcribe({
        pcm: samples,
        sampleRate: VOICE_SAMPLE_RATE,
        language: runtime.language,
        modelId: runtime.settings.recognitionModelId,
        profileId: runtime.session.profileId,
        signal: abort.signal,
      });
      if (
        runtime.ending ||
        abort.signal.aborted ||
        !runtime.turnTracker.isCurrent(turnId) ||
        runtime.sm.state !== 'transcribing'
      ) {
        runtime.finalizing = false;
        return;
      }
      runtime.turnAbort = null;
      runtime.latency.record('transcription_total', result.inferenceMs);
      runtime.latency.record('endpoint_to_transcript', this.now() - started);
      this.verifiedRecognition.add(result.language);
      this.invalidateDiagnostics(runtime.session.profileId);
      const text = result.text.trim();
      if (!text) {
        runtime.finalizing = false;
        runtime.partialTranscript = '';
        runtime.turnTracker.complete(turnId);
        this.toListening(runtime);
        this.scheduleSnapshot(runtime.controller.windowId);
        return;
      }
      const language =
        runtime.language === 'auto'
          ? resolveDetectedLanguage('auto', text)
          : result.language;
      runtime.partialTranscript = '';
      runtime.finalTranscript = text;
      runtime.finalizing = false;

      if (runtime.session.mode === 'notes') {
        runtime.notesActive = true;
        runtime.notesStartedAt ??= started;
        const existing = runtime.notesTranscript.trim();
        runtime.notesTranscript = existing ? `${existing}\n${text}` : text;
        this.addTurn(runtime, 'user', text, language, 'final', 'notes_start', 'Voice note');
        this.emitEvent(runtime.controller.windowId, {
          type: 'transcript',
          sessionId: runtime.session.id,
          turnId,
          role: 'user',
          text,
          isFinal: true,
          language,
        });
        runtime.turnTracker.complete(turnId);
        this.toListening(runtime);
        this.scheduleSnapshot(runtime.controller.windowId);
        return;
      }

      if (runtime.session.mode === 'dictation') {
        const existing = runtime.dictationText.trim();
        runtime.dictationText = existing ? `${existing} ${text}` : text;
        this.addTurn(runtime, 'user', text, language, 'final', 'dictation', 'Dictation');
        this.emitEvent(runtime.controller.windowId, {
          type: 'transcript',
          sessionId: runtime.session.id,
          turnId,
          role: 'user',
          text,
          isFinal: true,
          language,
        });
        runtime.turnTracker.complete(turnId);
        this.toListening(runtime);
        this.scheduleSnapshot(runtime.controller.windowId);
        return;
      }

      await this.routeAndRespond(runtime, text, language, turnId, { source: 'voice' });
    } catch (err) {
      runtime.finalizing = false;
      runtime.turnAbort = null;
      if (
        abort.signal.aborted ||
        runtime.ending ||
        !runtime.turnTracker.isCurrent(turnId)
      ) {
        return;
      }
      runtime.turnTracker.cancelActive();
      runtime.error = `Speech recognition failed: ${safeError(err)}`;
      this.addTurn(
        runtime,
        'system',
        runtime.error,
        this.runtimeLanguage(runtime),
        'error',
        'clarify',
        'Speech recognition'
      );
      this.emitEvent(runtime.controller.windowId, {
        type: 'error',
        sessionId: runtime.session.id,
        code: 'VOICE_TRANSCRIPTION_FAILED',
        message: runtime.error,
        recoverable: true,
      });
      this.toListening(runtime);
      this.scheduleSnapshot(runtime.controller.windowId);
    }
  }

  private async routeAndRespond(
    runtime: VoiceRuntime,
    text: string,
    language: VoiceResolvedLanguage,
    turnId: string,
    meta: { source: 'voice' | 'text' }
  ): Promise<void> {
    void meta;
    if (runtime.ending || runtime.sm.state === 'ended') return;
    if (!this.enterProcessing(runtime)) {
      runtime.turnTracker.complete(turnId);
      this.toListening(runtime);
      return;
    }
    const started = this.now();
    const controller = runtime.controller;
    const state = controller.getState();
    const profileId = runtime.session.profileId;
    const workspaceId = state.activeWorkspace.id;
    let autopilotSnap: AgentSnapshot | null = null;
    try {
      autopilotSnap = this.autopilotService?.getSnapshot(profileId, workspaceId, false) ?? null;
    } catch {
      autopilotSnap = null;
    }
    const decision = routeVoiceUtterance(text, {
      searchEngine: state.settings.searchEngine,
      autopilotEnabled: autopilotSnap?.settings.autopilotEnabled ?? false,
      hasActiveAutopilot: hasActiveAutopilot(autopilotSnap),
      activeAutopilotObjective: autopilotSnap?.activeTask?.objective ?? null,
      isSpeaking: runtime.sm.state === 'speaking',
    });
    if (runtime.ending || !runtime.turnTracker.isCurrent(turnId)) return;
    runtime.activeRouteKind = decision.kind;
    runtime.latency.record('transcript_to_route', this.now() - started);

    const now = this.now();
    this.addTurn(
      runtime,
      'user',
      text,
      language,
      'final',
      decision.kind,
      decision.label,
      Math.max(0, now - started)
    );
    this.emitEvent(controller.windowId, {
      type: 'transcript',
      sessionId: runtime.session.id,
      turnId,
      role: 'user',
      text,
      isFinal: true,
      language,
    });

    try {
      await this.dispatchDecision(runtime, decision, text, language, turnId);
    } catch (err) {
      if (runtime.ending || !runtime.turnTracker.isCurrent(turnId)) return;
      await this.deliverReply(
        runtime,
        `I could not complete that request. ${safeError(err)}`,
        language,
        { routeKind: decision.kind === 'unsupported' ? 'clarify' : decision.kind, status: 'error' }
      );
    }
    runtime.turnTracker.complete(turnId);
  }

  private invalidateDiagnostics(profileId: string): void {
    for (const key of [...this.diagnosticsCache.keys()]) {
      if (key.startsWith(`${profileId}:`)) this.diagnosticsCache.delete(key);
    }
  }

  private addTurn(
    runtime: VoiceRuntime,
    role: VoiceTurnRecord['role'],
    text: string,
    language: VoiceResolvedLanguage,
    status: VoiceTurnRecord['status'],
    routeKind?: VoiceRouteKind,
    routeLabel?: string,
    latencyMs?: number
  ): VoiceTurnRecord {
    const turn: VoiceTurnRecord = {
      id: newId('turn'),
      sessionId: runtime.session.id,
      profileId: runtime.session.profileId,
      role,
      text,
      language,
      status,
      routeKind,
      routeLabel,
      latencyMs,
      createdAt: this.now(),
    };
    runtime.turns.push(turn);
    if (runtime.turns.length > MAX_PARTIAL_TURNS) {
      runtime.turns.splice(0, runtime.turns.length - MAX_PARTIAL_TURNS);
    }
    runtime.session.turnCount = runtime.turns.filter((t) => t.role !== 'system').length;
    try {
      this.db.updateVoiceSession(runtime.session.id, runtime.session.profileId, {
        state: runtime.sm.state,
        error: runtime.error,
      });
    } catch {
      // Turn persistence below reports storage problems to the user.
    }
    if (runtime.settings.persistTranscripts) {
      try {
        this.db.addVoiceTranscript(turn);
      } catch (err) {
        this.emitEvent(runtime.controller.windowId, {
          type: 'error',
          sessionId: runtime.session.id,
          code: 'VOICE_TRANSCRIPT_PERSIST_FAILED',
          message: `Transcript could not be saved locally: ${safeError(err)}`,
          recoverable: true,
        });
      }
    }
    this.scheduleSnapshot(runtime.controller.windowId);
    return turn;
  }

  private async dispatchDecision(
    runtime: VoiceRuntime,
    decision: VoiceRouteDecision,
    text: string,
    language: VoiceResolvedLanguage,
    turnId: string
  ): Promise<void> {
    const controller = runtime.controller;
    const state = controller.getState();
    const tabId = state.activeTabId ?? undefined;

    switch (decision.kind) {
      case 'browser_command': {
        const commandText = (decision.payload.commandText ?? text).trim();
        const result = await controller.executeDeterministicCommand(
          commandText as DeterministicCommandType
        );
        const reply =
          result.kind === 'unsupported' || result.kind === 'error' || result.kind === 'failed'
            ? result.message?.trim() || decision.spokenReply
            : result.message?.trim() || decision.spokenReply || decision.label;
        await this.deliverReply(runtime, reply, language, {
          routeKind: 'browser_command',
        });
        return;
      }
      case 'navigate': {
        const normalizedUrl = isHttpUrl(decision.payload.normalizedUrl);
        if (!normalizedUrl) {
          await this.deliverReply(
            runtime,
            decision.payload.clarification ||
              'I could not resolve that as a safe website address. Say the full domain.',
            language,
            { routeKind: 'navigate' }
          );
          return;
        }
        const result = await controller.submitIntent(normalizedUrl, tabId, 'navigate');
        await this.deliverReply(runtime, result.message?.trim() || decision.spokenReply, language, {
          routeKind: 'navigate',
        });
        return;
      }
      case 'search': {
        const query = (decision.payload.query ?? '').trim();
        if (query.length < 2) {
          await this.deliverReply(runtime, 'What should I search for?', language, {
            routeKind: 'search',
          });
          return;
        }
        const result = await controller.submitIntent(query, tabId, 'search');
        await this.deliverReply(runtime, result.message?.trim() || decision.spokenReply, language, {
          routeKind: 'search',
        });
        return;
      }
      case 'assistant_qa':
        await this.dispatchAssistantQa(runtime, decision, language, turnId);
        return;
      case 'clarify':
        await this.deliverReply(
          runtime,
          decision.payload.clarification || decision.spokenReply,
          language,
          { routeKind: 'clarify' }
        );
        return;
      case 'blocked_consequential':
        await this.deliverReply(
          runtime,
          decision.spokenReply ||
            'I cannot approve or perform that consequential action by voice. Please open Verb Guard and review it yourself.',
          language,
          { routeKind: 'blocked_consequential' }
        );
        return;
      case 'unsupported':
        await this.deliverReply(runtime, decision.spokenReply, language, {
          routeKind: 'unsupported',
        });
        return;
      case 'read_aloud':
        await this.dispatchReadAloud(runtime, language);
        return;
      case 'notes_start':
        await this.dispatchNotesStart(runtime, language);
        return;
      case 'autopilot_start':
      case 'autopilot_pause':
      case 'autopilot_resume':
      case 'autopilot_cancel':
      case 'autopilot_progress':
      case 'autopilot_revise':
        await this.dispatchAutopilot(runtime, decision, text, language);
        return;
      case 'session_stop':
        await this.dispatchSessionStop(runtime, language);
        return;
      case 'session_mute':
        await this.dispatchSessionMute(runtime, language);
        return;
      case 'session_pause':
        await this.dispatchSessionPause(runtime, language);
        return;
      case 'session_resume':
        await this.dispatchSessionResume(runtime, language);
        return;
      case 'dictation':
      default:
        await this.deliverReply(runtime, decision.spokenReply, language, {
          routeKind: decision.kind === 'dictation' ? 'dictation' : 'clarify',
        });
    }
  }

  private async dispatchNotesStart(
    runtime: VoiceRuntime,
    language: VoiceResolvedLanguage
  ): Promise<void> {
    if (runtime.session.mode === 'notes' && runtime.notesActive) {
      await this.deliverReply(runtime, 'A voice note is already recording.', language, {
        routeKind: 'notes_start',
      });
      return;
    }
    runtime.session.mode = 'notes';
    runtime.notesActive = true;
    runtime.notesTranscript = '';
    runtime.notesStartedAt = this.now();
    runtime.notesAudioChunks = [];
    runtime.notesAudioSamples = 0;
    runtime.notesAudioLimitReached = false;
    runtime.noteSaved = false;
    await this.deliverReply(
      runtime,
      'Voice note started. Tap Stop Note when you are done; audio is saved only if you explicitly opt in.',
      language,
      { routeKind: 'notes_start' }
    );
  }

  private async dispatchSessionStop(
    runtime: VoiceRuntime,
    language: VoiceResolvedLanguage
  ): Promise<void> {
    const text = 'Voice session stopped.';
    runtime.lastAssistantText = text;
    runtime.activeRouteKind = 'session_stop';
    this.addTurn(runtime, 'assistant', text, language, 'final', 'session_stop', 'Stop voice');
    this.emitEvent(runtime.controller.windowId, {
      type: 'assistant-text',
      sessionId: runtime.session.id,
      turnId: newId('assistant'),
      text,
      isFinal: true,
      routeKind: 'session_stop',
    });
    await this.endRuntime(runtime, 'ended', { autoSaveNotes: true });
  }

  private async dispatchSessionMute(
    runtime: VoiceRuntime,
    language: VoiceResolvedLanguage
  ): Promise<void> {
    const text = 'Microphone muted.';
    runtime.lastAssistantText = text;
    runtime.activeRouteKind = 'session_mute';
    runtime.muted = true;
    this.addTurn(runtime, 'assistant', text, language, 'final', 'session_mute', 'Mute');
    this.emitEvent(runtime.controller.windowId, {
      type: 'assistant-text',
      sessionId: runtime.session.id,
      turnId: newId('assistant'),
      text,
      isFinal: true,
      routeKind: 'session_mute',
    });
    this.stopSpeechInternal(runtime, 'muted', { emit: true });
    this.clearCaptureState(runtime);
    if (runtime.sm.state !== 'muted') {
      if (runtime.sm.state !== 'interrupted' && runtime.sm.state !== 'listening') {
        if (runtime.sm.can('interrupted')) this.setState(runtime, 'interrupted');
        else if (runtime.sm.can('listening')) this.setState(runtime, 'listening');
      }
      if (!this.setState(runtime, 'muted')) {
        if (runtime.sm.can('listening')) this.setState(runtime, 'listening');
        if (runtime.sm.can('interrupted')) this.setState(runtime, 'interrupted');
        this.setState(runtime, 'muted');
      }
    }
    this.scheduleSnapshot(runtime.controller.windowId);
  }

  private async dispatchSessionPause(
    runtime: VoiceRuntime,
    language: VoiceResolvedLanguage
  ): Promise<void> {
    const text = 'Voice paused. Say resume or tap Resume when ready.';
    runtime.lastAssistantText = text;
    runtime.activeRouteKind = 'session_pause';
    runtime.paused = true;
    this.addTurn(runtime, 'assistant', text, language, 'final', 'session_pause', 'Pause');
    this.emitEvent(runtime.controller.windowId, {
      type: 'assistant-text',
      sessionId: runtime.session.id,
      turnId: newId('assistant'),
      text,
      isFinal: true,
      routeKind: 'session_pause',
    });
    this.stopSpeechInternal(runtime, 'paused', { emit: true });
    this.clearCaptureState(runtime);
    if (runtime.sm.state !== 'paused') {
      if (runtime.sm.state !== 'listening' && !this.setState(runtime, 'listening')) {
        if (this.setState(runtime, 'interrupted')) this.setState(runtime, 'listening');
      }
      if (runtime.sm.state === 'listening') this.setState(runtime, 'paused');
    }
    this.scheduleSnapshot(runtime.controller.windowId);
  }

  private async dispatchSessionResume(
    runtime: VoiceRuntime,
    language: VoiceResolvedLanguage
  ): Promise<void> {
    runtime.paused = false;
    const text = 'Voice resumed.';
    runtime.lastAssistantText = text;
    runtime.activeRouteKind = 'session_resume';
    this.addTurn(runtime, 'assistant', text, language, 'final', 'session_resume', 'Resume');
    this.emitEvent(runtime.controller.windowId, {
      type: 'assistant-text',
      sessionId: runtime.session.id,
      turnId: newId('assistant'),
      text,
      isFinal: true,
      routeKind: 'session_resume',
    });
    if (runtime.sm.state === 'paused') this.setState(runtime, 'listening');
    this.scheduleSnapshot(runtime.controller.windowId);
  }

  private async dispatchReadAloud(
    runtime: VoiceRuntime,
    language: VoiceResolvedLanguage
  ): Promise<void> {
    const controller = runtime.controller;
    let text = '';
    const tabId = controller.getState().activeTabId;
    if (tabId) {
      try {
        text = (await controller.extractTabSelectionText(tabId)).trim();
      } catch {
        text = '';
      }
    }
    if (!text) {
      const article = controller.getState().readerArticle;
      if (article?.contentHtml) text = stripHtmlToText(article.contentHtml);
      if (!text && article?.excerpt) text = article.excerpt.trim();
    }
    if (!text) {
      await this.deliverReply(
        runtime,
        'I could not find selected text or an open Reader Mode article to read aloud.',
        language,
        { routeKind: 'read_aloud' }
      );
      return;
    }
    text = text.slice(0, MAX_READ_ALOUD_CHARS);
    runtime.activeRouteKind = 'read_aloud';
    runtime.lastAssistantText = text;
    const turn = this.addTurn(runtime, 'assistant', text, language, 'final', 'read_aloud', 'Read aloud');
    this.emitEvent(runtime.controller.windowId, {
      type: 'assistant-text',
      sessionId: runtime.session.id,
      turnId: turn.id,
      text,
      isFinal: true,
      routeKind: 'read_aloud',
    });
    await this.startSpeechForCompleteText(runtime, text, language, {
      routeKind: 'read_aloud',
      force: true,
      preferredVoice: runtime.settings.synthesisVoice,
      rate: runtime.settings.speechRate,
      endSessionAfterSpeech: runtime.session.mode === 'read_aloud',
    });
  }

  private autopilotAnnouncementKey(snapshot: AgentSnapshot | null): string | null {
    if (!snapshot?.activeTask) return null;
    return `${snapshot.activeTask.taskId}:${snapshot.activeTask.state}:${
      snapshot.pendingApproval?.approvalId ?? ''
    }:${snapshot.activeTask.currentActionLabel ?? ''}:${
      snapshot.pendingApproval?.destinationOrigin ?? ''
    }`;
  }

  private async dispatchAutopilot(
    runtime: VoiceRuntime,
    decision: VoiceRouteDecision,
    text: string,
    language: VoiceResolvedLanguage
  ): Promise<void> {
    const service = this.autopilotService;
    if (!service) {
      await this.deliverReply(
        runtime,
        'Verb Autopilot is not available in this window. Normal browsing is unaffected.',
        language,
        { routeKind: decision.kind }
      );
      return;
    }
    const controller = runtime.controller;
    const profileId = runtime.session.profileId;
    const workspaceId = controller.getState().activeWorkspace.id;
    controller.openAutopilotSidebar(true);

    let snapshot: AgentSnapshot | null = null;
    try {
      snapshot = service.getSnapshot(profileId, workspaceId, false);
    } catch {
      snapshot = null;
    }
    const taskId = snapshot?.activeTask?.taskId ?? runtime.activeAutopilotTaskId;

    try {
      switch (decision.kind) {
        case 'autopilot_start': {
          if (hasActiveAutopilot(snapshot)) {
            await this.deliverReply(
              runtime,
              'An Autopilot task is already active. Say stop the task first, or ask me to revise its objective.',
              language,
              { routeKind: 'autopilot_start' }
            );
            return;
          }
          const objective = (
            decision.payload.objective?.trim() || extractAutopilotObjective(text)
          ).trim();
          if (!objective) {
            await this.deliverReply(
              runtime,
              'What should Autopilot research, compare, or prepare?',
              language,
              { routeKind: 'autopilot_start' }
            );
            return;
          }
          // Voice never supplies origins or approvals; plan review is always required.
          const nextSnapshot = await service.startTask(profileId, workspaceId, false, {
            objective: objective.slice(0, 2000),
            workflowKind: decision.payload.workflowKind,
            requirePlanReview: true,
          });
          runtime.activeAutopilotTaskId = nextSnapshot.activeTask?.taskId ?? null;
          runtime.lastAutopilotAnnouncementKey = this.autopilotAnnouncementKey(nextSnapshot);
          const reply =
            decision.spokenReply?.trim() ||
            'I prepared a bounded Autopilot plan. Review the plan and any approvals visually before it proceeds. Voice cannot approve consequential actions.';
          await this.deliverReply(runtime, reply, language, {
            routeKind: 'autopilot_start',
          });
          return;
        }
        case 'autopilot_pause': {
          if (!taskId) {
            await this.deliverReply(runtime, 'There is no active Autopilot task to pause.', language, {
              routeKind: 'autopilot_pause',
            });
            return;
          }
          const nextSnapshot = await service.pauseTask(profileId, workspaceId, taskId);
          runtime.activeAutopilotTaskId = nextSnapshot.activeTask?.taskId ?? null;
          runtime.lastAutopilotAnnouncementKey = this.autopilotAnnouncementKey(nextSnapshot);
          await this.deliverReply(
            runtime,
            decision.spokenReply?.trim() || 'Autopilot task paused.',
            language,
            { routeKind: 'autopilot_pause' }
          );
          return;
        }
        case 'autopilot_resume': {
          if (!taskId) {
            await this.deliverReply(runtime, 'There is no paused Autopilot task to resume.', language, {
              routeKind: 'autopilot_resume',
            });
            return;
          }
          const nextSnapshot = await service.resumeTask(profileId, workspaceId, taskId);
          runtime.activeAutopilotTaskId = nextSnapshot.activeTask?.taskId ?? null;
          runtime.lastAutopilotAnnouncementKey = this.autopilotAnnouncementKey(nextSnapshot);
          if (nextSnapshot.activeTask?.state === 'awaiting_plan_review') {
            await this.deliverReply(
              runtime,
              'The Autopilot plan still needs visual review. Voice cannot approve it or start execution; review the plan in the Autopilot panel.',
              language,
              { routeKind: 'autopilot_resume' }
            );
            return;
          }
          await this.deliverReply(
            runtime,
            decision.spokenReply?.trim() || 'Autopilot task resumed.',
            language,
            { routeKind: 'autopilot_resume' }
          );
          return;
        }
        case 'autopilot_cancel': {
          if (!taskId) {
            await this.deliverReply(runtime, 'There is no active Autopilot task to cancel.', language, {
              routeKind: 'autopilot_cancel',
            });
            return;
          }
          const nextSnapshot = await service.cancelTask(profileId, workspaceId, taskId);
          runtime.activeAutopilotTaskId = nextSnapshot.activeTask?.taskId ?? null;
          runtime.lastAutopilotAnnouncementKey = this.autopilotAnnouncementKey(nextSnapshot);
          await this.deliverReply(
            runtime,
            decision.spokenReply?.trim() || 'Cancelling the Autopilot task.',
            language,
            { routeKind: 'autopilot_cancel' }
          );
          return;
        }
        case 'autopilot_progress': {
          const latest = service.getSnapshot(profileId, workspaceId, false);
          const summary = summarizeAutopilotTask(latest);
          const progress = describeAutopilotProgress(latest);
          runtime.activeAutopilotTaskId = latest.activeTask?.taskId ?? null;
          runtime.lastAutopilotAnnouncementKey = this.autopilotAnnouncementKey(latest);
          this.emitEvent(controller.windowId, {
            type: 'autopilot-status',
            text: summary.text,
            taskId: summary.taskId,
            state: summary.state,
          });
          await this.deliverReply(runtime, progress, language, {
            routeKind: 'autopilot_progress',
          });
          return;
        }
        case 'autopilot_revise': {
          if (!taskId || !snapshot?.activeTask) {
            await this.deliverReply(
              runtime,
              'There is no active Autopilot task to revise.',
              language,
              { routeKind: 'autopilot_revise' }
            );
            return;
          }
          const revision = (
            decision.payload.objective?.trim() || extractAutopilotObjective(text)
          ).trim();
          if (!revision) {
            await this.deliverReply(
              runtime,
              'What constraint should I add to the active Autopilot objective?',
              language,
              { routeKind: 'autopilot_revise' }
            );
            return;
          }
          const objective = buildObjectiveRevision(snapshot.activeTask.objective, revision, 2000);
          // Spoken words never extend allowed origins or approve anything.
          const nextSnapshot = await service.updateObjective(profileId, workspaceId, {
            taskId,
            objective,
          });
          runtime.activeAutopilotTaskId = nextSnapshot.activeTask?.taskId ?? null;
          runtime.lastAutopilotAnnouncementKey = this.autopilotAnnouncementKey(nextSnapshot);
          await this.deliverReply(
            runtime,
            decision.spokenReply?.trim() ||
              'I updated the Autopilot objective. Review the revised plan and any approvals visually; voice cannot approve actions.',
            language,
            { routeKind: 'autopilot_revise' }
          );
          return;
        }
        default:
          return;
      }
    } catch (err) {
      await this.deliverReply(
        runtime,
        `I could not update Autopilot. ${safeError(err)}`,
        language,
        { routeKind: decision.kind, status: 'error' }
      );
    }
  }

  private async dispatchAssistantQa(
    runtime: VoiceRuntime,
    decision: VoiceRouteDecision,
    language: VoiceResolvedLanguage,
    turnId: string
  ): Promise<void> {
    const assistant = this.assistantService;
    if (!assistant) {
      await this.deliverReply(
        runtime,
        'The local assistant is not available in this window. Check local AI in Verb Pulse.',
        language,
        { routeKind: 'assistant_qa' }
      );
      return;
    }
    const controller = runtime.controller;
    const profileId = runtime.session.profileId;
    const prompt = (decision.payload.query ?? '').trim();
    if (!prompt) {
      await this.deliverReply(runtime, 'What would you like to ask Verb?', language, {
        routeKind: 'clarify',
      });
      return;
    }

    if (!this.setState(runtime, 'waiting_response')) {
      await this.deliverReply(
        runtime,
        'Voice could not send that request because the session changed state.',
        language,
        { routeKind: 'assistant_qa', status: 'error' }
      );
      return;
    }

    const capture: AssistantCapture = {
      turnId,
      assistantTurnId: newId('assistant'),
      requestId: null,
      conversationId: null,
      messageId: null,
      startedAt: this.now(),
      language,
      fullText: '',
      sawDelta: false,
      finalized: false,
      cancelled: false,
      chunker: new IncrementalSentenceChunker({ minChars: 14, maxChars: 240 }),
    };
    runtime.assistantCapture = capture;

    if (decision.payload.attachCurrentPage) {
      const tabId = controller.getState().activeTabId;
      if (tabId) {
        try {
          await assistant.attachTabs(profileId, false, {
            tabIds: [tabId],
            sourceType: 'webpage',
          });
        } catch (err) {
          this.emitEvent(controller.windowId, {
            type: 'error',
            sessionId: runtime.session.id,
            code: 'VOICE_PAGE_ATTACH_FAILED',
            message: `The current page could not be attached to the assistant request: ${safeError(err)}`,
            recoverable: true,
          });
        }
      }
    }
    if (
      runtime.ending ||
      capture.cancelled ||
      runtime.assistantCapture !== capture ||
      !runtime.turnTracker.isCurrent(turnId)
    ) {
      return;
    }

    if (runtime.settings.autoSpeakResponses) {
      this.beginSpeech(
        runtime,
        language,
        runtime.settings.synthesisVoice,
        runtime.settings.speechRate,
        { sourceComplete: false, endAfterSpeech: false }
      );
    }

    const sendOptions: AssistantSendOptions = {
      prompt,
      taskMode: decision.payload.assistantTaskMode ?? 'chat',
      targetLanguage: language,
      onRequestStarted: (info) => {
        capture.requestId = info.requestId;
        capture.conversationId = info.conversationId;
        capture.messageId = info.messageId;
        if (capture.cancelled || capture.finalized || runtime.assistantCapture !== capture || runtime.ending) {
          void this.assistantService?.stopRequest(
            profileId,
            runtime.controller.isPrivateWindow,
            info.requestId
          );
        }
      },
    };

    try {
      const result = await assistant.sendMessage(profileId, false, sendOptions);
      if (
        runtime.ending ||
        capture.cancelled ||
        capture.finalized ||
        runtime.assistantCapture !== capture
      ) {
        return;
      }
      const status: 'completed' | 'error' | 'interrupted' =
        result.status === 'error'
          ? 'error'
          : result.status === 'interrupted'
            ? 'interrupted'
            : 'completed';
      let finalText = (result.content ?? '').trim() || capture.fullText.trim();
      if (!finalText && status === 'error') {
        finalText = 'I could not get a response from the local assistant. Check local AI in Verb Pulse.';
      }
      this.finalizeAssistantCapture(runtime, capture, {
        finalText,
        status,
        speakOnError: true,
      });
    } catch (err) {
      if (
        runtime.ending ||
        capture.cancelled ||
        capture.finalized ||
        runtime.assistantCapture !== capture
      ) {
        return;
      }
      this.finalizeAssistantCapture(runtime, capture, {
        finalText: `I could not get a response from the local assistant. ${safeError(err)}`,
        status: 'error',
        speakOnError: true,
      });
    }
  }

  private finalizeAssistantCapture(
    runtime: VoiceRuntime,
    capture: AssistantCapture,
    opts: {
      finalText: string;
      status: 'completed' | 'error' | 'interrupted';
      speakOnError: boolean;
    }
  ): void {
    if (capture.finalized) return;
    capture.finalized = true;
    if (runtime.assistantCapture === capture) runtime.assistantCapture = null;
    if (runtime.ending) return;

    const language = capture.language;
    let displayText = opts.finalText.trim();
    if (!capture.sawDelta) {
      runtime.latency.record('response_first_token', Math.max(0, this.now() - capture.startedAt));
    }
    if (!displayText && opts.status === 'error') {
      displayText = 'I could not get a response from the local assistant. Check local AI in Verb Pulse.';
    }
    if (!displayText && opts.status === 'completed') {
      displayText = 'The local assistant returned an empty response.';
    }

    if (displayText) {
      runtime.lastAssistantText = displayText;
      runtime.activeRouteKind = 'assistant_qa';
      const turnStatus: VoiceTurnRecord['status'] =
        opts.status === 'error' ? 'error' : opts.status === 'interrupted' ? 'interrupted' : 'final';
      this.addTurn(
        runtime,
        'assistant',
        displayText,
        language,
        turnStatus,
        'assistant_qa',
        undefined,
        Math.max(0, this.now() - capture.startedAt)
      );
      this.emitEvent(runtime.controller.windowId, {
        type: 'assistant-text',
        sessionId: runtime.session.id,
        turnId: capture.assistantTurnId,
        conversationId: capture.conversationId ?? undefined,
        messageId: capture.messageId ?? undefined,
        text: displayText,
        isFinal: true,
        routeKind: 'assistant_qa',
      });
    }

    if (opts.status === 'interrupted') {
      this.cancelActiveWork(runtime, 'interrupted', { emitSpeechStop: true });
      this.toListening(runtime);
      this.scheduleSnapshot(runtime.controller.windowId);
      return;
    }

    const shouldSpeak =
      runtime.settings.autoSpeakResponses &&
      Boolean(displayText) &&
      (opts.status === 'completed' || opts.speakOnError);
    if (!shouldSpeak) {
      this.finalizeNoSpeech(runtime);
      return;
    }

    if (!runtime.speechRequestId) {
      this.beginSpeech(
        runtime,
        language,
        runtime.settings.synthesisVoice,
        runtime.settings.speechRate,
        { sourceComplete: false, endAfterSpeech: false }
      );
    }
    const tailSegments = capture.chunker.flush();
    if (tailSegments.length > 0) {
      this.enqueueSpeechSegments(runtime, tailSegments, { markLast: false });
    }

    if (!capture.sawDelta) {
      const segments = splitIntoSpeakableSegments(displayText, 240);
      runtime.speechSourceComplete = true;
      if (segments.length === 0) {
        this.finalizeNoSpeech(runtime);
        return;
      }
      this.enqueueSpeechSegments(runtime, segments, { markLast: true });
      return;
    }

    runtime.speechSourceComplete = true;
    if (runtime.speechQueue.length > 0) {
      this.markLastQueued(runtime);
    }
    if (runtime.speechQueue.length > 0) {
      void this.pumpSpeech(runtime, runtime.speechEpoch);
    } else if (!runtime.speechPumping) {
      this.maybeCompleteSpeech(runtime, runtime.speechEpoch);
    }
  }

  private async deliverReply(
    runtime: VoiceRuntime,
    text: string,
    language: VoiceResolvedLanguage,
    opts: {
      routeKind?: VoiceRouteKind;
      status?: 'final' | 'error' | 'interrupted';
      forceSpeak?: boolean;
      preferredVoice?: string | null;
      rate?: number;
      endSessionAfterSpeech?: boolean;
    } = {}
  ): Promise<void> {
    if (runtime.ending) return;
    const clean = text.trim();
    if (!clean) {
      this.finalizeNoSpeech(runtime);
      return;
    }
    runtime.lastAssistantText = clean;
    runtime.activeRouteKind = opts.routeKind ?? runtime.activeRouteKind;
    const turnStatus: VoiceTurnRecord['status'] =
      opts.status === 'error' ? 'error' : opts.status === 'interrupted' ? 'interrupted' : 'final';
    const turn = this.addTurn(
      runtime,
      'assistant',
      clean,
      language,
      turnStatus,
      opts.routeKind,
      undefined
    );
    this.emitEvent(runtime.controller.windowId, {
      type: 'assistant-text',
      sessionId: runtime.session.id,
      turnId: turn.id,
      text: clean,
      isFinal: true,
      routeKind: opts.routeKind,
    });
    const shouldSpeak =
      opts.status !== 'interrupted' &&
      (runtime.settings.autoSpeakResponses || Boolean(opts.forceSpeak));
    if (!shouldSpeak) {
      this.finalizeNoSpeech(runtime);
      return;
    }
    await this.startSpeechForCompleteText(runtime, clean, language, {
      routeKind: opts.routeKind,
      force: Boolean(opts.forceSpeak),
      preferredVoice: opts.preferredVoice ?? runtime.settings.synthesisVoice,
      rate: opts.rate ?? runtime.settings.speechRate,
      endSessionAfterSpeech: Boolean(opts.endSessionAfterSpeech),
    });
  }

  private clearCaptureState(runtime: VoiceRuntime): void {
    runtime.partialAbort?.abort();
    runtime.partialAbort = null;
    runtime.partialSession = null;
    runtime.partialInFlight = false;
    runtime.captureActive = false;
    runtime.finalizing = false;
    runtime.utterance.clear();
    runtime.preRoll.clear();
    runtime.vad.reset();
    runtime.partialTranscript = '';
  }

  private stopSpeechInternal(
    runtime: VoiceRuntime,
    reason: 'interrupted' | 'guard' | 'ended' | 'muted' | 'paused',
    opts: { emit: boolean }
  ): boolean {
    const had =
      runtime.speechRequestId !== null ||
      runtime.sm.state === 'speaking' ||
      runtime.speechPumping ||
      runtime.speechQueue.length > 0;
    this.clearSpeechFields(runtime);
    if (had && opts.emit) {
      this.emitEvent(runtime.controller.windowId, {
        type: 'speech-stop',
        reason,
        sessionId: runtime.session.id,
      });
    }
    return had;
  }

  private clearSpeechFields(runtime: VoiceRuntime): void {
    runtime.speechEpoch += 1;
    runtime.speechAbort?.abort();
    runtime.speechAbort = null;
    runtime.speechPumping = false;
    runtime.speechQueue.length = 0;
    runtime.speechRequestId = null;
    runtime.speechSourceComplete = false;
    runtime.speechTerminalEmitted = false;
    runtime.speechEmittedAny = false;
    runtime.speechHadAudio = false;
    runtime.speechDrainedRequestId = null;
    runtime.speechSeq = 0;
    runtime.speechFirstAudioRecorded = false;
    runtime.endAfterSpeech = false;
  }

  private cancelActiveWork(
    runtime: VoiceRuntime,
    reason: 'interrupted' | 'ended' | 'muted' | 'paused' | 'guard',
    opts: { emitSpeechStop?: boolean } = {}
  ): void {
    this.clearCaptureState(runtime);
    runtime.turnTracker.cancelActive();
    runtime.turnAbort?.abort();
    runtime.turnAbort = null;
    runtime.finalTranscript = '';
    this.cancelAssistantCapture(runtime, true);
    this.stopSpeechInternal(runtime, reason, { emit: opts.emitSpeechStop ?? true });
  }

  private interruptInternal(
    runtime: VoiceRuntime,
    reason: 'interrupted' | 'guard' | 'ended' | 'muted' | 'paused',
    opts: { toListening: boolean }
  ): void {
    this.cancelActiveWork(runtime, reason === 'guard' ? 'guard' : reason, {
      emitSpeechStop: true,
    });
    if (opts.toListening) {
      this.toListening(runtime);
      this.scheduleSnapshot(runtime.controller.windowId);
    }
  }

  // ---------------------------------------------------------------------------
  // Speech synthesis queue / playback synchronization
  // ---------------------------------------------------------------------------

  private beginSpeech(
    runtime: VoiceRuntime,
    language: VoiceResolvedLanguage,
    preferredVoice: string | null,
    rate: number,
    opts: { sourceComplete: boolean; endAfterSpeech: boolean }
  ): void {
    runtime.speechEpoch += 1;
    runtime.speechAbort?.abort();
    runtime.speechAbort = null;
    runtime.speechPumping = false;
    runtime.speechQueue.length = 0;
    runtime.speechRequestId = newId('speech');
    runtime.speechSourceComplete = opts.sourceComplete;
    runtime.speechDrainedRequestId = null;
    runtime.speechTerminalEmitted = false;
    runtime.speechEmittedAny = false;
    runtime.speechHadAudio = false;
    runtime.speechSeq = 0;
    runtime.speechLanguage = language;
    runtime.speechVoice = preferredVoice;
    runtime.speechRate = rate;
    runtime.speechStartedAt = this.now();
    runtime.speechFirstAudioRecorded = false;
    runtime.endAfterSpeech = opts.endAfterSpeech;
  }

  private enqueueSpeechSegments(
    runtime: VoiceRuntime,
    segments: string[],
    opts: { markLast: boolean }
  ): void {
    if (!runtime.speechRequestId || runtime.ending || segments.length === 0) return;
    const tasks: SpeechTask[] = segments.map((text) => ({
      segmentId: newId('seg'),
      sequence: runtime.speechSeq,
      text,
      language: runtime.speechLanguage,
      preferredVoice: runtime.speechVoice,
      rate: runtime.speechRate,
      isLast: false,
    }));
    if (opts.markLast) {
      const last = tasks[tasks.length - 1];
      if (last) last.isLast = true;
    }
    runtime.speechQueue.push(...tasks);
    void this.pumpSpeech(runtime, runtime.speechEpoch);
  }

  private markLastQueued(runtime: VoiceRuntime): void {
    for (let i = runtime.speechQueue.length - 1; i >= 0; i -= 1) {
      const task = runtime.speechQueue[i];
      if (task) {
        task.isLast = true;
        return;
      }
    }
  }

  private async pumpSpeech(runtime: VoiceRuntime, epoch: number): Promise<void> {
    if (runtime.speechPumping || runtime.ending) return;
    if (!runtime.speechRequestId || runtime.speechEpoch !== epoch) return;
    runtime.speechPumping = true;
    const controller = new AbortController();
    runtime.speechAbort = controller;
    let noSpeech = false;
    try {
      while (
        runtime.speechEpoch === epoch &&
        runtime.speechQueue.length > 0 &&
        !runtime.ending &&
        runtime.speechRequestId
      ) {
        const guard = this.safeGuard();
        if (runtime.muted || runtime.paused || guard.safeMode || guard.lockdownActive) {
          break;
        }
        if (runtime.sm.state !== 'speaking') {
          if (!this.setState(runtime, 'speaking')) {
            noSpeech = true;
            break;
          }
        }
        const task = runtime.speechQueue.shift();
        if (!task) break;
        const started = this.now();
        let result: Awaited<ReturnType<SpeechSynthesizer['synthesize']>> | null = null;
        let fallbackReason: string | null = null;
        try {
          result = await this.synthesizer.synthesize({
            text: task.text,
            language: task.language,
            preferredVoice: task.preferredVoice,
            rate: task.rate,
            signal: controller.signal,
          });
          runtime.latency.record('synthesis_total', this.now() - started);
        } catch (err) {
          if (controller.signal.aborted || runtime.speechEpoch !== epoch || runtime.ending) {
            break;
          }
          fallbackReason = `Local speech synthesis failed: ${safeError(err)}`;
        }
        if (
          controller.signal.aborted ||
          runtime.speechEpoch !== epoch ||
          runtime.ending ||
          !runtime.speechRequestId
        ) {
          break;
        }
        const audioBuffer = result?.audio ? Buffer.from(result.audio) : null;
        const audioBase64 = audioBuffer ? audioBuffer.toString('base64') : null;
        if (audioBase64) {
          runtime.speechHadAudio = true;
          if (!runtime.speechFirstAudioRecorded) {
            runtime.speechFirstAudioRecorded = true;
            runtime.latency.record(
              'response_to_first_audio',
              Math.max(0, this.now() - runtime.speechStartedAt)
            );
          }
          this.verifiedSynthesis.add(task.language);
          this.invalidateDiagnostics(runtime.session.profileId);
        } else if (!fallbackReason) {
          fallbackReason =
            result?.textOnlyFallbackReason ??
            'No local speech voice produced audio; showing text only.';
        }
        const isLast =
          task.isLast &&
          runtime.speechSourceComplete &&
          runtime.speechQueue.length === 0;
        runtime.speechEmittedAny = true;
        if (isLast) runtime.speechTerminalEmitted = true;
        this.emitEvent(runtime.controller.windowId, {
          type: 'speech-chunk',
          sessionId: runtime.session.id,
          requestId: runtime.speechRequestId,
          segmentId: task.segmentId,
          sequence: runtime.speechSeq,
          isLast,
          text: task.text,
          language: task.language,
          audioBase64,
          mimeType: audioBase64 ? 'audio/wav' : null,
          sampleRate: VOICE_SAMPLE_RATE,
          textOnlyFallbackReason: audioBase64 ? null : fallbackReason,
        });
        runtime.speechSeq += 1;
      }
    } finally {
      if (runtime.speechEpoch === epoch) {
        runtime.speechPumping = false;
        runtime.speechAbort = null;
        if (noSpeech) {
          this.finalizeNoSpeech(runtime);
        } else if (runtime.speechSourceComplete) {
          this.maybeCompleteSpeech(runtime, epoch);
        }
      }
    }
  }

  private maybeCompleteSpeech(runtime: VoiceRuntime, epoch: number): void {
    if (runtime.ending || runtime.speechEpoch !== epoch) return;
    if (!runtime.speechRequestId || runtime.speechPumping || !runtime.speechSourceComplete) return;
    if (runtime.speechQueue.length > 0) {
      void this.pumpSpeech(runtime, epoch);
      return;
    }
    if (!runtime.speechEmittedAny) {
      this.finalizeNoSpeech(runtime);
      return;
    }
    if (!runtime.speechTerminalEmitted) {
      runtime.speechTerminalEmitted = true;
      this.emitEvent(runtime.controller.windowId, {
        type: 'speech-chunk',
        sessionId: runtime.session.id,
        requestId: runtime.speechRequestId,
        segmentId: newId('seg'),
        sequence: runtime.speechSeq,
        isLast: true,
        text: '',
        language: runtime.speechLanguage,
        audioBase64: null,
        mimeType: null,
        sampleRate: VOICE_SAMPLE_RATE,
        textOnlyFallbackReason: null,
      });
      runtime.speechSeq += 1;
    }
    if (!runtime.speechHadAudio) {
      this.finishSpeech(runtime);
      return;
    }
    if (runtime.speechDrainedRequestId === runtime.speechRequestId) {
      this.finishSpeech(runtime);
    }
  }

  async handlePlaybackDone(
    controller: VoiceWindowController,
    input: { sessionId?: string; requestId?: string }
  ): Promise<VoiceSnapshot> {
    const runtime = this.activeRuntime(controller.windowId, controller.getActiveProfileId());
    if (!runtime || runtime.ending) return await this.buildSnapshot(controller);
    if (input.sessionId && input.sessionId !== runtime.session.id) {
      return await this.buildSnapshot(controller);
    }
    if (!runtime.speechRequestId) return await this.buildSnapshot(controller);
    const requestId = input.requestId ?? runtime.speechRequestId;
    if (requestId !== runtime.speechRequestId) return await this.buildSnapshot(controller);
    runtime.speechDrainedRequestId = requestId;
    if (
      runtime.speechSourceComplete &&
      !runtime.speechPumping &&
      runtime.speechQueue.length === 0
    ) {
      this.maybeCompleteSpeech(runtime, runtime.speechEpoch);
    }
    return await this.buildSnapshot(controller);
  }

  private async startSpeechForCompleteText(
    runtime: VoiceRuntime,
    text: string,
    language: VoiceResolvedLanguage,
    opts: {
      routeKind?: VoiceRouteKind;
      force?: boolean;
      preferredVoice?: string | null;
      rate?: number;
      endSessionAfterSpeech?: boolean;
    }
  ): Promise<void> {
    void opts.routeKind;
    if (runtime.ending) return;
    const allowed = runtime.settings.autoSpeakResponses || Boolean(opts.force);
    if (!allowed) {
      this.finalizeNoSpeech(runtime);
      return;
    }
    const segments = splitIntoSpeakableSegments(text, 240);
    if (segments.length === 0) {
      this.finalizeNoSpeech(runtime);
      return;
    }
    this.beginSpeech(
      runtime,
      language,
      opts.preferredVoice ?? runtime.settings.synthesisVoice,
      opts.rate ?? runtime.settings.speechRate,
      {
        sourceComplete: true,
        endAfterSpeech: Boolean(opts.endSessionAfterSpeech),
      }
    );
    this.enqueueSpeechSegments(runtime, segments, { markLast: true });
    this.scheduleSnapshot(runtime.controller.windowId);
  }

  private finishSpeech(runtime: VoiceRuntime): void {
    const endAfter = runtime.endAfterSpeech || runtime.session.mode === 'read_aloud';
    this.clearSpeechFields(runtime);
    if (runtime.ending) return;
    if (endAfter) {
      void this.endRuntime(runtime, 'ended', { autoSaveNotes: false });
      return;
    }
    if (runtime.muted || runtime.paused) {
      this.scheduleSnapshot(runtime.controller.windowId);
      return;
    }
    this.toListening(runtime);
    this.scheduleSnapshot(runtime.controller.windowId);
  }

  private finalizeNoSpeech(runtime: VoiceRuntime): void {
    if (runtime.ending) return;
    const endAfter = runtime.endAfterSpeech || runtime.session.mode === 'read_aloud';
    this.clearSpeechFields(runtime);
    if (runtime.ending) return;
    if (endAfter) {
      void this.endRuntime(runtime, 'ended', { autoSaveNotes: false });
      return;
    }
    if (runtime.muted || runtime.paused) {
      this.scheduleSnapshot(runtime.controller.windowId);
      return;
    }
    this.toListening(runtime);
    this.scheduleSnapshot(runtime.controller.windowId);
  }

  // ---------------------------------------------------------------------------
  // End-of-session and note audio helpers
  // ---------------------------------------------------------------------------

  private async endRuntime(
    runtime: VoiceRuntime,
    _state: 'ended',
    opts: { autoSaveNotes: boolean; skipSpeechStopEvent?: boolean }
  ): Promise<void> {
    if (runtime.ending || runtime.sm.state === 'ended') return;
    runtime.ending = true;
    runtime.micAuthorized = false;
    const hadSpeech =
      runtime.speechRequestId !== null ||
      runtime.sm.state === 'speaking' ||
      runtime.speechPumping ||
      runtime.speechQueue.length > 0;

    if (
      opts.autoSaveNotes &&
      runtime.notesActive &&
      !runtime.noteSaved &&
      runtime.notesTranscript.trim()
    ) {
      try {
        const text = runtime.notesTranscript.trim();
        const durationMs =
          runtime.notesStartedAt !== null
            ? Math.max(0, this.now() - runtime.notesStartedAt)
            : 0;
        this.createVoiceNote(runtime.controller, {
          title: deriveNoteTitle(text),
          transcript: text,
          language: this.runtimeLanguage(runtime),
          durationMs,
          tags: normalizeVoiceTags(extractInlineTags(text)),
          sourceUrl: this.currentSourceUrl(runtime.controller),
          audio: null,
          audioLimitReached: false,
        });
        runtime.noteSaved = true;
      } catch (err) {
        this.emitEvent(runtime.controller.windowId, {
          type: 'error',
          sessionId: runtime.session.id,
          code: 'VOICE_NOTE_AUTOSAVE_FAILED',
          message: `The voice note could not be saved: ${safeError(err)}`,
          recoverable: true,
        });
      }
    }

    this.clearCaptureState(runtime);
    runtime.turnTracker.cancelActive();
    runtime.turnAbort?.abort();
    runtime.turnAbort = null;
    this.cancelAssistantCapture(runtime, true);
    this.stopSpeechInternal(runtime, 'ended', {
      emit: !opts.skipSpeechStopEvent && hadSpeech,
    });
    runtime.notesTranscript = '';
    runtime.notesAudioChunks = [];
    runtime.notesAudioSamples = 0;
    try {
      runtime.sm.forceEnd();
      const terminal: VoiceSessionState = runtime.sm.state;
      if (terminal === 'ending') {
        runtime.sm.transition('ended');
      }
    } catch {
      // forceEnd/ended is best-effort; session ending continues deterministically.
    }
    runtime.session.state = 'ended';
    runtime.session.endedAt = this.now();
    runtime.session.error = runtime.error;
    try {
      this.db.updateVoiceSession(runtime.session.id, runtime.session.profileId, {
        state: 'ended',
        endedAt: runtime.session.endedAt,
        error: runtime.error,
      });
    } catch (err) {
      this.emitEvent(runtime.controller.windowId, {
        type: 'error',
        sessionId: runtime.session.id,
        code: 'VOICE_SESSION_PERSIST_FAILED',
        message: `Voice session state could not be saved locally: ${safeError(err)}`,
        recoverable: true,
      });
    }
    this.emitEvent(runtime.controller.windowId, {
      type: 'state',
      sessionId: runtime.session.id,
      state: 'ended',
      mode: runtime.session.mode,
    });
    this.scheduleSnapshot(runtime.controller.windowId);
  }

  private createVoiceNote(
    controller: VoiceWindowController,
    input: {
      title: string;
      transcript: string;
      language: VoiceResolvedLanguage;
      durationMs: number;
      tags: string[];
      sourceUrl: string | null;
      audio: Int16Array[] | null;
      audioLimitReached: boolean;
    }
  ): VoiceNoteRecord {
    const profileId = controller.getActiveProfileId();
    const noteId = newId('note');
    const now = this.now();
    const record: VoiceNoteRecord = {
      id: noteId,
      profileId,
      title: input.title.trim().slice(0, 160) || deriveNoteTitle(input.transcript),
      transcript: input.transcript.trim(),
      language: input.language,
      durationMs: Math.max(0, Math.round(input.durationMs)),
      tags: normalizeVoiceTags(input.tags),
      audioSaved: false,
      audioAvailable: false,
      sourceUrl: isHttpUrl(input.sourceUrl),
      createdAt: now,
      updatedAt: now,
    };
    let audioFilePath: string | null = null;
    if (input.audio && input.audio.length > 0) {
      const chunks = input.audio.filter((c) => c.length > 0);
      const samples = concatInt16(chunks);
      if (samples.length > 0) {
        const safeProfile = SAFE_PROFILE_RE.test(profileId)
          ? profileId
          : crypto.createHash('sha256').update(profileId).digest('hex').slice(0, 32);
        const profileDir = path.resolve(this.notesRoot, safeProfile);
        if (
          profileDir !== this.notesRoot &&
          !profileDir.startsWith(`${this.notesRoot}${path.sep}`)
        ) {
          throw new Error('Invalid voice note storage path.');
        }
        fs.mkdirSync(profileDir, { recursive: true, mode: 0o700 });
        const finalPath = path.join(profileDir, `${safeFileSegment(noteId, 80)}.wav`);
        const tempPath = `${finalPath}.part-${crypto.randomBytes(4).toString('hex')}`;
        const wav = encodeWavFromInt16(samples, VOICE_SAMPLE_RATE);
        try {
          fs.writeFileSync(tempPath, Buffer.from(wav), { mode: 0o600, flag: 'wx' });
          fs.renameSync(tempPath, finalPath);
          try {
            fs.chmodSync(finalPath, 0o600);
          } catch {
            // Best-effort permission tightening; file was created with 0600.
          }
          audioFilePath = finalPath;
        } catch (err) {
          try {
            if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
          } catch {
            // Temp cleanup failure does not change the save error below.
          }
          throw err;
        }
      }
    }
    try {
      this.db.createVoiceNote(record, audioFilePath);
      record.audioSaved = Boolean(audioFilePath);
      record.audioAvailable = Boolean(audioFilePath);
    } catch (err) {
      if (audioFilePath) {
        try {
          fs.unlinkSync(audioFilePath);
        } catch {
          // Database insert failure is reported; orphan cleanup is best-effort.
        }
      }
      throw err;
    }
    if (input.audioLimitReached) {
      this.emitEvent(controller.windowId, {
        type: 'error',
        sessionId: null,
        code: 'VOICE_NOTE_AUDIO_TRUNCATED',
        message:
          'Note audio reached the 10-minute safety cap; the saved audio is truncated while the full transcript is kept.',
        recoverable: true,
      });
    }
    return record;
  }

  private async removeNoteAudio(filePath: string): Promise<void> {
    const resolved = path.resolve(filePath);
    if (resolved !== this.notesRoot && !resolved.startsWith(`${this.notesRoot}${path.sep}`)) {
      throw new Error('Refusing to remove audio outside the voice notes directory.');
    }
    try {
      await fsp.unlink(resolved);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return;
      throw err;
    }
  }

  private currentSourceUrl(controller: VoiceWindowController): string | null {
    if (controller.isPrivateWindow) return null;
    const state = controller.getState();
    if (!state.activeTabId) return null;
    try {
      const tab = controller.listTabs().find((t) => t.id === state.activeTabId);
      if (!tab || tab.isPrivate) return null;
      return isHttpUrl(tab.url);
    } catch {
      return null;
    }
  }
}
