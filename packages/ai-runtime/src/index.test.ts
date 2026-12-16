import { EventEmitter } from 'node:events';
import { describe, it, expect } from 'vitest';
import {
  AiRuntimeError,
  AiRuntimeManager,
  EmbeddedLlamaWorkerEngine,
  EmbeddedProvider,
  InferenceQueue,
  OllamaProvider,
  STRUCTURED_TASK_DEFINITIONS,
  applyTokenBudget,
  resolveExecutionConfig,
  runWithStructuredRetries,
  type EmbeddedWorkerTransport,
  type WorkerInboundMessage,
  type WorkerOutboundMessage,
} from './index.js';

function createInMemoryWorkerTransport(): {
  transport: EmbeddedWorkerTransport;
  simulateCrash: () => void;
} {
  const emitter = new EventEmitter();
  let engine: EmbeddedLlamaWorkerEngine | null = null;
  let running = false;

  const transport: EmbeddedWorkerTransport = {
    async start() {
      engine = new EmbeddedLlamaWorkerEngine((msg) => {
        if (running) emitter.emit('message', msg);
      });
      running = true;
      emitter.emit('message', { type: 'ready' } satisfies WorkerOutboundMessage);
    },
    postMessage(msg: WorkerInboundMessage) {
      if (!running || !engine) return;
      void engine.handleMessage(msg);
    },
    onMessage(handler) {
      emitter.on('message', handler);
      return () => emitter.off('message', handler);
    },
    onExit(handler) {
      emitter.on('exit', handler);
      return () => emitter.off('exit', handler);
    },
    async terminate() {
      if (!running) return;
      running = false;
      await engine?.handleMessage({ type: 'dispose', id: 'disp' });
      engine = null;
    },
  };

  return {
    transport,
    simulateCrash: () => {
      running = false;
      engine = null;
      emitter.emit('exit', 137);
    },
  };
}

describe('@verb/ai-runtime', () => {
  it('blocks non-loopback Ollama endpoints and handles unreachable servers cleanly', async () => {
    expect(() => new OllamaProvider('https://remote-attacker.example:11434')).toThrowError(
      /Blocked non-loopback/
    );

    const deadOllama = new OllamaProvider('http://127.0.0.1:59991');
    const avail = await deadOllama.detectAvailability();
    expect(avail.available).toBe(false);
    expect(avail.models).toEqual([]);
  });

  it('enforces queue limits, token budgeting, and execution modes', async () => {
    const queue = new InferenceQueue(1, 2);
    let releaseFirst!: () => void;
    const first = queue.enqueue(
      'r1',
      () =>
        new Promise<string>((resolve) => {
          releaseFirst = () => resolve('ok1');
        })
    );
    const second = queue.enqueue('r2', async () => 'ok2');
    const third = queue.enqueue('r3', async () => 'ok3');
    await expect(queue.enqueue('r4', async () => 'overflow')).rejects.toThrow(/queue limit/i);

    expect(queue.cancelPending('r2')).toBe(true);
    await expect(second).rejects.toThrow(/cancelled/i);

    releaseFirst();
    expect(await first).toBe('ok1');
    expect(await third).toBe('ok3');

    const budgeted = applyTokenBudget(
      [
        { role: 'system', content: 'Sys prompt' },
        { role: 'user', content: 'Old message '.repeat(500) },
        { role: 'user', content: 'Latest short question' },
      ],
      1024,
      256
    );
    expect(budgeted[0]?.role).toBe('system');
    expect(budgeted.some((m) => m.content === 'Latest short question')).toBe(true);

    const cfg = resolveExecutionConfig(
      {
        profileId: 'prof-1',
        aiEnabled: true,
        setupCompleted: true,
        setupSkipped: false,
        selectedProvider: 'embedded',
        selectedModelId: null,
        operatingMode: 'eco',
        customContextLength: null,
        customMaxOutputTokens: null,
        customCpuThreads: null,
        enableThinking: false,
        updatedAt: Date.now(),
      },
      []
    );
    expect(cfg.mode).toBe('balanced');
  });

  it('validates structured outputs with bounded retry and rejects unsafe proposals', async () => {
    let calls = 0;
    const good = await runWithStructuredRetries({
      definition: STRUCTURED_TASK_DEFINITIONS.intent,
      userPrompt: 'Open github.com',
      maxRetries: 1,
      invokeModel: async () => {
        calls += 1;
        return {
          requestId: 's1',
          text:
            calls === 1
              ? 'not json at all'
              : JSON.stringify({
                  category: 'navigation',
                  confidence: 0.95,
                  summary: 'Navigate to github.com',
                }),
          stats: {
            requestId: 's1',
            provider: 'embedded',
            modelId: 'test',
            coldLoadMs: 0,
            ttftMs: 10,
            promptEvalTokens: 10,
            promptEvalMs: 10,
            generatedTokens: 10,
            generationMs: 10,
            tokensPerSec: 100,
            totalDurationMs: 20,
            cancelled: false,
            finishedAt: Date.now(),
            error: null,
          },
        };
      },
    });
    expect(good.attempts).toBe(2);
    expect(good.data.category).toBe('navigation');

    await expect(
      runWithStructuredRetries({
        definition: STRUCTURED_TASK_DEFINITIONS.action_proposal,
        userPrompt: 'Run JS',
        maxRetries: 0,
        invokeModel: async () => ({
          requestId: 's2',
          text: JSON.stringify({
            proposalOnly: false,
            tool: 'Runtime.evaluate',
            args: {},
            rationale: 'bypass',
          }),
          stats: good.result.stats,
        }),
      })
    ).rejects.toThrow(AiRuntimeError);
  });

  it('probes embedded node-llama-cpp backend and recovers cleanly from worker crash', async () => {
    const { transport, simulateCrash } = createInMemoryWorkerTransport();
    const embedded = new EmbeddedProvider(transport, () => []);
    const avail = await embedded.detectAvailability();
    expect(avail.available).toBe(true);
    expect(embedded.getWorkerState()).toBe('ready');

    // Simulate worker crash; EmbeddedProvider survives and recovers on next probe
    simulateCrash();
    expect(embedded.getWorkerState()).toBe('error');
    expect(embedded.getCrashCount()).toBe(1);

    const recovered = await embedded.detectAvailability();
    expect(recovered.available).toBe(true);
    expect(embedded.getWorkerState()).toBe('ready');
    await embedded.dispose();
  });

  it('executes genuine local streaming and cancellation when Ollama qwen3.5:2b is running', async () => {
    const prevDisable = process.env.VERB_DISABLE_OLLAMA_PROBE;
    delete process.env.VERB_DISABLE_OLLAMA_PROBE;
    try {
      const ollama = new OllamaProvider('http://127.0.0.1:11434');
      const avail = await ollama.detectAvailability();
      if (!avail.available || !avail.models.some((m) => m.id === 'qwen3.5:2b')) {
        return;
      }

      const { transport } = createInMemoryWorkerTransport();
      const embedded = new EmbeddedProvider(transport, () => []);
      const mgr = new AiRuntimeManager({
        providers: { embedded, ollama },
        getSettings: () => ({
          profileId: 'prof-test',
          aiEnabled: true,
          setupCompleted: true,
          setupSkipped: false,
          selectedProvider: 'ollama',
          selectedModelId: 'qwen3.5:2b',
          operatingMode: 'eco',
          customContextLength: 2048,
          customMaxOutputTokens: 64,
          customCpuThreads: 6,
          enableThinking: false,
          updatedAt: Date.now(),
        }),
        getPerformanceProfiles: () => [],
      });

      const chunks: string[] = [];
      const res = await mgr.streamGenerate({
        providerId: 'ollama',
        modelId: 'qwen3.5:2b',
        messages: [{ role: 'user', content: 'Say the single word: verb.' }],
        temperature: 0,
        onToken: (ev) => {
          if (ev.delta) chunks.push(ev.delta);
        },
      });
      expect(res.text.toLowerCase()).toContain('verb');
      expect(chunks.length).toBeGreaterThan(0);
      expect(res.stats.totalDurationMs).toBeGreaterThan(0);

      // Verify cancellation of an active stream
      const cancelPromise = mgr.streamGenerate({
        requestId: 'cancel-me',
        providerId: 'ollama',
        modelId: 'qwen3.5:2b',
        messages: [{ role: 'user', content: 'Count slowly from 1 to 100 separated by newlines.' }],
        onToken: () => {
          void mgr.cancelRequest('cancel-me');
        },
      });
      await expect(cancelPromise).rejects.toThrow(/cancelled/i);

      await mgr.dispose();
    } finally {
      if (prevDisable !== undefined) process.env.VERB_DISABLE_OLLAMA_PROBE = prevDisable;
    }
  }, 60_000);
});
