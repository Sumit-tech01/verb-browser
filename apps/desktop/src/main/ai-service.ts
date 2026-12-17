import { app, powerMonitor } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  AiRuntimeManager,
  EmbeddedProvider,
  OllamaProvider,
  STRUCTURED_TASK_DEFINITIONS,
  resolveExecutionConfig,
  runWithStructuredRetries,
} from '@verb/ai-runtime';
import type { VerbDatabase } from '@verb/database';
import {
  ModelDownloadManager,
  detectOllamaBackendDefault,
  detectVerbPulseHardware,
  getCuratedRegistry,
  getRegistryEntryById,
} from '@verb/model-manager';
import type {
  AiOperatingMode,
  AiProviderId,
  AiRuntimeSettings,
  ModelDownloadState,
  VerbPulseHardwareReport,
  VerbPulseSnapshot,
} from '@verb/shared-types';
import { ElectronUtilityWorkerTransport } from './ai-worker-host.js';

export interface DiagnosticStreamEvent {
  requestId: string;
  phase: 'delta' | 'done' | 'error' | 'cancelled';
  delta?: string;
  fullText?: string;
  structuredJson?: unknown;
  stats?: VerbPulseSnapshot['runtimeStatus']['lastStats'];
  error?: string;
}

export class VerbPulseService {
  public readonly modelsDir: string;
  private readonly workerTransport: ElectronUtilityWorkerTransport;
  private readonly embeddedProvider: EmbeddedProvider;
  private readonly ollamaProvider: OllamaProvider;
  private readonly runtimeManager: AiRuntimeManager;
  private readonly downloadManager: ModelDownloadManager;
  private cachedHardware: VerbPulseHardwareReport | null = null;
  private readonly liveDownloadMetrics = new Map<
    string,
    { speedBytesPerSec: number; etaSeconds: number | null }
  >();
  private currentSettingsProfileId = 'prof-personal';
  private onSnapshotBroadcast?: () => void;

  constructor(
    private readonly db: VerbDatabase,
    workerScriptPath: string,
    onSnapshotBroadcast?: () => void
  ) {
    this.modelsDir = path.join(app.getPath('userData'), 'models');
    this.onSnapshotBroadcast = onSnapshotBroadcast;

    this.workerTransport = new ElectronUtilityWorkerTransport(workerScriptPath);
    this.embeddedProvider = new EmbeddedProvider(this.workerTransport, () =>
      this.db.listInstalledModels()
    );
    this.ollamaProvider = new OllamaProvider('http://127.0.0.1:11434');

    this.db.syncModelRegistry(getCuratedRegistry());
    this.reconcileInstalledModelsAndDownloads();

    this.runtimeManager = new AiRuntimeManager({
      providers: {
        embedded: this.embeddedProvider,
        ollama: this.ollamaProvider,
      },
      getSettings: () => this.db.getAiRuntimeSettings(this.currentSettingsProfileId),
      getPerformanceProfiles: () => this.db.listAiPerformanceProfiles(),
      onStatusChanged: () => this.onSnapshotBroadcast?.(),
      getStorageUsedBytes: () => this.downloadManager.getStorageUsedBytes(),
    });

    this.downloadManager = new ModelDownloadManager(this.modelsDir, {
      onProgress: (dlState) => {
        if (dlState.status === 'downloading') {
          this.liveDownloadMetrics.set(dlState.id, {
            speedBytesPerSec: dlState.speedBytesPerSec,
            etaSeconds: dlState.etaSeconds,
          });
        } else {
          this.liveDownloadMetrics.delete(dlState.id);
        }
        this.db.upsertModelDownload(dlState);
        this.onSnapshotBroadcast?.();
      },
      onInstalled: (model) => {
        this.db.upsertInstalledModel(model);
        const cur = this.db.getAiRuntimeSettings(this.currentSettingsProfileId);
        if (!cur.selectedModelId) {
          this.db.updateAiRuntimeSettings(this.currentSettingsProfileId, {
            selectedProvider: 'embedded',
            selectedModelId: model.id,
            aiEnabled: true,
            setupCompleted: true,
          });
        }
        this.onSnapshotBroadcast?.();
      },
    });
  }

  getWorkerPid(): number | undefined {
    return this.workerTransport.getPid();
  }

  private reconcileInstalledModelsAndDownloads(): void {
    for (const m of this.db.listInstalledModels()) {
      if (m.provider === 'embedded' && !fs.existsSync(m.filePath)) {
        this.db.deleteInstalledModel(m.id);
      }
    }
    for (const dl of this.db.listModelDownloads()) {
      if (dl.status === 'downloading' || dl.status === 'verifying') {
        this.db.upsertModelDownload({
          ...dl,
          status: 'paused',
          error: 'Interrupted by application restart; resume to verify and complete.',
          updatedAt: Date.now(),
        });
      }
    }
  }

  async refreshHardware(): Promise<VerbPulseHardwareReport> {
    const gpuPromise = Promise.resolve();
    void gpuPromise;

    this.cachedHardware = await detectVerbPulseHardware({
      modelsDir: this.modelsDir,
      probeEmbeddedBackend: async () => {
        try {
          const probe = await this.embeddedProvider.probeBackend();
          return {
            available: probe.available,
            runtime: probe.available ? 'node-llama-cpp' : 'unavailable',
            gpuBackend: probe.gpuBackend,
            supportsGpuOffloading: probe.supportsGpuOffloading,
            vramTotalBytes: probe.vramTotalBytes,
            vramFreeBytes: probe.vramFreeBytes,
            accelerationSummary: probe.available
              ? probe.supportsGpuOffloading
                ? `GPU offloading active (${String(probe.gpuBackend)})`
                : `CPU only (${probe.cpuMathCores} math cores / AVX2; GPU offload unavailable on ${process.platform}-${process.arch})`
              : probe.error || 'Embedded runtime unavailable',
            blockerReason: probe.error,
          };
        } catch (err) {
          return {
            available: false,
            runtime: 'unavailable',
            gpuBackend: false,
            supportsGpuOffloading: false,
            vramTotalBytes: 0,
            vramFreeBytes: 0,
            accelerationSummary: 'Embedded runtime failed probe',
            blockerReason: err instanceof Error ? err.message : String(err),
          };
        }
      },
      probeOllamaBackend: () => detectOllamaBackendDefault('http://127.0.0.1:11434'),
      probePowerState: async () => {
        try {
          const onBattery = powerMonitor.isOnBatteryPower();
          return {
            onBattery,
            source: onBattery ? 'Battery Power' : 'AC Power',
          };
        } catch {
          return { onBattery: null, source: 'Unavailable' };
        }
      },
    });
    this.onSnapshotBroadcast?.();
    return this.cachedHardware;
  }

  getSnapshot(profileId: string): VerbPulseSnapshot {
    this.currentSettingsProfileId = profileId;
    const downloads = this.db.listModelDownloads().map((d) => {
      const live = this.liveDownloadMetrics.get(d.id);
      return live ? { ...d, ...live } : d;
    });
    return {
      hardware: this.cachedHardware,
      settings: this.db.getAiRuntimeSettings(profileId),
      performanceProfiles: this.db.listAiPerformanceProfiles(),
      registry: this.db.listModelRegistry(),
      installedModels: this.db.listInstalledModels(),
      downloads,
      runtimeStatus: this.runtimeManager.getStatus(),
    };
  }

  async updateSettings(
    profileId: string,
    isPrivateWindow: boolean,
    patch: Partial<Omit<AiRuntimeSettings, 'profileId' | 'updatedAt'>>
  ): Promise<AiRuntimeSettings> {
    if (isPrivateWindow) {
      throw new Error('AI settings cannot be modified from a Private Window.');
    }
    this.currentSettingsProfileId = profileId;
    const next = this.db.updateAiRuntimeSettings(profileId, patch);
    if (patch.aiEnabled === false) {
      await this.runtimeManager.cancelRequest();
      await this.runtimeManager.unloadAllModels();
    }
    this.onSnapshotBroadcast?.();
    return next;
  }

  async startModelDownload(modelId: string): Promise<ModelDownloadState> {
    const entry = getRegistryEntryById(modelId);
    if (!entry) {
      throw new Error(`Unknown or unverified model ID: "${modelId}"`);
    }
    return await this.downloadManager.startDownload(entry);
  }

  async controlDownload(
    downloadId: string,
    action: 'pause' | 'resume' | 'cancel' | 'retry' | 'dismiss'
  ): Promise<{ ok: boolean }> {
    const existing = this.db.listModelDownloads().find((d) => d.id === downloadId);
    if (action === 'pause') {
      const ok = this.downloadManager.pauseDownload(downloadId);
      return { ok };
    }
    if (action === 'resume') {
      const active = this.downloadManager.resumeDownload(downloadId);
      if (active) return { ok: true };
      if (existing) {
        const entry = getRegistryEntryById(existing.modelId);
        if (entry) {
          this.db.deleteModelDownload(downloadId);
          await this.downloadManager.startDownload(entry);
          return { ok: true };
        }
      }
      return { ok: false };
    }
    if (action === 'cancel') {
      const ok = this.downloadManager.cancelDownload(downloadId);
      if (!ok && existing) {
        this.db.upsertModelDownload({
          ...existing,
          status: 'cancelled',
          updatedAt: Date.now(),
        });
      }
      this.onSnapshotBroadcast?.();
      return { ok: true };
    }
    if (action === 'retry' && existing) {
      const entry = getRegistryEntryById(existing.modelId);
      if (!entry) return { ok: false };
      this.db.deleteModelDownload(downloadId);
      await this.downloadManager.startDownload(entry);
      return { ok: true };
    }
    if (action === 'dismiss') {
      return { ok: this.db.deleteModelDownload(downloadId) };
    }
    return { ok: false };
  }

  async loadModel(
    profileId: string,
    modelId: string,
    provider?: AiProviderId
  ): Promise<{ loadMs: number }> {
    this.currentSettingsProfileId = profileId;
    const settings = this.db.getAiRuntimeSettings(profileId);
    const chosenProvider = provider ?? settings.selectedProvider;
    const res = await this.runtimeManager.loadModel(chosenProvider, modelId);
    this.db.touchInstalledModelLastUsed(modelId);
    return res;
  }

  async unloadModel(): Promise<void> {
    await this.runtimeManager.unloadAllModels();
  }

  async deleteInstalledModel(profileId: string, modelId: string): Promise<boolean> {
    const installed = this.db.getInstalledModel(modelId);
    if (!installed) return false;
    if (this.runtimeManager.getStatus().loadedModelId === modelId) {
      await this.runtimeManager.unloadAllModels();
    }
    if (installed.provider === 'embedded' && installed.filePath) {
      this.downloadManager.deleteModelFile(installed.filePath);
    }
    const deleted = this.db.deleteInstalledModel(modelId);
    const cur = this.db.getAiRuntimeSettings(profileId);
    if (cur.selectedModelId === modelId) {
      this.db.updateAiRuntimeSettings(profileId, { selectedModelId: null });
    }
    this.onSnapshotBroadcast?.();
    return deleted;
  }

  async runDiagnosticPrompt(
    profileId: string,
    isPrivateWindow: boolean,
    params: {
      prompt: string;
      modelId?: string;
      provider?: AiProviderId;
      structuredMode?: 'text' | 'intent' | 'summary' | 'extraction' | 'action_proposal' | 'task_plan';
    },
    emit: (ev: DiagnosticStreamEvent) => void
  ): Promise<{ requestId: string }> {
    if (isPrivateWindow) {
      throw new Error('Diagnostic AI runner is disabled in Private Windows to protect session boundaries.');
    }

    this.currentSettingsProfileId = profileId;
    const settings = this.db.getAiRuntimeSettings(profileId);
    if (!settings.aiEnabled) {
      throw new Error('Local AI is disabled. Enable Local AI in Verb Pulse first.');
    }
    const providerId = params.provider ?? settings.selectedProvider;
    const modelId = params.modelId ?? settings.selectedModelId;
    if (!modelId) {
      throw new Error('No local model selected. Select or install a model in Verb Pulse first.');
    }

    const requestId = `diag-${crypto.randomUUID().slice(0, 8)}`;

    void (async () => {
      try {
        if (!params.structuredMode || params.structuredMode === 'text') {
          const res = await this.runtimeManager.streamGenerate({
            requestId,
            providerId,
            modelId,
            messages: [
              {
                role: 'system',
                content:
                  'You are Verb Pulse Diagnostic Assistant. Answer concisely and accurately. You have no browser control or filesystem access in this diagnostic session.',
              },
              { role: 'user', content: params.prompt },
            ],
            onToken: (ev) => {
              emit({ requestId, phase: 'delta', delta: ev.delta });
            },
          });
          emit({
            requestId,
            phase: 'done',
            fullText: res.text,
            stats: res.stats,
          });
          return;
        }

        const def = STRUCTURED_TASK_DEFINITIONS[params.structuredMode];
        const structured = await runWithStructuredRetries({
          definition: def as (typeof STRUCTURED_TASK_DEFINITIONS)['intent'],
          userPrompt: params.prompt,
          maxRetries: 1,
          invokeModel: (messages, jsonSchema) =>
            this.runtimeManager.streamGenerate({
              requestId,
              providerId,
              modelId,
              messages,
              jsonSchema,
              temperature: 0,
              onToken: (ev) => {
                emit({ requestId, phase: 'delta', delta: ev.delta });
              },
            }),
        });
        emit({
          requestId,
          phase: 'done',
          fullText: structured.result.text,
          structuredJson: structured.data,
          stats: structured.result.stats,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const isCancelled = msg.toLowerCase().includes('cancel');
        emit({
          requestId,
          phase: isCancelled ? 'cancelled' : 'error',
          error: isCancelled ? 'Generation stopped.' : msg,
        });
      }
    })();

    return { requestId };
  }

  async cancelDiagnostic(requestId?: string): Promise<void> {
    await this.runtimeManager.cancelRequest(requestId);
  }

  getExecutionSummary(settings: AiRuntimeSettings): { mode: AiOperatingMode; contextLength: number } {
    const cfg = resolveExecutionConfig(settings, this.db.listAiPerformanceProfiles());
    return { mode: cfg.mode, contextLength: cfg.contextLength };
  }

  async dispose(): Promise<void> {
    await this.runtimeManager.dispose();
  }

  getRuntimeManager(): AiRuntimeManager {
    return this.runtimeManager;
  }
}
