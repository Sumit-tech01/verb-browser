# Isolated Inference Worker (`UtilityProcess`) Architecture

**Files:** [ai-worker.ts](file:///Users/apple/verb%20browser/apps/desktop/src/worker/ai-worker.ts), [ai-worker-host.ts](file:///Users/apple/verb%20browser/apps/desktop/src/main/ai-worker-host.ts), [embedded-engine.ts](file:///Users/apple/verb%20browser/packages/ai-runtime/src/providers/embedded-engine.ts), [embedded.ts](file:///Users/apple/verb%20browser/packages/ai-runtime/src/providers/embedded.ts)

---

## 1. Process Isolation

- Electron's UI renderer (`sandbox: true`, `contextIsolation: true`) and remote webpage `WebContentsView` renderers have zero access to `node-llama-cpp` or model weights.
- Embedded inference runs inside a dedicated Electron `UtilityProcess` (`serviceName: 'verb-ai-worker'`) spawned by `ElectronUtilityWorkerTransport` from compiled `out/main/ai-worker.js`.
- All Main <-> Worker messages pass strictly over `parentPort` and are parsed by `WorkerInboundMessageSchema` and `WorkerOutboundMessageSchema` (Zod discriminated unions). No arbitrary command execution or shell eval exists on the worker bus.

---

## 2. Cancellation, Watchdogs & Crash Recovery

1. **Streaming & Cancellation:** `EmbeddedLlamaWorkerEngine` passes an `AbortController` `signal` (`stopOnAbortSignal: false`) to `LlamaChatSession.prompt`. Sending `{ type: 'cancel', requestId }` aborts token generation immediately.
2. **Stall Watchdog:** `EmbeddedProvider` applies request timeouts (default `15s` probe, `60s` model load, `120s` stream). On timeout, it terminates the hung worker and restarts cleanly.
3. **Crash Survival:** If `verb-ai-worker` crashes or exits unexpectedly (`exit` event with non-zero code), `EmbeddedProvider.handleWorkerCrash`:
   - increments `crashCount`, marks `workerState = 'error'`, resets `loadedModelId`,
   - rejects only pending AI calls with `WORKER_CRASHED`, leaving all Chromium `BrowserWindow`s and tabs alive,
   - automatically respawns a fresh `UtilityProcess` on the next `init()` / `probeBackend()` / `loadModel()` call.
