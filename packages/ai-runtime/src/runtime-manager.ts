import crypto from 'node:crypto';
import type {
  AiGenerationStats,
  AiPerformanceProfileConfig,
  AiProviderId,
  AiRuntimeSettings,
  VerbPulseRuntimeStatus,
} from '@verb/shared-types';
import { resolveExecutionConfig } from './context-manager.js';
import { AiRuntimeError } from './errors.js';
import { InferenceQueue } from './inference-queue.js';
import type { AiProvider } from './provider.js';
import type {
  AiChatMessage,
  AiGenerationResult,
  AiProviderAvailability,
  AiStreamTokenEvent,
} from './types.js';

export interface AiRuntimeManagerOptions {
  providers: Record<AiProviderId, AiProvider>;
  getSettings: () => AiRuntimeSettings;
  getPerformanceProfiles: () => AiPerformanceProfileConfig[];
  onStatusChanged?: (status: VerbPulseRuntimeStatus) => void;
  getStorageUsedBytes?: () => number;
}

export class AiRuntimeManager {
  private readonly queue = new InferenceQueue(1, 8);
  private activeRequestId: string | null = null;
  private activeProvider: AiProviderId;
  private loadedModelId: string | null = null;
  private modelLoadingState: VerbPulseRuntimeStatus['modelLoadingState'] = 'idle';
  private lastStats: AiGenerationStats | null = null;
  private idleUnloadTimer: NodeJS.Timeout | null = null;
  private disposed = false;

  constructor(private readonly opts: AiRuntimeManagerOptions) {
    this.activeProvider = opts.getSettings().selectedProvider;
  }

  getProvider(id: AiProviderId): AiProvider {
    return this.opts.providers[id];
  }

  getStatus(): VerbPulseRuntimeStatus {
    const provider = this.opts.providers[this.activeProvider];
    const diag = provider.getDiagnostics();
    const embeddedDiag = this.opts.providers.embedded.getDiagnostics();
    return {
      workerState: embeddedDiag.workerState ?? 'stopped',
      workerCrashCount: embeddedDiag.crashCount ?? 0,
      lastWorkerError: diag.lastError ?? embeddedDiag.lastError,
      activeProvider: this.activeProvider,
      loadedModelId: diag.loadedModelId ?? this.loadedModelId,
      modelLoadingState: this.modelLoadingState,
      activeRequestId: this.activeRequestId,
      queuedRequests: this.queue.getQueuedCount(),
      lastStats: this.lastStats,
      storageUsedBytes: this.opts.getStorageUsedBytes?.() ?? 0,
    };
  }

  private emitStatus(): void {
    this.opts.onStatusChanged?.(this.getStatus());
  }

  private scheduleIdleUnload(minutes: number): void {
    if (this.idleUnloadTimer) clearTimeout(this.idleUnloadTimer);
    if (minutes <= 0 || this.disposed) return;
    this.idleUnloadTimer = setTimeout(() => {
      if (!this.activeRequestId && this.loadedModelId) {
        void this.unloadAllModels();
      }
    }, minutes * 60_000);
  }

  async detectAllProviders(): Promise<Record<AiProviderId, AiProviderAvailability>> {
    const [embedded, ollama] = await Promise.all([
      this.opts.providers.embedded.detectAvailability(),
      this.opts.providers.ollama.detectAvailability(),
    ]);
    this.emitStatus();
    return { embedded, ollama };
  }

  async loadModel(providerId: AiProviderId, modelId: string): Promise<{ loadMs: number }> {
    const settings = this.opts.getSettings();
    if (!settings.aiEnabled) {
      throw new AiRuntimeError('PROVIDER_UNAVAILABLE', 'Local AI is disabled in Verb Pulse.');
    }

    if (this.activeProvider !== providerId && this.loadedModelId) {
      await this.opts.providers[this.activeProvider].unloadModel().catch(() => {});
      this.loadedModelId = null;
    }

    this.activeProvider = providerId;
    this.modelLoadingState = 'loading';
    this.emitStatus();

    const execCfg = resolveExecutionConfig(settings, this.opts.getPerformanceProfiles());
    try {
      const res = await this.opts.providers[providerId].loadModel(modelId, {
        contextLength: execCfg.contextLength,
        cpuThreads: execCfg.cpuThreads,
        gpuLayers: execCfg.gpuLayers,
      });
      this.loadedModelId = modelId;
      this.modelLoadingState = 'loaded';
      this.scheduleIdleUnload(execCfg.idleUnloadMinutes);
      this.emitStatus();
      return res;
    } catch (err) {
      this.modelLoadingState = 'error';
      this.emitStatus();
      throw err;
    }
  }

  async unloadAllModels(): Promise<void> {
    if (this.idleUnloadTimer) {
      clearTimeout(this.idleUnloadTimer);
      this.idleUnloadTimer = null;
    }
    this.modelLoadingState = 'unloading';
    this.emitStatus();
    await Promise.all([
      this.opts.providers.embedded.unloadModel().catch(() => {}),
      this.opts.providers.ollama.unloadModel().catch(() => {}),
    ]);
    this.loadedModelId = null;
    this.modelLoadingState = 'idle';
    this.emitStatus();
  }

  async handleMemoryPressure(): Promise<void> {
    if (!this.activeRequestId) {
      await this.unloadAllModels();
    }
  }

  async streamGenerate(params: {
    providerId?: AiProviderId;
    modelId: string;
    messages: AiChatMessage[];
    requestId?: string;
    jsonSchema?: Record<string, unknown>;
    temperature?: number;
    timeoutMs?: number;
    onToken: (ev: AiStreamTokenEvent) => void;
  }): Promise<AiGenerationResult> {
    const settings = this.opts.getSettings();
    if (!settings.aiEnabled) {
      throw new AiRuntimeError('PROVIDER_UNAVAILABLE', 'Local AI is currently disabled. Enable AI in Verb Pulse first.');
    }

    const providerId = params.providerId ?? settings.selectedProvider;
    const requestId = params.requestId ?? `req-${crypto.randomUUID().slice(0, 8)}`;
    const execCfg = resolveExecutionConfig(settings, this.opts.getPerformanceProfiles());

    this.emitStatus();

    return await this.queue.enqueue(requestId, async () => {
      if (this.activeProvider !== providerId && this.loadedModelId) {
        await this.opts.providers[this.activeProvider].unloadModel().catch(() => {});
        this.loadedModelId = null;
      }
      this.activeProvider = providerId;
      this.activeRequestId = requestId;
      if (this.loadedModelId !== params.modelId) {
        this.modelLoadingState = 'loading';
      }
      this.emitStatus();

      try {
        const res = await this.opts.providers[providerId].stream(
          {
            requestId,
            modelId: params.modelId,
            messages: params.messages,
            contextLength: execCfg.contextLength,
            maxOutputTokens: execCfg.maxOutputTokens,
            cpuThreads: execCfg.cpuThreads,
            gpuLayers: execCfg.gpuLayers,
            keepAliveSeconds: execCfg.keepAliveSeconds,
            enableThinking: execCfg.enableThinking,
            temperature: params.temperature,
            jsonSchema: params.jsonSchema,
            timeoutMs: params.timeoutMs,
          },
          (ev) => {
            if (this.modelLoadingState !== 'loaded') {
              this.modelLoadingState = 'loaded';
              this.loadedModelId = params.modelId;
            }
            params.onToken(ev);
          }
        );

        this.loadedModelId = params.modelId;
        this.modelLoadingState = 'loaded';
        this.lastStats = res.stats;
        this.scheduleIdleUnload(execCfg.idleUnloadMinutes);
        return res;
      } catch (err) {
        const isCancelled = err instanceof AiRuntimeError && err.code === 'CANCELLED';
        this.lastStats = {
          requestId,
          provider: providerId,
          modelId: params.modelId,
          coldLoadMs: 0,
          ttftMs: null,
          promptEvalTokens: 0,
          promptEvalMs: 0,
          generatedTokens: 0,
          generationMs: 0,
          tokensPerSec: null,
          totalDurationMs: 0,
          cancelled: isCancelled,
          finishedAt: Date.now(),
          error: isCancelled ? null : err instanceof Error ? err.message : String(err),
        };
        if (!isCancelled && err instanceof AiRuntimeError && err.code === 'WORKER_CRASHED') {
          this.loadedModelId = null;
          this.modelLoadingState = 'error';
        }
        throw err;
      } finally {
        this.activeRequestId = null;
        this.emitStatus();
      }
    });
  }

  async cancelRequest(requestId?: string): Promise<void> {
    if (requestId) {
      const removedQueued = this.queue.cancelPending(requestId);
      if (removedQueued) {
        this.emitStatus();
        return;
      }
      await Promise.all([
        this.opts.providers.embedded.cancel(requestId),
        this.opts.providers.ollama.cancel(requestId),
      ]);
      this.emitStatus();
      return;
    }

    this.queue.clearAllPending();
    await Promise.all([
      this.opts.providers.embedded.cancel(),
      this.opts.providers.ollama.cancel(),
    ]);
    this.emitStatus();
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    if (this.idleUnloadTimer) clearTimeout(this.idleUnloadTimer);
    this.queue.clearAllPending();
    await Promise.all([
      this.opts.providers.embedded.dispose().catch(() => {}),
      this.opts.providers.ollama.dispose().catch(() => {}),
    ]);
  }
}
