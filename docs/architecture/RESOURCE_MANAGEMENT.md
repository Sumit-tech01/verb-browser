# Local AI Resource Management & Scheduling

**Files:** [inference-queue.ts](file:///Users/apple/verb%20browser/packages/ai-runtime/src/inference-queue.ts), [runtime-manager.ts](file:///Users/apple/verb%20browser/packages/ai-runtime/src/runtime-manager.ts), [context-manager.ts](file:///Users/apple/verb%20browser/packages/ai-runtime/src/context-manager.ts), [token-budget.ts](file:///Users/apple/verb%20browser/packages/ai-runtime/src/token-budget.ts)

---

## 1. Operating Modes (`ai_performance_profiles`)

| Mode | Context Length | Max Output Tokens | CPU Threads | Idle Unload | Ollama Keep-Alive | Memory Budget |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Eco Mode** | `2,048` | `256` | `4` | `2 min` | `120 s` | `1,536 MB` |
| **Balanced Mode** (Default) | `4,096` | `512` | `6` | `5 min` | `300 s` | `3,072 MB` |
| **Performance Mode** | `8,192` | `1,024` | `8` | `15 min` | `900 s` | `6,144 MB` |

All modes default `enableThinking: false` so compact/structured requests do not spend unbounded CPU latency emitting hidden chain-of-thought tokens unless explicitly enabled.

---

## 2. Queue, Context Budgeting & Unloading

- **Concurrency Guard (`InferenceQueue`):** Serializes generation (`maxConcurrent: 1`) with a bounded queue (`maxQueued: 8`) to prevent simultaneous CPU/RAM thrashing across tabs.
- **Prompt Budgeting (`applyTokenBudget`):** Retains system instructions and truncates older turns before context overflow, leaving guaranteed token headroom for responses.
- **Idle & Low-Memory Unload:** `AiRuntimeManager` arms an idle timer after each load/completion (`unloadAllModels()` disposes `LlamaContext`/`LlamaModel` cleanly or sets Ollama `keep_alive: 0`). `handleMemoryPressure()` frees idle loaded models cleanly, and toggling AI disabled cancels active streams and unloads models immediately.
