import crypto from 'node:crypto';
import type { InstalledModelRecord } from '@verb/shared-types';
import { AiRuntimeError } from '../errors.js';
import type { AiProvider } from '../provider.js';
import {
  WorkerOutboundMessageSchema,
  type AiGenerateOptions,
  type AiGenerationResult,
  type AiProviderAvailability,
  type AiProviderDiagnostics,
  type AiStreamTokenEvent,
  type WorkerInboundMessage,
  type WorkerOutboundMessage,
} from '../types.js';

export interface EmbeddedWorkerTransport {
  start(): Promise<void>;
  postMessage(msg: WorkerInboundMessage): void;
  onMessage(handler: (msg: WorkerOutboundMessage) => void): () => void;
  onExit(handler: (code: number) => void): () => void;
  terminate(): Promise<void>;
}

interface PendingCall {
  resolve: (msg: WorkerOutboundMessage) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

interface ActiveStreamCall {
  resolve: (res: AiGenerationResult) => void;
  reject: (err: Error) => void;
  onToken: (ev: AiStreamTokenEvent) => void;
  timer: NodeJS.Timeout;
}

/**
 * Main-process EmbeddedProvider managing an isolated UtilityProcess / worker lifecycle.
 * Recovers automatically from worker crashes without crashing the browser.
 */
export class EmbeddedProvider implements AiProvider {
  public readonly id = 'embedded' as const;
  private workerState: 'stopped' | 'starting' | 'ready' | 'error' = 'stopped';
  private crashCount = 0;
  private lastError: string | null = null;
  private loadedModelId: string | null = null;
  private gpuBackend: string | false = false;
  private supportsGpuOffloading = false;
  private lastProbeOk = false;

  private readonly pendingCalls = new Map<string, PendingCall>();
  private readonly activeStreams = new Map<string, ActiveStreamCall>();
  private unsubMsg: (() => void) | null = null;
  private unsubExit: (() => void) | null = null;

  constructor(
    private readonly transport: EmbeddedWorkerTransport,
    private readonly getInstalledModels: () => InstalledModelRecord[]
  ) {}

  getCrashCount(): number {
    return this.crashCount;
  }

  getWorkerState(): 'stopped' | 'starting' | 'ready' | 'error' {
    return this.workerState;
  }

  async init(): Promise<void> {
    if (this.workerState === 'ready') return;
    this.workerState = 'starting';
    this.unsubMsg?.();
    this.unsubExit?.();

    this.unsubMsg = this.transport.onMessage((raw) => this.handleOutbound(raw));
    this.unsubExit = this.transport.onExit((code) => this.handleWorkerCrash(code));

    await this.transport.start();
    this.workerState = 'ready';
    this.lastError = null;
  }

  private handleWorkerCrash(code: number): void {
    const wasStopped = this.workerState === 'stopped';
    if (wasStopped) return;
    this.crashCount += 1;
    this.workerState = 'error';
    this.loadedModelId = null;
    this.lastError = `Embedded AI worker exited unexpectedly (code ${code}).`;

    for (const [id, p] of this.pendingCalls.entries()) {
      clearTimeout(p.timer);
      p.reject(new AiRuntimeError('WORKER_CRASHED', this.lastError));
      this.pendingCalls.delete(id);
    }
    for (const [reqId, s] of this.activeStreams.entries()) {
      clearTimeout(s.timer);
      s.reject(new AiRuntimeError('WORKER_CRASHED', this.lastError));
      this.activeStreams.delete(reqId);
    }
  }

  private handleOutbound(raw: unknown): void {
    const parsed = WorkerOutboundMessageSchema.safeParse(raw);
    if (!parsed.success) return;
    const msg = parsed.data;

    if (msg.type === 'ready') {
      this.workerState = 'ready';
      return;
    }

    if (msg.type === 'token') {
      this.activeStreams.get(msg.requestId)?.onToken({
        requestId: msg.requestId,
        delta: msg.delta,
      });
      return;
    }

    if (msg.type === 'done') {
      const s = this.activeStreams.get(msg.requestId);
      if (s) {
        clearTimeout(s.timer);
        this.activeStreams.delete(msg.requestId);
        s.resolve({
          requestId: msg.requestId,
          text: msg.text,
          stats: msg.stats,
        });
      }
      return;
    }

    if (msg.type === 'error') {
      if (msg.requestId) {
        const s = this.activeStreams.get(msg.requestId);
        if (s) {
          clearTimeout(s.timer);
          this.activeStreams.delete(msg.requestId);
          const code = msg.code === 'CANCELLED' ? 'CANCELLED' : 'MODEL_LOAD_FAILED';
          if (code !== 'CANCELLED') this.lastError = msg.message;
          s.reject(new AiRuntimeError(code, msg.message));
          return;
        }
      }
      if (msg.id) {
        const p = this.pendingCalls.get(msg.id);
        if (p) {
          clearTimeout(p.timer);
          this.pendingCalls.delete(msg.id);
          p.reject(new AiRuntimeError('MODEL_LOAD_FAILED', msg.message));
        }
      }
      return;
    }

    const p = this.pendingCalls.get(msg.id);
    if (p) {
      clearTimeout(p.timer);
      this.pendingCalls.delete(msg.id);
      p.resolve(msg);
    }
  }

  private async callWorker<T extends WorkerOutboundMessage>(
    msg: WorkerInboundMessage & { id: string },
    timeoutMs = 30_000
  ): Promise<T> {
    if (this.workerState !== 'ready') {
      await this.init();
    }
    return await new Promise<T>((resolve, reject) => {
      const timer = setTimeout(async () => {
        this.pendingCalls.delete(msg.id);
        this.lastError = `Embedded worker timed out on ${msg.type} after ${timeoutMs} ms.`;
        await this.recoverWorker();
        reject(new AiRuntimeError('WORKER_TIMEOUT', this.lastError));
      }, timeoutMs);

      this.pendingCalls.set(msg.id, {
        resolve: (res) => resolve(res as T),
        reject,
        timer,
      });
      this.transport.postMessage(msg);
    });
  }

  async recoverWorker(): Promise<void> {
    this.workerState = 'stopped';
    this.loadedModelId = null;
    await this.transport.terminate().catch(() => {});
    await this.init();
  }

  async probeBackend(): Promise<Extract<WorkerOutboundMessage, { type: 'probe_result' }>> {
    const id = `probe-${crypto.randomUUID().slice(0, 8)}`;
    const res = await this.callWorker<Extract<WorkerOutboundMessage, { type: 'probe_result' }>>(
      { type: 'probe', id },
      15_000
    );
    this.gpuBackend = res.gpuBackend;
    this.supportsGpuOffloading = res.supportsGpuOffloading;
    this.lastProbeOk = res.available;
    if (res.error) this.lastError = res.error;
    return res;
  }

  async detectAvailability(): Promise<AiProviderAvailability> {
    try {
      const probe = await this.probeBackend();
      const installed = this.getInstalledModels().filter((m) => m.provider === 'embedded');
      return {
        available: probe.available,
        provider: 'embedded',
        detail: probe.available
          ? `node-llama-cpp ready (${probe.supportsGpuOffloading ? `GPU: ${probe.gpuBackend}` : `CPU ${probe.cpuMathCores} cores`})`
          : probe.error || 'Embedded runtime unavailable',
        models: installed.map((m) => ({
          id: m.id,
          displayName: m.displayName,
          sizeBytes: m.sizeBytes,
          parameterSize: m.parameterCount,
          quantization: m.quantization,
          capabilities: m.capabilities,
        })),
      };
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      return {
        available: false,
        provider: 'embedded',
        detail: this.lastError,
        models: [],
      };
    }
  }

  async listModels(): Promise<AiProviderAvailability['models']> {
    return this.getInstalledModels()
      .filter((m) => m.provider === 'embedded')
      .map((m) => ({
        id: m.id,
        displayName: m.displayName,
        sizeBytes: m.sizeBytes,
        parameterSize: m.parameterCount,
        quantization: m.quantization,
        capabilities: m.capabilities,
      }));
  }

  async loadModel(
    modelId: string,
    opts?: { contextLength?: number; cpuThreads?: number; gpuLayers?: number | 'auto' }
  ): Promise<{ loadMs: number }> {
    const installed = this.getInstalledModels().find(
      (m) => m.id === modelId && m.provider === 'embedded'
    );
    if (!installed) {
      throw new AiRuntimeError('MODEL_NOT_FOUND', `Installed embedded model not found: "${modelId}"`);
    }
    const id = `load-${crypto.randomUUID().slice(0, 8)}`;
    const res = await this.callWorker<Extract<WorkerOutboundMessage, { type: 'load_result' }>>(
      {
        type: 'load_model',
        id,
        modelId: installed.id,
        filePath: installed.filePath,
        contextLength: opts?.contextLength ?? 4096,
        cpuThreads: opts?.cpuThreads ?? 6,
        gpuLayers: opts?.gpuLayers ?? 'auto',
      },
      60_000
    );
    if (!res.ok) {
      this.lastError = res.error || 'Failed to load model in worker.';
      throw new AiRuntimeError('MODEL_LOAD_FAILED', this.lastError);
    }
    this.loadedModelId = modelId;
    this.lastError = null;
    return { loadMs: res.loadMs };
  }

  async unloadModel(): Promise<void> {
    if (this.workerState !== 'ready' || !this.loadedModelId) return;
    const id = `unload-${crypto.randomUUID().slice(0, 8)}`;
    await this.callWorker({ type: 'unload_model', id }, 10_000).catch(() => {});
    this.loadedModelId = null;
  }

  async stream(
    options: AiGenerateOptions,
    onToken: (ev: AiStreamTokenEvent) => void
  ): Promise<AiGenerationResult> {
    const installed = this.getInstalledModels().find(
      (m) => m.id === options.modelId && m.provider === 'embedded'
    );
    if (!installed) {
      throw new AiRuntimeError('MODEL_NOT_FOUND', `Installed embedded model not found: "${options.modelId}"`);
    }
    if (this.workerState !== 'ready') {
      await this.init();
    }

    const id = `gen-${crypto.randomUUID().slice(0, 8)}`;
    const timeoutMs = options.timeoutMs ?? 120_000;

    return await new Promise<AiGenerationResult>((resolve, reject) => {
      const timer = setTimeout(async () => {
        this.activeStreams.delete(options.requestId);
        this.lastError = `Embedded generation timed out after ${timeoutMs} ms.`;
        await this.recoverWorker();
        reject(new AiRuntimeError('WORKER_TIMEOUT', this.lastError));
      }, timeoutMs);

      this.activeStreams.set(options.requestId, {
        resolve: (res) => {
          this.loadedModelId = options.modelId;
          this.lastError = null;
          resolve(res);
        },
        reject,
        onToken,
        timer,
      });

      this.transport.postMessage({
        type: 'generate',
        id,
        requestId: options.requestId,
        modelId: options.modelId,
        filePath: installed.filePath,
        messages: options.messages,
        contextLength: options.contextLength,
        maxOutputTokens: options.maxOutputTokens,
        cpuThreads: options.cpuThreads,
        gpuLayers: options.gpuLayers,
        temperature: options.temperature,
        jsonSchema: options.jsonSchema,
      });
    });
  }

  async cancel(requestId?: string): Promise<void> {
    if (requestId) {
      if (this.workerState === 'ready') {
        this.transport.postMessage({ type: 'cancel', requestId });
      }
      return;
    }
    for (const reqId of [...this.activeStreams.keys()]) {
      if (this.workerState === 'ready') {
        this.transport.postMessage({ type: 'cancel', requestId: reqId });
      }
    }
  }

  getDiagnostics(): AiProviderDiagnostics {
    return {
      provider: 'embedded',
      loadedModelId: this.loadedModelId,
      gpuBackend: this.gpuBackend,
      supportsGpuOffloading: this.supportsGpuOffloading,
      workerState: this.workerState,
      crashCount: this.crashCount,
      lastError: this.lastError ?? (this.lastProbeOk ? null : 'Not probed'),
    };
  }

  async dispose(): Promise<void> {
    this.workerState = 'stopped';
    this.loadedModelId = null;
    for (const [id, p] of this.pendingCalls.entries()) {
      clearTimeout(p.timer);
      p.reject(new AiRuntimeError('CANCELLED', 'Provider disposed.'));
      this.pendingCalls.delete(id);
    }
    for (const [reqId, s] of this.activeStreams.entries()) {
      clearTimeout(s.timer);
      s.reject(new AiRuntimeError('CANCELLED', 'Provider disposed.'));
      this.activeStreams.delete(reqId);
    }
    this.unsubMsg?.();
    this.unsubExit?.();
    await this.transport.terminate().catch(() => {});
  }
}
