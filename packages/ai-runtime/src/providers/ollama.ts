import { AiRuntimeError } from '../errors.js';
import { GenerationMetricsCollector } from '../metrics.js';
import type { AiProvider } from '../provider.js';
import { applyTokenBudget } from '../token-budget.js';
import type {
  AiGenerateOptions,
  AiGenerationResult,
  AiProviderAvailability,
  AiProviderDiagnostics,
  AiStreamTokenEvent,
} from '../types.js';

export function isLoopbackOllamaEndpoint(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

export class OllamaProvider implements AiProvider {
  public readonly id = 'ollama' as const;
  private readonly endpoint: string;
  private loadedModelId: string | null = null;
  private lastError: string | null = null;
  private readonly activeAbortControllers = new Map<string, AbortController>();

  constructor(endpoint = 'http://127.0.0.1:11434') {
    if (!isLoopbackOllamaEndpoint(endpoint)) {
      throw new AiRuntimeError(
        'UNTRUSTED_ENDPOINT',
        `Blocked non-loopback Ollama endpoint "${endpoint}". Only local loopback connections are allowed by default.`
      );
    }
    this.endpoint = endpoint.replace(/\/+$/, '');
  }

  async init(): Promise<void> {
    await this.detectAvailability();
  }

  async detectAvailability(): Promise<AiProviderAvailability> {
    if (process.env.VERB_DISABLE_OLLAMA_PROBE === '1') {
      this.lastError = 'Ollama probe disabled via VERB_DISABLE_OLLAMA_PROBE=1';
      return { available: false, provider: 'ollama', detail: this.lastError, models: [] };
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    try {
      const res = await fetch(`${this.endpoint}/api/tags`, { signal: ctrl.signal });
      if (!res.ok) {
        this.lastError = `Ollama HTTP ${res.status}`;
        return { available: false, provider: 'ollama', detail: this.lastError, models: [] };
      }
      const data = (await res.json()) as {
        models?: Array<{
          name?: string;
          size?: number;
          details?: { parameter_size?: string; quantization_level?: string };
        }>;
      };
      const models = (data.models ?? [])
        .filter((m) => Boolean(m.name))
        .map((m) => ({
          id: String(m.name),
          displayName: String(m.name),
          sizeBytes: Number(m.size || 0),
          parameterSize: m.details?.parameter_size ?? null,
          quantization: m.details?.quantization_level ?? null,
        }));
      this.lastError = null;
      return {
        available: true,
        provider: 'ollama',
        detail: `Connected to ${this.endpoint} (${models.length} models)`,
        models,
      };
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      return { available: false, provider: 'ollama', detail: this.lastError, models: [] };
    } finally {
      clearTimeout(timer);
    }
  }

  async listModels(): Promise<AiProviderAvailability['models']> {
    const avail = await this.detectAvailability();
    return avail.models;
  }

  async inspectModelCapabilities(modelId: string): Promise<{
    capabilities: string[];
    contextLength: number | null;
    quantization: string | null;
  }> {
    const res = await fetch(`${this.endpoint}/api/show`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: modelId }),
    });
    if (!res.ok) {
      throw new AiRuntimeError('MODEL_NOT_FOUND', `Ollama failed to inspect model "${modelId}" (HTTP ${res.status})`);
    }
    const data = (await res.json()) as {
      capabilities?: string[];
      details?: { quantization_level?: string };
      model_info?: Record<string, unknown>;
    };
    const ctxKey = Object.keys(data.model_info ?? {}).find((k) => k.endsWith('.context_length'));
    const ctxVal = ctxKey ? Number(data.model_info?.[ctxKey]) : null;
    return {
      capabilities: Array.isArray(data.capabilities) ? data.capabilities : ['completion'],
      contextLength: Number.isFinite(ctxVal) ? ctxVal : null,
      quantization: data.details?.quantization_level ?? null,
    };
  }

  async loadModel(modelId: string): Promise<{ loadMs: number }> {
    const t0 = performance.now();
    const res = await fetch(`${this.endpoint}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelId,
        messages: [],
        keep_alive: '5m',
      }),
    });
    if (!res.ok) {
      const msg = `Failed to load Ollama model "${modelId}": HTTP ${res.status}`;
      this.lastError = msg;
      throw new AiRuntimeError(res.status === 404 ? 'MODEL_NOT_FOUND' : 'MODEL_LOAD_FAILED', msg);
    }
    this.loadedModelId = modelId;
    this.lastError = null;
    return { loadMs: Math.round(performance.now() - t0) };
  }

  async unloadModel(): Promise<void> {
    if (!this.loadedModelId) return;
    const model = this.loadedModelId;
    this.loadedModelId = null;
    try {
      await fetch(`${this.endpoint}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: [],
          keep_alive: 0,
        }),
      });
    } catch {
      // Ignore if Ollama is offline during unload.
    }
  }

  async stream(
    options: AiGenerateOptions,
    onToken: (ev: AiStreamTokenEvent) => void
  ): Promise<AiGenerationResult> {
    const controller = new AbortController();
    this.activeAbortControllers.set(options.requestId, controller);
    const timeoutMs = options.timeoutMs ?? 90_000;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const collector = new GenerationMetricsCollector(options.requestId, 'ollama', options.modelId);
    const budgetedMessages = applyTokenBudget(
      options.messages,
      options.contextLength,
      options.maxOutputTokens
    );

    let fullText = '';
    let fullThinking = '';

    try {
      const bodyPayload: Record<string, unknown> = {
        model: options.modelId,
        stream: true,
        think: options.enableThinking,
        keep_alive: `${options.keepAliveSeconds}s`,
        messages: budgetedMessages,
        options: {
          num_ctx: options.contextLength,
          num_predict: options.maxOutputTokens,
          num_thread: options.cpuThreads,
          ...(typeof options.temperature === 'number' ? { temperature: options.temperature } : {}),
        },
      };
      if (options.jsonSchema) {
        bodyPayload.format = options.jsonSchema;
      }

      const res = await fetch(`${this.endpoint}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify(bodyPayload),
      });

      if (!res.ok) {
        const bodyText = await res.text().catch(() => '');
        const code = res.status === 404 ? 'MODEL_NOT_FOUND' : 'PROVIDER_UNAVAILABLE';
        throw new AiRuntimeError(code, `Ollama HTTP ${res.status}: ${bodyText || res.statusText}`);
      }

      this.loadedModelId = options.modelId;
      const reader = res.body?.getReader();
      if (!reader) {
        throw new AiRuntimeError('PROVIDER_UNAVAILABLE', 'Ollama returned an empty response stream.');
      }

      const decoder = new TextDecoder();
      let buffer = '';
      let providerGenMs: number | undefined;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let newlineIdx: number;
        while ((newlineIdx = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, newlineIdx).trim();
          buffer = buffer.slice(newlineIdx + 1);
          if (!line) continue;

          let chunk: {
            error?: string;
            message?: { content?: string; thinking?: string };
            done?: boolean;
            load_duration?: number;
            prompt_eval_count?: number;
            prompt_eval_duration?: number;
            eval_count?: number;
            eval_duration?: number;
          };
          try {
            chunk = JSON.parse(line) as typeof chunk;
          } catch {
            throw new AiRuntimeError('INTERNAL_ERROR', `Invalid NDJSON chunk from Ollama: ${line.slice(0, 120)}`);
          }

          if (chunk.error) {
            throw new AiRuntimeError('MODEL_LOAD_FAILED', chunk.error);
          }

          const delta = chunk.message?.content ?? '';
          const thinkingDelta = chunk.message?.thinking ?? '';
          if (delta || thinkingDelta) {
            if (delta) {
              fullText += delta;
              collector.addGeneratedToken(1);
            }
            if (thinkingDelta) {
              fullThinking += thinkingDelta;
            }
            onToken({
              requestId: options.requestId,
              delta,
              ...(thinkingDelta ? { thinkingDelta } : {}),
            });
          }

          if (chunk.done) {
            providerGenMs =
              typeof chunk.eval_duration === 'number' ? chunk.eval_duration / 1e6 : undefined;
            collector.applyProviderCounts({
              coldLoadMs: typeof chunk.load_duration === 'number' ? chunk.load_duration / 1e6 : undefined,
              promptEvalTokens: chunk.prompt_eval_count,
              promptEvalMs:
                typeof chunk.prompt_eval_duration === 'number'
                  ? chunk.prompt_eval_duration / 1e6
                  : undefined,
              generatedTokens: chunk.eval_count,
            });
          }
        }
      }

      this.lastError = null;
      return {
        requestId: options.requestId,
        text: fullText,
        ...(fullThinking ? { thinkingText: fullThinking } : {}),
        stats: collector.finalize({
          cancelled: false,
          error: null,
          providerGenMs,
        }),
      };
    } catch (err) {
      if (controller.signal.aborted) {
        const msg = timedOut ? `Generation timed out after ${timeoutMs} ms` : 'Generation cancelled by user';
        const code = timedOut ? 'WORKER_TIMEOUT' : 'CANCELLED';
        this.lastError = timedOut ? msg : null;
        throw new AiRuntimeError(code, msg);
      }
      if (err instanceof AiRuntimeError) {
        this.lastError = err.message;
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      this.lastError = msg;
      throw new AiRuntimeError('PROVIDER_UNAVAILABLE', `Ollama connection failed: ${msg}`, { cause: err });
    } finally {
      clearTimeout(timer);
      this.activeAbortControllers.delete(options.requestId);
    }
  }

  async cancel(requestId?: string): Promise<void> {
    if (requestId) {
      this.activeAbortControllers.get(requestId)?.abort();
      return;
    }
    for (const ctrl of this.activeAbortControllers.values()) {
      ctrl.abort();
    }
  }

  getDiagnostics(): AiProviderDiagnostics {
    return {
      provider: 'ollama',
      loadedModelId: this.loadedModelId,
      gpuBackend: false,
      supportsGpuOffloading: false,
      lastError: this.lastError,
    };
  }

  async dispose(): Promise<void> {
    await this.cancel();
    await this.unloadModel();
  }
}
