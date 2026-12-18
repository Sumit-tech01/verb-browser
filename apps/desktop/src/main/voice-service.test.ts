import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { VerbDatabase } from '@verb/database';
import { VOICE_MODEL_MANIFEST } from '@verb/speech-recognition';
import type {
  SpeechRecognizer,
  RecognitionCapability,
  TranscriptionInput,
  TranscriptionResult,
} from '@verb/speech-recognition';
import type { SpeechSynthesizer, SpeechSynthesisProviderStatus, OsVoice, SynthesisInput, SynthesisChunkResult } from '@verb/speech-synthesis';
import type {
  ActivePanelId,
  AgentApprovalRequest,
  AgentSnapshot,
  AgentTaskRecord,
  AssistantStreamEvent,
  ConversationMessageRecord,
  DeterministicCommandType,
  InstalledVoiceModelRecord,
  SecurityGuardState,
  TabSnapshot,
  VoiceEvent,
  VoiceModelDownloadState,
  VoiceResolvedLanguage,
  VoiceSettings,
} from '@verb/shared-types';
import {
  VoiceService,
  type VoiceAssistantServiceLike,
  type VoiceAutopilotServiceLike,
  type VoiceControllerState,
  type VoiceWindowController,
} from './voice-service.js';
import type { VoiceModelManager } from './voice-model-manager.js';

class FakeRecognizer implements SpeechRecognizer {
  readonly provider = 'whisper.cpp' as const;
  reply = 'hello world';
  language: VoiceResolvedLanguage = 'en';
  calls: Array<{ profileId?: string; modelId: string; samples: number; language: string }> = [];
  capability: RecognitionCapability = {
    available: true,
    binaryPath: '/usr/local/bin/whisper-cli',
    binaryAvailable: true,
    modelInstalled: true,
    modelVerified: true,
    detail: 'Fake local whisper ready',
  };

  async getCapability(modelId: string, profileId?: string): Promise<RecognitionCapability> {
    void modelId;
    void profileId;
    return { ...this.capability };
  }

  async transcribe(input: TranscriptionInput): Promise<TranscriptionResult> {
    const pcm = input.pcm ?? new Int16Array(0);
    this.calls.push({
      profileId: input.profileId,
      modelId: input.modelId,
      samples: pcm.length,
      language: input.language,
    });
    return {
      text: this.reply,
      language: this.language,
      inferenceMs: 2,
    } as TranscriptionResult;
  }
}

class FakeSynthesizer implements SpeechSynthesizer {
  calls: Array<{ text: string; language: VoiceResolvedLanguage; voice?: string | null }> = [];
  textOnlyLanguages = new Set<VoiceResolvedLanguage>(['mr']);
  status: SpeechSynthesisProviderStatus = {
    available: true,
    provider: 'macos_say',
    detail: 'Fake local say ready',
    platform: process.platform,
  };
  voices: OsVoice[] = [
    { name: 'Samantha', locale: 'en_US', language: 'en', sample: 'Hello' },
    { name: 'Lekha', locale: 'hi_IN', language: 'hi', sample: 'नमस्ते' },
  ];

  async getStatus(): Promise<SpeechSynthesisProviderStatus> {
    return { ...this.status };
  }

  async listVoices(): Promise<OsVoice[]> {
    return this.voices.map((v) => ({ ...v }));
  }

  async resolveVoice(
    language: VoiceResolvedLanguage,
    preferredVoice?: string | null
  ): Promise<{ voice: string | null; fallbackReason: string | null }> {
    if (this.textOnlyLanguages.has(language)) {
      return {
        voice: null,
        fallbackReason: `No local ${language} voice installed; showing text only.`,
      };
    }
    return {
      voice: preferredVoice ?? (language === 'hi' ? 'Lekha' : 'Samantha'),
      fallbackReason: null,
    };
  }

  async synthesize(input: SynthesisInput): Promise<SynthesisChunkResult> {
    this.calls.push({
      text: input.text,
      language: input.language,
      voice: input.preferredVoice,
    });
    if (input.signal?.aborted) throw new Error('aborted');
    if (this.textOnlyLanguages.has(input.language)) {
      return {
        text: input.text,
        language: input.language,
        voice: null,
        audio: null,
        mimeType: null,
        sampleRate: 16000,
        provider: 'macos_say',
        synthesisMs: 1,
        textOnlyFallbackReason: `No local ${input.language} voice; text only.`,
      };
    }
    return {
      text: input.text,
      language: input.language,
      voice: input.language === 'hi' ? 'Lekha' : 'Samantha',
      audio: new Uint8Array(Buffer.from('RIFFfakewavdata')),
      mimeType: 'audio/wav',
      sampleRate: 16000,
      provider: 'macos_say',
      synthesisMs: 1,
      textOnlyFallbackReason: null,
    };
  }
}

class FakeModelManager {
  downloads: VoiceModelDownloadState[] = [];
  deleted: Array<{ profileId: string; modelId: string }> = [];
  catalog = VOICE_MODEL_MANIFEST.map((m) => ({ ...m }));

  getCatalog() {
    return this.catalog.map((m) => ({ ...m }));
  }

  getManifest(modelId: string) {
    return this.catalog.find((m) => m.id === modelId) ?? null;
  }

  getDownloadStates(_profileId: string) {
    return this.downloads.map((d) => ({ ...d }));
  }

  startDownload(_profileId: string, modelId: string): VoiceModelDownloadState {
    const state: VoiceModelDownloadState = {
      modelId,
      status: 'queued',
      bytesDownloaded: 0,
      totalBytes: this.getManifest(modelId)?.sizeBytes ?? 0,
      speedBps: 0,
      etaSeconds: null,
      error: null,
      updatedAt: Date.now(),
    };
    this.downloads = [...this.downloads.filter((d) => d.modelId !== modelId), state];
    return state;
  }

  cancelDownload(_profileId: string, modelId: string): VoiceModelDownloadState {
    const state = this.downloads.find((d) => d.modelId === modelId);
    if (state) state.status = 'cancelled';
    return state ?? this.startDownload(_profileId, modelId);
  }

  async deleteModel(profileId: string, modelId: string): Promise<boolean> {
    this.deleted.push({ profileId, modelId });
    return true;
  }
}

class FakeAssistant implements VoiceAssistantServiceLike {
  calls: Array<{ profileId: string; isPrivateWindow: boolean; prompt: string }> = [];
  attachCalls: Array<{ tabIds: string[]; sourceType?: string }> = [];
  stopCalls: Array<{ profileId: string; isPrivateWindow: boolean; requestId?: string }> = [];
  reply = 'The local assistant answer is ready.';
  status: 'completed' | 'error' | 'interrupted' = 'completed';

  async sendMessage(
    profileId: string,
    isPrivateWindow: boolean,
    input: { prompt: string; onRequestStarted?: (info: { requestId: string; conversationId: string; messageId: string }) => void }
  ): Promise<ConversationMessageRecord> {
    this.calls.push({ profileId, isPrivateWindow, prompt: input.prompt });
    input.onRequestStarted?.({
      requestId: 'assistant-req-1',
      conversationId: 'conv-1',
      messageId: 'msg-1',
    });
    return {
      id: 'msg-1',
      role: 'assistant',
      content: this.reply,
      status: this.status,
    } as unknown as ConversationMessageRecord;
  }

  stopRequest(profileId: string, isPrivateWindow: boolean, requestId?: string): void {
    this.stopCalls.push({ profileId, isPrivateWindow, requestId });
  }

  stopProfileStreams(_profileId: string): void {
    // Fake has no background stream registry to clear.
  }

  attachTabs(
    _profileId: string,
    _isPrivateWindow: boolean,
    input: { tabIds: string[]; sourceType?: 'webpage' }
  ): Promise<unknown> {
    this.attachCalls.push({ tabIds: [...input.tabIds], sourceType: input.sourceType });
    return Promise.resolve();
  }
}

function makeAgentTask(overrides: Partial<AgentTaskRecord> = {}): AgentTaskRecord {
  const now = Date.now();
  return {
    taskId: 'task-1',
    profileId: 'p',
    workspaceId: 'workspace-1',
    workflowKind: 'general_task',
    objective: 'Compare laptops',
    state: 'running',
    stepCount: 0,
    maxSteps: 10,
    retryCount: 0,
    currentTabId: null,
    currentUrl: null,
    currentActionLabel: null,
    statusMessage: '',
    resultSummary: null,
    extractedItems: [],
    error: null,
    createdAt: now,
    startedAt: now,
    endedAt: null,
    updatedAt: now,
    ...overrides,
  };
}

function makeAgentSnapshot(profileId: string, activeTask: AgentTaskRecord | null): AgentSnapshot {
  return {
    profileId,
    workspaceId: 'workspace-1',
    isPrivateWindow: false,
    settings: {
      profileId,
      autopilotEnabled: true,
      defaultMaxSteps: 10,
      defaultMaxDurationMs: 120000,
      defaultMaxRetries: 1,
      requirePlanReviewForComplex: true,
      retentionDays: 7,
      updatedAt: Date.now(),
    },
    activeTask,
    activeEnvelope: null,
    activePlan: null,
    activeObservation: null,
    pendingApproval: null,
    actions: [],
    events: [],
    latestReceipt: null,
    taskHistory: [],
  } as unknown as AgentSnapshot;
}

class FakeAutopilot implements VoiceAutopilotServiceLike {
  snapshot: AgentSnapshot;
  startCalls: Array<{ profileId: string; workspaceId: string; isPrivateWindow: boolean; input: Record<string, unknown> }> = [];
  pauseCalls: Array<{ profileId: string; workspaceId: string; taskId: string }> = [];
  resumeCalls: Array<{ profileId: string; workspaceId: string; taskId: string }> = [];
  cancelCalls: Array<{ profileId: string; workspaceId: string; taskId: string }> = [];
  updateCalls: Array<{ profileId: string; workspaceId: string; taskId: string; objective: string }> = [];

  constructor(profileId: string, activeTask: AgentTaskRecord | null = null) {
    this.snapshot = makeAgentSnapshot(profileId, activeTask);
  }

  getSnapshot(): AgentSnapshot {
    return this.snapshot;
  }

  async startTask(
    profileId: string,
    workspaceId: string,
    isPrivateWindow: boolean,
    input: {
      objective: string;
      workflowKind?: AgentTaskRecord['workflowKind'];
      requirePlanReview?: boolean;
    }
  ): Promise<AgentSnapshot> {
    this.startCalls.push({
      profileId,
      workspaceId,
      isPrivateWindow,
      input: { ...input },
    });
    const task = makeAgentTask({
      profileId,
      workspaceId,
      objective: input.objective,
      workflowKind: input.workflowKind ?? 'general_task',
      state: 'awaiting_plan_review',
    });
    this.snapshot = makeAgentSnapshot(profileId, task);
    return this.snapshot;
  }

  async pauseTask(profileId: string, workspaceId: string, taskId: string): Promise<AgentSnapshot> {
    this.pauseCalls.push({ profileId, workspaceId, taskId });
    if (this.snapshot.activeTask) {
      this.snapshot = {
        ...this.snapshot,
        activeTask: { ...this.snapshot.activeTask, state: 'paused' },
      };
    }
    return this.snapshot;
  }

  resumeState: AgentTaskRecord['state'] = 'running';

  async resumeTask(profileId: string, workspaceId: string, taskId: string): Promise<AgentSnapshot> {
    this.resumeCalls.push({ profileId, workspaceId, taskId });
    if (this.snapshot.activeTask) {
      this.snapshot = {
        ...this.snapshot,
        activeTask: { ...this.snapshot.activeTask, state: this.resumeState },
      };
    }
    return this.snapshot;
  }

  async cancelTask(profileId: string, workspaceId: string, taskId: string): Promise<AgentSnapshot> {
    this.cancelCalls.push({ profileId, workspaceId, taskId });
    if (this.snapshot.activeTask) {
      this.snapshot = {
        ...this.snapshot,
        activeTask: { ...this.snapshot.activeTask, state: 'cancelled' },
      };
    }
    return this.snapshot;
  }

  async updateObjective(
    profileId: string,
    workspaceId: string,
    input: { taskId: string; objective: string }
  ): Promise<AgentSnapshot> {
    this.updateCalls.push({
      profileId,
      workspaceId,
      taskId: input.taskId,
      objective: input.objective,
    });
    if (this.snapshot.activeTask) {
      this.snapshot = {
        ...this.snapshot,
        activeTask: { ...this.snapshot.activeTask, objective: input.objective },
      };
    }
    return this.snapshot;
  }
}

interface ControllerHarness {
  controller: VoiceWindowController;
  state: VoiceControllerState;
  commands: Array<{ command: DeterministicCommandType; targetName?: string }>;
  intents: Array<{ rawInput: string; mode?: string }>;
  sidebarOpens: number;
  selection: string;
}

function makeController(
  opts: {
    profileId: string;
    profile: unknown;
    windowId?: number;
    isPrivateWindow?: boolean;
    readerArticle?: unknown;
    selection?: string;
  }
): ControllerHarness {
  const state = {
    windowId: opts.windowId ?? 1,
    isPrivateWindow: Boolean(opts.isPrivateWindow),
    activeProfile: opts.profile,
    activeWorkspace: { id: 'workspace-1', name: 'Default', profileId: opts.profileId },
    activeTabId: 'tab-1',
    readerArticle: opts.readerArticle ?? null,
    settings: { searchEngine: 'duckduckgo' },
  } as unknown as VoiceControllerState;
  const commands: Array<{ command: DeterministicCommandType; targetName?: string }> = [];
  const intents: Array<{ rawInput: string; mode?: string }> = [];
  const harness: ControllerHarness = {
    state,
    commands,
    intents,
    sidebarOpens: 0,
    selection: opts.selection ?? '',
    controller: {
      windowId: state.windowId,
      isPrivateWindow: state.isPrivateWindow,
      getActiveProfileId: () => opts.profileId,
      getState: () => state,
      listTabs: () => [] as TabSnapshot[],
      executeDeterministicCommand: async (command: DeterministicCommandType, targetName?: string) => {
        commands.push({ command, targetName });
        return { kind: 'success', message: `Ran ${command}.` };
      },
      submitIntent: async (rawInput: string, _tabId?: string, mode?: string) => {
        intents.push({ rawInput, mode });
        return { kind: 'ok', message: `Intent ${rawInput}` , openPanel: 'history' as ActivePanelId };
      },
      extractTabContextSnapshot: async () => null,
      extractTabSelectionText: async () => harness.selection,
      openAutopilotSidebar: () => {
        harness.sidebarOpens += 1;
      },
    },
  };
  return harness;
}

function sineChunk(): string {
  const samples = 1600;
  const buf = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i += 1) {
    const value = Math.round(Math.sin((2 * Math.PI * 440 * i) / 16000) * 9000);
    buf.writeInt16LE(value, i * 2);
  }
  return buf.toString('base64');
}

function silenceChunk(): string {
  return Buffer.alloc(1600 * 2).toString('base64');
}

const LOUD_CHUNK = sineChunk();
const SILENT_CHUNK = silenceChunk();

async function waitFor(cond: () => boolean | Promise<boolean>, label = 'condition', timeoutMs = 2500): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await cond()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function feedUtterance(
  service: VoiceService,
  harness: ControllerHarness,
  sessionId: string,
  opts: { loud?: number; silent?: number; startSeq?: number } = {}
): Promise<number> {
  let seq = opts.startSeq ?? 0;
  const loud = opts.loud ?? 8;
  const silent = opts.silent ?? 16;
  for (let i = 0; i < loud; i += 1) {
    seq += 1;
    await service.handleAudioChunk(harness.controller, {
      sessionId,
      sequence: seq,
      sampleRate: 16000,
      pcmBase64: LOUD_CHUNK,
    });
  }
  for (let i = 0; i < silent; i += 1) {
    seq += 1;
    await service.handleAudioChunk(harness.controller, {
      sessionId,
      sequence: seq,
      sampleRate: 16000,
      pcmBase64: SILENT_CHUNK,
    });
  }
  return seq;
}

describe('@verb/desktop VoiceService', () => {
  let db: VerbDatabase;
  let notesRoot: string;
  let profileId: string;
  let profile: unknown;
  let nowValue: number;
  let guard: SecurityGuardState;
  let events: VoiceEvent[];
  let recognizer: FakeRecognizer;
  let synthesizer: FakeSynthesizer;
  let modelManager: FakeModelManager;
  let assistant: FakeAssistant;
  let autopilot: FakeAutopilot;
  let service: VoiceService;

  beforeEach(() => {
    db = new VerbDatabase(':memory:');
    db.init();
    profileId = db.listProfiles()[0]!.id;
    profile = db.listProfiles()[0];
    notesRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'verb-voice-test-'));
    nowValue = 1_800_000_000_000;
    guard = {
      safeMode: false,
      lockdownActive: false,
      lockdownReason: null,
      lockdownAt: null,
      sentinelStatus: 'nominal',
      consecutiveDenials: 0,
      revokedCapabilities: [],
    };
    events = [];
    recognizer = new FakeRecognizer();
    synthesizer = new FakeSynthesizer();
    modelManager = new FakeModelManager();
    assistant = new FakeAssistant();
    autopilot = new FakeAutopilot(profileId);
    service = new VoiceService({
      db,
      modelManager: modelManager as unknown as VoiceModelManager,
      recognizer,
      synthesizer,
      assistantService: assistant,
      autopilotService: autopilot,
      getGuardState: () => guard,
      onEvent: (_windowId, event) => events.push(event),
      notesRoot,
      now: () => nowValue,
    });
  });

  afterEach(() => {
    service.dispose();
    db.close();
    fs.rmSync(notesRoot, { recursive: true, force: true });
  });

  it('disables voice, notes, models and history in Private Windows and rejects start', async () => {
    const regular = makeController({ profileId, profile });
    const created = await service.createNote(regular.controller, {
      title: 'Private note',
      transcript: 'Persist only in regular profile scope',
      language: 'en',
      durationMs: 1000,
      tags: ['work'],
    });
    expect(created.note).not.toBeNull();
    const modelRecord: InstalledVoiceModelRecord = {
      id: 'installed-1',
      profileId,
      modelId: 'whisper-base-q5_1',
      filePath: path.join(notesRoot, 'fake-model.bin'),
      sizeBytes: 100,
      sha256: 'a'.repeat(64),
      installedAt: nowValue,
      verifiedAt: nowValue,
    };
    db.upsertInstalledVoiceModel(modelRecord);
    modelManager.downloads = [
      {
        modelId: 'whisper-base-q5_1',
        status: 'downloading',
        bytesDownloaded: 10,
        totalBytes: 100,
        speedBps: 1,
        etaSeconds: 90,
        error: null,
        updatedAt: nowValue,
      },
    ];

    const privateHarness = makeController({
      profileId,
      profile,
      windowId: 2,
      isPrivateWindow: true,
    });
    const snap = await service.getSnapshot(privateHarness.controller);
    expect(snap.isPrivateWindow).toBe(true);
    expect(snap.voiceAllowedInWindow).toBe(false);
    expect(snap.settings.enabled).toBe(false);
    expect(snap.notes).toEqual([]);
    expect(snap.turns).toEqual([]);
    expect(snap.installedModels).toEqual([]);
    expect(snap.downloads).toEqual([]);
    expect(snap.sessionId).toBeNull();
    expect(snap.diagnostics.selectedModelInstalled).toBe(false);
    expect(snap.diagnostics.selectedModelVerified).toBe(false);
    expect(snap.diagnostics.sttBinaryAvailable).toBe(false);
    expect(snap.diagnostics.selectedModelId).toBe('whisper-base-q5_1');

    events = [];
    const started = await service.startSession(privateHarness.controller, { mode: 'conversation' });
    expect(started.sessionId).toBeNull();
    expect(events.some((e) => e.type === 'error' && e.code === 'VOICE_PRIVATE_WINDOW')).toBe(true);

    const settings = await service.updateSettings(privateHarness.controller, { enabled: true });
    expect(settings.settings.enabled).toBe(false);
    const noteRes = await service.createNote(privateHarness.controller, {
      transcript: 'Should not be stored',
      language: 'en',
      durationMs: 0,
    });
    expect(noteRes.note).toBeNull();
    expect(await service.listNotes(privateHarness.controller, { limit: 10 })).toEqual([]);
    const regularSnap = await service.getSnapshot(regular.controller);
    expect(regularSnap.notes.map((n) => n.title)).toEqual(['Private note']);
    expect(regularSnap.installedModels.map((m) => m.id)).toEqual([
      `${profileId}:whisper-base-q5_1`,
    ]);
  });

  it('enforces Safe Mode and Emergency Lockdown on start and stops active speech and queued work', async () => {
    const harness = makeController({ profileId, profile });
    guard.safeMode = true;
    const blockedStart = await service.startSession(harness.controller, { mode: 'conversation' });
    expect(blockedStart.sessionId).toBeNull();
    expect(events.some((e) => e.type === 'error' && e.code === 'VOICE_SAFE_MODE')).toBe(true);

    guard.safeMode = false;
    events = [];
    const started = await service.startSession(harness.controller, { mode: 'conversation' });
    const sessionId = started.sessionId!;
    await service.reportPermission(harness.controller, { sessionId, granted: true });
    await service.handleTextInput(harness.controller, {
      sessionId,
      text: 'open bookmarks',
      submit: true,
    });
    await waitFor(() => events.some((e) => e.type === 'speech-chunk'), 'speech chunk');
    const speaking = await service.getSnapshot(harness.controller);
    expect(speaking.isSpeaking).toBe(true);

    events = [];
    guard.safeMode = true;
    guard.sentinelStatus = 'elevated';
    service.handleGuardStateChanged({ ...guard });
    await waitFor(() => events.some((e) => e.type === 'state' && e.state === 'ended'), 'ended event');
    expect(events.some((e) => e.type === 'speech-stop' && e.reason === 'guard')).toBe(true);
    expect(events.some((e) => e.type === 'error' && e.code === 'VOICE_GUARD_SAFE_MODE')).toBe(true);

    const afterGuard = await service.getSnapshot(harness.controller);
    expect(afterGuard.state).toBe('idle');
    expect(afterGuard.isSpeaking).toBe(false);
    expect(afterGuard.voiceAllowedInWindow).toBe(false);

    const audio = await service.handleAudioChunk(harness.controller, {
      sessionId,
      sequence: 1,
      sampleRate: 16000,
      pcmBase64: LOUD_CHUNK,
    });
    expect(audio.accepted).toBe(false);

    events = [];
    const rejected = await service.handleTextInput(harness.controller, {
      text: 'open history',
      submit: true,
    });
    expect(events.some((e) => e.type === 'error' && e.code === 'VOICE_SAFE_MODE')).toBe(true);
    expect(rejected.state).toBe('idle');
    expect(harness.commands).toHaveLength(1);

    guard.safeMode = false;
    guard.lockdownActive = true;
    guard.lockdownReason = 'test lockdown';
    guard.lockdownAt = nowValue;
    guard.sentinelStatus = 'locked_down';
    events = [];
    const lockdownBlocked = await service.startSession(harness.controller, { mode: 'dictation' });
    expect(lockdownBlocked.sessionId).toBeNull();
    expect(events.some((e) => e.type === 'error' && e.code === 'VOICE_LOCKDOWN')).toBe(true);
  });

  it('blocks spoken approvals and consequential actions without routing or calling Autopilot', async () => {
    const harness = makeController({ profileId, profile });
    const approved = await service.handleTextInput(harness.controller, {
      text: 'yes approve the pending action',
      submit: true,
    });
    expect(approved.lastAssistantText).toMatch(/cannot perform or approve that action by voice/i);
    expect(approved.turns.some((t) => t.routeKind === 'blocked_consequential')).toBe(true);
    expect(harness.commands).toEqual([]);
    expect(harness.intents).toEqual([]);
    expect(autopilot.startCalls).toEqual([]);
    expect(autopilot.pauseCalls).toEqual([]);
    expect(assistant.calls).toEqual([]);

    const email = await service.handleTextInput(harness.controller, {
      text: 'send an email to my boss about the report',
      submit: true,
    });
    expect(email.lastAssistantText).toMatch(/cannot perform or approve/i);
    expect(email.turns.some((t) => t.routeKind === 'blocked_consequential')).toBe(true);
    expect(assistant.calls).toEqual([]);
    expect(autopilot.startCalls).toEqual([]);
  });

  it('routes deterministic text commands and multilingual commands and completes speech playback', async () => {
    const harness = makeController({ profileId, profile });
    const started = await service.startSession(harness.controller, { mode: 'conversation' });
    const sessionId = started.sessionId!;
    await service.reportPermission(harness.controller, { sessionId, granted: true });
    events = [];

    await service.handleTextInput(harness.controller, {
      sessionId,
      text: 'open bookmarks',
      submit: true,
    });
    expect(harness.commands.map((c) => c.command)).toEqual(['open_bookmarks']);
    await waitFor(() => events.some((e) => e.type === 'speech-chunk' && e.isLast), 'last speech chunk');
    const chunk = events.find(
      (e): e is Extract<VoiceEvent, { type: 'speech-chunk' }> =>
        e.type === 'speech-chunk' && e.audioBase64 !== null
    );
    expect(chunk).toBeTruthy();
    expect(chunk!.text).toMatch(/bookmarks/i);
    expect(synthesizer.calls.length).toBeGreaterThan(0);

    const speaking = await service.getSnapshot(harness.controller);
    expect(speaking.isSpeaking).toBe(true);
    expect(speaking.activeRouteKind).toBe('browser_command');

    await service.handlePlaybackDone(harness.controller, {
      sessionId,
      requestId: chunk!.requestId,
    });
    await waitFor(async () => (await service.getSnapshot(harness.controller)).state === 'listening', 'listening after playback');

    events = [];
    await service.handleTextInput(harness.controller, {
      sessionId,
      text: 'बुकमार्क खोलो',
      submit: true,
    });
    expect(harness.commands.map((c) => c.command)).toEqual(['open_bookmarks', 'open_bookmarks']);
    expect(
      events.some(
        (e) =>
          e.type === 'assistant-text' &&
          /Ran open_bookmarks|Open bookmarks|पहिले/i.test(e.text)
      )
    ).toBe(true);
  });

  it('supports barge-in interruption with a new utterance and respects barge-in disabled', async () => {
    const harness = makeController({ profileId, profile });
    const started = await service.startSession(harness.controller, { mode: 'conversation' });
    const sessionId = started.sessionId!;
    await service.reportPermission(harness.controller, { sessionId, granted: true });
    await service.updateSettings(harness.controller, { partialTranscripts: false });
    events = [];

    await service.handleTextInput(harness.controller, {
      sessionId,
      text: 'open bookmarks',
      submit: true,
    });
    await waitFor(() => events.some((e) => e.type === 'speech-chunk'), 'first speech');
    expect((await service.getSnapshot(harness.controller)).state).toBe('speaking');

    recognizer.reply = 'show history';
    events = [];
    await feedUtterance(service, harness, sessionId);
    await waitFor(() => events.some((e) => e.type === 'speech-stop' && e.reason === 'interrupted'), 'barge-in speech-stop');
    await waitFor(() => harness.commands.some((c) => c.command === 'show_history'), 'barge-in command');
    expect(recognizer.calls.at(-1)?.profileId).toBe(profileId);
    expect(recognizer.calls.at(-1)?.modelId).toBe('whisper-base-q5_1');
    await waitFor(() => events.some((e) => e.type === 'speech-chunk' && e.isLast), 'reply speech after barge-in');
    expect(harness.commands.map((c) => c.command)).toEqual(['open_bookmarks', 'show_history']);

    // Disable barge-in; playback waiting for drain must ignore speech chunks.
    await service.updateSettings(harness.controller, { bargeInEnabled: false });
    const snap = await service.getSnapshot(harness.controller);
    expect(snap.state).toBe('speaking');
    events = [];
    await service.handleAudioChunk(harness.controller, {
      sessionId,
      sequence: 100,
      sampleRate: 16000,
      pcmBase64: LOUD_CHUNK,
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(events.some((e) => e.type === 'speech-stop')).toBe(false);
    expect(recognizer.calls.at(-1)?.language).toBe('auto');
  });

  it('transcribes audio through the fake recognizer and keeps transcript history profile-scoped', async () => {
    const harness = makeController({ profileId, profile });
    const started = await service.startSession(harness.controller, { mode: 'dictation' });
    const sessionId = started.sessionId!;
    await service.reportPermission(harness.controller, { sessionId, granted: true });
    await service.updateSettings(harness.controller, { partialTranscripts: false });
    recognizer.reply = 'buy milk and call the plumber';
    events = [];
    await feedUtterance(service, harness, sessionId, { loud: 10, silent: 18 });
    await waitFor(() => events.some((e) => e.type === 'transcript' && e.isFinal), 'final transcript');
    expect(recognizer.calls).toHaveLength(1);
    expect(recognizer.calls[0]!.profileId).toBe(profileId);
    expect(recognizer.calls[0]!.samples).toBeGreaterThan(16000 * 0.2);
    const afterUtterance = await service.getSnapshot(harness.controller);
    expect(afterUtterance.finalTranscript).toBe('buy milk and call the plumber');
    expect(afterUtterance.turns.some((t) => t.routeKind === 'dictation' && t.text === 'buy milk and call the plumber')).toBe(true);

    const stopped = await service.stopDictation(harness.controller, { sessionId, save: false });
    expect(stopped.text).toBe('buy milk and call the plumber');
    expect(stopped.note).toBeNull();

    const second = await service.startSession(harness.controller, { mode: 'dictation' });
    await service.reportPermission(harness.controller, { sessionId: second.sessionId!, granted: true });
    recognizer.reply = 'ship the dictation note';
    events = [];
    await feedUtterance(service, harness, second.sessionId!, { loud: 10, silent: 18 });
    await waitFor(() => events.some((e) => e.type === 'transcript' && e.isFinal), 'second transcript');
    const saved = await service.stopDictation(harness.controller, { sessionId: second.sessionId!, save: true });
    expect(saved.note?.transcript).toBe('ship the dictation note');
    expect(saved.note?.audioAvailable).toBe(false);

    const otherProfile = db.createProfile({
      name: 'Second',
      color: '#A3E635',
      icon: 'user',
    });
    const otherHarness = makeController({
      profileId: otherProfile.id,
      profile: otherProfile,
      windowId: 3,
    });
    expect(await service.listNotes(otherHarness.controller, { limit: 20 })).toEqual([]);
    const otherSnap = await service.getSnapshot(otherHarness.controller);
    expect(otherSnap.notes).toEqual([]);
    expect(otherSnap.turns).toEqual([]);
    const ownNotes = await service.listNotes(harness.controller, { limit: 20 });
    expect(ownNotes).toHaveLength(1);
  });

  it('saves voice notes as text-only by default and stores raw audio only on explicit opt-in with 0600 permissions', async () => {
    const harness = makeController({ profileId, profile });
    await service.updateSettings(harness.controller, { partialTranscripts: false });

    // Text-only default.
    const first = await service.startSession(harness.controller, { mode: 'notes' });
    await service.reportPermission(harness.controller, { sessionId: first.sessionId!, granted: true });
    recognizer.reply = 'first text only note';
    events = [];
    await feedUtterance(service, harness, first.sessionId!, { loud: 10, silent: 18 });
    await waitFor(() => events.some((e) => e.type === 'transcript' && e.isFinal), 'text-only note transcript');
    const textOnly = await service.stopNotesRecording(harness.controller, {
      sessionId: first.sessionId!,
      saveAudio: false,
      tags: ['ideas'],
    });
    expect(textOnly.note?.transcript).toBe('first text only note');
    expect(textOnly.note?.audioAvailable).toBe(false);
    expect(textOnly.note?.audioSaved).toBe(false);
    expect(fs.readdirSync(notesRoot)).toEqual([]);

    // Explicit audio opt-in.
    const second = await service.startSession(harness.controller, { mode: 'notes' });
    await service.reportPermission(harness.controller, { sessionId: second.sessionId!, granted: true });
    recognizer.reply = 'second note with audio opt in';
    events = [];
    await feedUtterance(service, harness, second.sessionId!, { loud: 10, silent: 18 });
    await waitFor(() => events.some((e) => e.type === 'transcript' && e.isFinal), 'audio note transcript');
    const withAudio = await service.stopNotesRecording(harness.controller, {
      sessionId: second.sessionId!,
      saveAudio: true,
      title: 'Interview idea',
      tags: ['project'],
    });
    expect(withAudio.note?.audioAvailable).toBe(true);
    expect(withAudio.note?.audioSaved).toBe(true);
    const audioPath = db.getVoiceNoteAudioPath(profileId, withAudio.note!.id);
    expect(audioPath).toBeTruthy();
    if (!audioPath) throw new Error('Expected saved note audio path');
    expect(fs.existsSync(audioPath)).toBe(true);
    const stat = fs.statSync(audioPath);
    expect(stat.mode & 0o777).toBe(0o600);
    expect(stat.size).toBeGreaterThan(44);
    const wav = fs.readFileSync(audioPath);
    expect(wav.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(wav.readUInt32LE(24)).toBe(16000);

    // Edit + export + delete cleanup.
    const updated = await service.updateNote(harness.controller, {
      noteId: withAudio.note!.id,
      title: 'Updated note title',
      transcript: 'Updated transcript text',
      tags: ['updated'],
    });
    expect(updated.note?.title).toBe('Updated note title');
    expect(updated.note?.tags).toEqual(['updated']);
    const exportMd = await service.prepareNoteExport(harness.controller, {
      noteId: withAudio.note!.id,
      format: 'markdown',
    });
    expect(exportMd?.content).toContain('# Updated note title');
    expect(exportMd?.suggestedFileName).toMatch(/\.md$/);

    const deleted = await service.deleteNote(harness.controller, { noteId: withAudio.note!.id });
    expect(deleted.deleted).toBe(true);
    expect(fs.existsSync(audioPath)).toBe(false);
    const snapAfterDelete = await service.getSnapshot(harness.controller);
    expect(snapAfterDelete.notes.some((n) => n.id === withAudio.note!.id)).toBe(false);

    // Inline tag extraction + auto-save on session stop (active note recorded).
    const third = await service.startSession(harness.controller, { mode: 'notes' });
    await service.reportPermission(harness.controller, { sessionId: third.sessionId!, granted: true });
    recognizer.reply = 'prepare api design #work';
    events = [];
    await feedUtterance(service, harness, third.sessionId!, { loud: 10, silent: 18 });
    await waitFor(() => events.some((e) => e.type === 'transcript' && e.isFinal), 'third transcript');
    await service.stopSession(harness.controller, { sessionId: third.sessionId! });
    const notes = await service.listNotes(harness.controller, { limit: 20 });
    const autoSaved = notes.find((n) => n.transcript === 'prepare api design #work');
    expect(autoSaved).toBeTruthy();
    expect(autoSaved!.tags).toContain('work');
    expect(autoSaved!.audioAvailable).toBe(false);
  });

  it('sends assistant questions to the local assistant and supports text-only Marathi fallback without playback hang', async () => {
    const harness = makeController({ profileId, profile });
    const started = await service.startSession(harness.controller, { mode: 'conversation' });
    const sessionId = started.sessionId!;
    await service.reportPermission(harness.controller, { sessionId, granted: true });
    events = [];
    await service.handleTextInput(harness.controller, {
      sessionId,
      text: 'What is the capital of France?',
      submit: true,
    });
    await waitFor(() => events.some((e) => e.type === 'speech-chunk' && e.isLast), 'assistant speech');
    expect(assistant.calls).toHaveLength(1);
    expect(assistant.calls[0]!.prompt).toBe('What is the capital of France?');
    expect(assistant.calls[0]!.isPrivateWindow).toBe(false);
    const chunk = events.find(
      (e): e is Extract<VoiceEvent, { type: 'speech-chunk' }> => e.type === 'speech-chunk' && e.audioBase64 !== null
    );
    expect(chunk).toBeTruthy();
    expect(events.some((e) => e.type === 'assistant-text' && e.text === assistant.reply)).toBe(true);
    await service.handlePlaybackDone(harness.controller, { sessionId, requestId: chunk!.requestId });
    await waitFor(async () => (await service.getSnapshot(harness.controller)).state === 'listening', 'assistant drain');

    // Marathi has no synthesized audio in this fake host: text-only fallback completes when isLast arrives.
    events = [];
    assistant.reply = 'हा स्थानिक उत्तर आहे.';
    await service.handleTextInput(harness.controller, {
      sessionId,
      text: 'नमस्कार, मला मदत करा',
      language: 'mr',
      submit: true,
    });
    await waitFor(
      () => events.some((e) => e.type === 'speech-chunk' && e.isLast && e.audioBase64 === null),
      'marathi text-only last chunk'
    );
    await waitFor(async () => (await service.getSnapshot(harness.controller)).state === 'listening', 'marathi fallback listening');
    const fallbackChunk = events.find(
      (e): e is Extract<VoiceEvent, { type: 'speech-chunk' }> => e.type === 'speech-chunk'
    );
    expect(fallbackChunk?.textOnlyFallbackReason).toMatch(/text only/i);
    expect(synthesizer.calls.some((c) => c.language === 'mr')).toBe(true);
    expect((await service.getSnapshot(harness.controller)).lastAssistantText).toBe('हा स्थानिक उत्तर आहे.');
  });

  it('coordinates Autopilot through explicit service methods only and never supplies origins or approvals', async () => {
    const harness = makeController({ profileId, profile });
    const started = await service.startSession(harness.controller, { mode: 'conversation' });
    const sessionId = started.sessionId!;
    await service.updateSettings(harness.controller, {
      autoSpeakResponses: false,
      partialTranscripts: false,
    });

    await service.handleTextInput(harness.controller, {
      sessionId,
      text: 'start autopilot to compare laptop prices',
      submit: true,
    });
    expect(autopilot.startCalls).toHaveLength(1);
    const startCall = autopilot.startCalls[0]!;
    expect(startCall.profileId).toBe(profileId);
    expect(startCall.workspaceId).toBe('workspace-1');
    expect(startCall.isPrivateWindow).toBe(false);
    expect(startCall.input).toEqual({
      objective: 'compare laptop prices',
      workflowKind: 'product_comparison',
      requirePlanReview: true,
    });
    expect(Object.keys(startCall.input).sort()).toEqual(['objective', 'requirePlanReview', 'workflowKind']);
    expect(harness.sidebarOpens).toBe(1);
    const snapAfterStart = await service.getSnapshot(harness.controller);
    expect(snapAfterStart.activeAutopilotTaskId).toBe('task-1');

    await service.handleTextInput(harness.controller, {
      sessionId,
      text: 'pause the task',
      submit: true,
    });
    expect(autopilot.pauseCalls).toEqual([
      { profileId, workspaceId: 'workspace-1', taskId: 'task-1' },
    ]);

    // A resume that returns to the unreviewed gate must not claim execution started.
    autopilot.resumeState = 'awaiting_plan_review';
    const unreviewedEventsStart = events.length;
    await service.handleTextInput(harness.controller, {
      sessionId,
      text: 'resume the task',
      submit: true,
    });
    expect(
      events
        .slice(unreviewedEventsStart)
        .some(
          (e) =>
            e.type === 'assistant-text' &&
            /still needs visual review|voice cannot approve/i.test(e.text)
        )
    ).toBe(true);
    expect(autopilot.resumeState).toBe('awaiting_plan_review');

    autopilot.resumeState = 'running';
    await service.handleTextInput(harness.controller, {
      sessionId,
      text: 'resume the task',
      submit: true,
    });
    expect(autopilot.resumeCalls).toEqual([
      { profileId, workspaceId: 'workspace-1', taskId: 'task-1' },
      { profileId, workspaceId: 'workspace-1', taskId: 'task-1' },
    ]);

    await service.handleTextInput(harness.controller, {
      sessionId,
      text: 'change the task to focus only on official documentation',
      submit: true,
    });
    expect(autopilot.updateCalls).toHaveLength(1);
    expect(autopilot.updateCalls[0]!.taskId).toBe('task-1');
    expect(autopilot.updateCalls[0]!.objective).toContain('Spoken revision: focus only on official documentation');

    await service.handleTextInput(harness.controller, {
      sessionId,
      text: 'what is the autopilot progress',
      submit: true,
    });
    expect(events.some((e) => e.type === 'autopilot-status')).toBe(true);

    await service.handleTextInput(harness.controller, {
      sessionId,
      text: 'cancel autopilot',
      submit: true,
    });
    expect(autopilot.cancelCalls).toEqual([
      { profileId, workspaceId: 'workspace-1', taskId: 'task-1' },
    ]);

    // No approval method exists on the fake Autopilot surface; nothing was approved.
    const approval = (autopilot as unknown as { approve?: unknown }).approve;
    expect(approval).toBeUndefined();
    const finalSnap = await service.getSnapshot(harness.controller);
    expect(finalSnap.activeAutopilotTaskId).toBeNull();
  });

  it('reads selection/article aloud, ends read-aloud after playback, and rejects read-aloud while notes busy', async () => {
    const harness = makeController({
      profileId,
      profile,
      selection: '',
      readerArticle: { contentHtml: '<p>Hello from the Reader article.</p>', excerpt: 'Hello from the Reader article.' },
    });
    events = [];
    const started = await service.readAloud(harness.controller, { source: 'selection' });
    expect(started.mode).toBe('read_aloud');
    expect(started.lastAssistantText).toBe('Hello from the Reader article.');
    await waitFor(() => events.some((e) => e.type === 'speech-chunk' && e.isLast), 'read aloud speech');
    const chunk = events.find(
      (e): e is Extract<VoiceEvent, { type: 'speech-chunk' }> => e.type === 'speech-chunk' && e.audioBase64 !== null
    );
    expect(chunk?.text).toContain('Hello from the Reader article');
    await service.handlePlaybackDone(harness.controller, {
      sessionId: started.sessionId ?? undefined,
      requestId: chunk!.requestId,
    });
    await waitFor(async () => (await service.getSnapshot(harness.controller)).sessionId === null, 'read aloud ended');

    const notes = await service.startSession(harness.controller, { mode: 'notes' });
    await service.reportPermission(harness.controller, { sessionId: notes.sessionId!, granted: true });
    events = [];
    const busy = await service.readAloud(harness.controller, { source: 'text', text: 'Should not read' });
    expect(events.some((e) => e.type === 'error' && e.code === 'VOICE_MODE_BUSY')).toBe(true);
    expect(busy.mode).toBe('notes');
    await service.stopSession(harness.controller, { sessionId: notes.sessionId! });
  });

  it('purges expired voice transcripts according to retention days and skips purge when disabled', async () => {
    const harness = makeController({ profileId, profile });
    await service.updateSettings(harness.controller, {
      autoSpeakResponses: false,
      transcriptRetentionDays: 30,
    });
    await service.handleTextInput(harness.controller, { text: 'open bookmarks', submit: true });
    expect(db.listVoiceTurns(profileId, { limit: 20 }).length).toBeGreaterThan(0);
    expect(db.listVoiceSessions(profileId, 20).length).toBeGreaterThan(0);
    const beforeRetention = await service.getSnapshot(harness.controller);
    await service.stopSession(harness.controller, { sessionId: beforeRetention.sessionId! });

    nowValue += 10 * 86_400_000;
    expect(service.runRetentionCleanup(profileId)).toEqual({ transcripts: 0, sessions: 0 });
    nowValue += 21 * 86_400_000;
    const purge = service.runRetentionCleanup(profileId);
    expect(purge.transcripts).toBeGreaterThan(0);
    expect(db.listVoiceTurns(profileId, { limit: 20 })).toEqual([]);

    await service.updateSettings(harness.controller, {
      autoSpeakResponses: false,
      transcriptRetentionDays: 0,
    });
    await service.handleTextInput(harness.controller, { text: 'show history', submit: true });
    expect(db.listVoiceTurns(profileId, { limit: 20 }).length).toBeGreaterThan(0);
    nowValue += 400 * 86_400_000;
    expect(service.runRetentionCleanup(profileId)).toEqual({ transcripts: 0, sessions: 0 });
    expect(db.listVoiceTurns(profileId, { limit: 20 }).length).toBeGreaterThan(0);
  });

  it('rejects unknown models, tracks model downloads/cancel/delete, and clears history with optional notes', async () => {
    const harness = makeController({ profileId, profile });
    events = [];
    const bad = await service.updateSettings(harness.controller, {
      recognitionModelId: 'not-in-catalog',
    });
    expect(bad.settings.recognitionModelId).toBe('whisper-base-q5_1');
    expect(events.some((e) => e.type === 'error' && e.code === 'VOICE_UNKNOWN_MODEL')).toBe(true);

    events = [];
    await service.startModelDownload(harness.controller, { modelId: 'not-in-catalog' });
    expect(events.some((e) => e.type === 'error' && e.code === 'VOICE_UNKNOWN_MODEL')).toBe(true);

    const downloading = await service.startModelDownload(harness.controller, { modelId: 'whisper-small-q5_1' });
    expect(downloading.downloads.some((d) => d.modelId === 'whisper-small-q5_1' && d.status === 'queued')).toBe(true);
    const cancelled = await service.cancelModelDownload(harness.controller, { modelId: 'whisper-small-q5_1' });
    expect(cancelled.downloads.find((d) => d.modelId === 'whisper-small-q5_1')?.status).toBe('cancelled');
    await service.deleteModel(harness.controller, { modelId: 'whisper-small-q5_1' });
    expect(modelManager.deleted).toEqual([{ profileId, modelId: 'whisper-small-q5_1' }]);

    await service.createNote(harness.controller, {
      transcript: 'note one',
      language: 'en',
      durationMs: 0,
    });
    await service.clearHistory(harness.controller, { includeNotes: false });
    let snap = await service.getSnapshot(harness.controller);
    expect(snap.notes).toHaveLength(1);
    await service.clearHistory(harness.controller, { includeNotes: true });
    snap = await service.getSnapshot(harness.controller);
    expect(snap.notes).toEqual([]);
    expect(snap.turns).toEqual([]);
  });

  it('discards in-flight assistant streams on mute/stop and honors mute/resume controls', async () => {
    const harness = makeController({ profileId, profile });
    const started = await service.startSession(harness.controller, { mode: 'conversation' });
    const sessionId = started.sessionId!;
    await service.reportPermission(harness.controller, { sessionId, granted: true });
    const muted = await service.setMuted(harness.controller, { muted: true });
    expect(muted.state).toBe('muted');
    expect(muted.isMuted).toBe(true);
    const ignored = await service.handleAudioChunk(harness.controller, {
      sessionId,
      sequence: 1,
      sampleRate: 16000,
      pcmBase64: LOUD_CHUNK,
    });
    expect(ignored.accepted).toBe(false);
    events = [];
    const textWhileMuted = await service.handleTextInput(harness.controller, {
      text: 'open history',
      submit: true,
    });
    expect(events.some((e) => e.type === 'error' && e.code === 'VOICE_MUTED')).toBe(true);
    expect(textWhileMuted.state).toBe('muted');
    const unmuted = await service.setMuted(harness.controller, { muted: false });
    expect(unmuted.state).toBe('listening');
    expect(unmuted.isMuted).toBe(false);

    // Mute during pending assistant cancels the request and emits speech-stop.
    let resolveAssistant: ((value: ConversationMessageRecord) => void) | null = null;
    const originalSend = assistant.sendMessage.bind(assistant);
    assistant.sendMessage = (pid, priv, input) =>
      new Promise<ConversationMessageRecord>((resolve) => {
        input.onRequestStarted?.({
          requestId: 'stream-req',
          conversationId: 'conv-stream',
          messageId: 'msg-stream',
        });
        resolveAssistant = (value) => resolve(value);
        void pid;
        void priv;
      });
    events = [];
    const pending = service.handleTextInput(harness.controller, {
      sessionId,
      text: 'What is happening in the page?',
      submit: true,
    });
    await waitFor(() => assistant.stopCalls.length === 0 && resolveAssistant !== null, 'assistant started');
    events = [];
    const mutedAgain = await service.setMuted(harness.controller, { muted: true });
    expect(mutedAgain.state).toBe('muted');
    expect(events.some((e) => e.type === 'speech-stop')).toBe(true);
    resolveAssistant!({
      id: 'msg-stream',
      role: 'assistant',
      content: 'Should be discarded',
    } as unknown as ConversationMessageRecord);
    await pending;
    assistant.sendMessage = originalSend;
    expect((await service.getSnapshot(harness.controller)).lastAssistantText).not.toBe('Should be discarded');
  });
});
