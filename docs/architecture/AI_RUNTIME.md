# AI Runtime Architecture (`@verb/ai-runtime`)

**Related ADR:** [ADR-002](../decisions/ADR-002-local-ai-runtime.md)  
**Modules:** `packages/ai-runtime/src/`

---

## 1. Provider Abstraction & Strict Separation

All inference providers implement the `AiProvider` interface in [provider.ts](file:///Users/apple/verb%20browser/packages/ai-runtime/src/provider.ts):
- `init()`, `detectAvailability()`, `listModels()`
- `loadModel(modelId, opts)`, `unloadModel()`
- `stream(options, onToken)`, `cancel(requestId?)`
- `getDiagnostics()`, `dispose()`

The browser renderer communicates strictly through typed, Zod-validated IPC in [apps/desktop/src/main/index.ts](file:///Users/apple/verb%20browser/apps/desktop/src/main/index.ts) and never holds direct references to native C++ addons or filesystem paths.

---

## 2. Embedded vs. Optional Ollama Providers

| Provider | Execution Boundary | Discovery / Format | Acceleration on `darwin-x64` |
| :--- | :--- | :--- | :--- |
| **`EmbeddedProvider`** | Electron `UtilityProcess` running `ai-worker.js` + `node-llama-cpp` (`3.22.4`) | Machine-shared SHA-256-verified `.gguf` files via `@verb/model-manager` | **CPU only (AVX2, 6 math cores)**; GPU offload `false` on Intel Mac (`darwin-arm64` Metal targets Apple Silicon) |
| **`OllamaProvider`** | Local loopback HTTP (`http://127.0.0.1:11434` or `localhost` / `::1`) | `/api/tags`, `/api/ps`, `/api/show` | Managed by Ollama runner (`size_vram: 0` CPU on tested `darwin-x64` host) |

Non-loopback Ollama endpoints are rejected deterministically with `UNTRUSTED_ENDPOINT`. Ollama installation is never required and never invoked via shell commands.

---

## 3. Adaptive Intelligence Routing & Structured Proposals

- **Tier 1 (Instant, 0 LLM):** Deterministic commands parsed by `@verb/intent-engine`.
- **Tier 2 (Essential, Q4_K_M 0.5B–2B):** Concise streaming chat, summarization, extraction, and bounded structured JSON proposals.
- **Tier 3 (Advanced, 4B+):** Optional larger models gated by physical RAM/disk heuristics.

Structured output helpers in [structured-output.ts](file:///Users/apple/verb%20browser/packages/ai-runtime/src/structured-output.ts) combine GBNF/JSON schema constraints, Zod validation, and at most one bounded correction retry. Browser action schemas (`StructuredBrowserActionProposalSchema`, `StructuredTaskPlanProposalSchema`) carry `proposalOnly: true` and are never auto-executed in Phase 3.
