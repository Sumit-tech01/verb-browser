import type { Llama, LlamaContext, LlamaModel } from 'node-llama-cpp';
import { GenerationMetricsCollector } from '../metrics.js';
import { applyTokenBudget } from '../token-budget.js';
import type { WorkerInboundMessage, WorkerOutboundMessage } from '../types.js';

/**
 * Runs inside an isolated worker process (Electron UtilityProcess or Node child process).
 * Never runs inside renderer or Electron UI thread.
 */
export class EmbeddedLlamaWorkerEngine {
  private llama: Llama | null = null;
  private model: LlamaModel | null = null;
  private context: LlamaContext | null = null;
  private loadedModelId: string | null = null;
  private loadedFilePath: string | null = null;
  private loadedContextLength = 0;
  private loadedThreads = 0;
  private readonly activeAborts = new Map<string, AbortController>();

  constructor(private readonly postMessage: (msg: WorkerOutboundMessage) => void) {}

  private async ensureLlama(): Promise<Llama> {
    if (!this.llama) {
      const mod = await import('node-llama-cpp');
      this.llama = await mod.getLlama({ gpu: 'auto' });
    }
    return this.llama;
  }

  async handleMessage(msg: WorkerInboundMessage): Promise<void> {
    switch (msg.type) {
      case 'probe': {
        try {
          const llama = await this.ensureLlama();
          const vram = await llama.getVramState();
          this.postMessage({
            type: 'probe_result',
            id: msg.id,
            available: true,
            gpuBackend: llama.gpu,
            supportsGpuOffloading: llama.supportsGpuOffloading,
            cpuMathCores: llama.cpuMathCores,
            vramTotalBytes: vram.total,
            vramFreeBytes: vram.free,
            error: null,
          });
        } catch (err) {
          this.postMessage({
            type: 'probe_result',
            id: msg.id,
            available: false,
            gpuBackend: false,
            supportsGpuOffloading: false,
            cpuMathCores: 0,
            vramTotalBytes: 0,
            vramFreeBytes: 0,
            error: err instanceof Error ? err.message : String(err),
          });
        }
        return;
      }

      case 'load_model': {
        const t0 = performance.now();
        try {
          const loadMs = await this.loadModelInternal(
            msg.modelId,
            msg.filePath,
            msg.contextLength,
            msg.cpuThreads,
            msg.gpuLayers
          );
          this.postMessage({
            type: 'load_result',
            id: msg.id,
            ok: true,
            modelId: msg.modelId,
            loadMs: Math.round(loadMs || performance.now() - t0),
            error: null,
          });
        } catch (err) {
          this.postMessage({
            type: 'load_result',
            id: msg.id,
            ok: false,
            modelId: msg.modelId,
            loadMs: Math.round(performance.now() - t0),
            error: err instanceof Error ? err.message : String(err),
          });
        }
        return;
      }

      case 'unload_model': {
        await this.unloadInternal();
        this.postMessage({ type: 'unload_result', id: msg.id, ok: true });
        return;
      }

      case 'cancel': {
        this.activeAborts.get(msg.requestId)?.abort();
        return;
      }

      case 'generate': {
        await this.runGenerate(msg);
        return;
      }

      case 'dispose': {
        for (const c of this.activeAborts.values()) c.abort();
        this.activeAborts.clear();
        await this.unloadInternal();
        await this.llama?.dispose();
        this.llama = null;
      }
    }
  }

  private async loadModelInternal(
    modelId: string,
    filePath: string,
    contextLength: number,
    cpuThreads: number,
    gpuLayers: number | 'auto'
  ): Promise<number> {
    if (
      this.model &&
      this.context &&
      this.loadedFilePath === filePath &&
      this.loadedContextLength === contextLength &&
      this.loadedThreads === cpuThreads
    ) {
      return 0;
    }

    const t0 = performance.now();
    await this.unloadInternal();

    const llama = await this.ensureLlama();
    const effectiveGpuLayers = llama.supportsGpuOffloading ? gpuLayers : 0;

    this.model = await llama.loadModel({
      modelPath: filePath,
      gpuLayers: effectiveGpuLayers,
    });
    this.context = await this.model.createContext({
      contextSize: contextLength,
      threads: cpuThreads,
    });
    this.loadedModelId = modelId;
    this.loadedFilePath = filePath;
    this.loadedContextLength = contextLength;
    this.loadedThreads = cpuThreads;
    return Math.round(performance.now() - t0);
  }

  private async unloadInternal(): Promise<void> {
    if (this.context) {
      await this.context.dispose();
      this.context = null;
    }
    if (this.model) {
      await this.model.dispose();
      this.model = null;
    }
    this.loadedModelId = null;
    this.loadedFilePath = null;
    this.loadedContextLength = 0;
    this.loadedThreads = 0;
  }

  private async runGenerate(
    msg: Extract<WorkerInboundMessage, { type: 'generate' }>
  ): Promise<void> {
    const controller = new AbortController();
    this.activeAborts.set(msg.requestId, controller);
    const collector = new GenerationMetricsCollector(msg.requestId, 'embedded', msg.modelId);

    try {
      const loadMs = await this.loadModelInternal(
        msg.modelId,
        msg.filePath,
        msg.contextLength,
        msg.cpuThreads,
        msg.gpuLayers
      );
      collector.setLoadDuration(loadMs);

      if (controller.signal.aborted) {
        this.postMessage({
          type: 'error',
          id: msg.id,
          requestId: msg.requestId,
          code: 'CANCELLED',
          message: 'Generation cancelled before prompt execution.',
        });
        return;
      }

      const mod = await import('node-llama-cpp');
      const llama = await this.ensureLlama();
      const ctx = this.context;
      if (!ctx) throw new Error('Context unavailable after model load.');

      const budgeted = applyTokenBudget(msg.messages, msg.contextLength, msg.maxOutputTokens);
      const systemPrompt = budgeted
        .filter((m) => m.role === 'system')
        .map((m) => m.content)
        .join('\n\n')
        .trim();

      const nonSystem = budgeted.filter((m) => m.role !== 'system');
      const userPrompt = nonSystem
        .map((m) => (m.role === 'assistant' ? `Assistant: ${m.content}` : m.content))
        .join('\n\n');

      const seq = ctx.getSequence();
      const session = new mod.LlamaChatSession({
        contextSequence: seq,
        ...(systemPrompt ? { systemPrompt } : {}),
        autoDisposeSequence: true,
      });

      let fullText = '';
      try {
        const grammar = msg.jsonSchema
          ? await llama.createGrammarForJsonSchema(
              msg.jsonSchema as Parameters<Llama['createGrammarForJsonSchema']>[0]
            )
          : undefined;

        const evalT0 = performance.now();
        const promptOptions: Parameters<typeof session.prompt>[1] = {
          maxTokens: msg.maxOutputTokens,
          signal: controller.signal,
          stopOnAbortSignal: false,
          ...(typeof msg.temperature === 'number' ? { temperature: msg.temperature } : {}),
          ...(grammar ? { grammar } : {}),
          onTextChunk: (delta: string) => {
            if (!delta) return;
            fullText += delta;
            collector.addGeneratedToken(1);
            this.postMessage({
              type: 'token',
              requestId: msg.requestId,
              delta,
            });
          },
        };

        const response = await session.prompt(userPrompt || 'Hello', promptOptions);
        if (!fullText && response) {
          fullText = response;
        }
        const totalEvalMs = performance.now() - evalT0;
        const stats = collector.finalize({
          cancelled: false,
          error: null,
          providerGenMs: totalEvalMs,
        });
        this.postMessage({
          type: 'done',
          requestId: msg.requestId,
          text: fullText,
          stats: {
            ...stats,
            provider: 'embedded',
          },
        });
      } finally {
        session.dispose();
      }
    } catch (err) {
      const cancelled = controller.signal.aborted;
      this.postMessage({
        type: 'error',
        id: msg.id,
        requestId: msg.requestId,
        code: cancelled ? 'CANCELLED' : 'MODEL_LOAD_FAILED',
        message: cancelled
          ? 'Generation cancelled by user.'
          : err instanceof Error
            ? err.message
            : String(err),
      });
    } finally {
      this.activeAborts.delete(msg.requestId);
    }
  }
}
