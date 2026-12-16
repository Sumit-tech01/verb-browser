# Phase 3 Security Review — Local AI & Verb Pulse

**Scope:** `@verb/model-manager`, `@verb/ai-runtime`, `verb-ai-worker` UtilityProcess, Migration v2 (`@verb/database`), and Verb Pulse IPC/UI.

---

## 1. Security Controls & Verification Matrix

| Risk / Vector | Defense Control | Verification Method |
| :--- | :--- | :--- |
| **Untrusted model hosts / HTTP downgrade / malicious redirects** | `CURATED_MODEL_REGISTRY` pins HTTPS Hugging Face URLs; `fetchWithValidatedRedirects` validates every redirect hop against `APPROVED_REDIRECT_SUFFIXES`. | Unit test (`packages/model-manager/src/index.test.ts`) + E2E rejection check. |
| **Model path traversal & symlink attacks** | `sanitizeUntrustedFilename` enforces `.gguf` basename containment inside `<userData>/models`; `lstatSync` rejects symlinks on dir, `.part`, destination, and delete targets. | Unit tests (`verifyModelFileIntegrity`, `deleteModelFile`) + E2E (`startModelDownload('../../etc/passwd')`). |
| **Tampered / non-GGUF weights or executable payloads** | `verifyModelFileIntegrity` checks exact `downloadSizeBytes`, `GGUF` 4-byte magic bytes, and full streaming SHA-256 digest before atomic rename; failed `.part` files are deleted. | Unit test rejects shell script (`#!/bin/sh`) with matching SHA-256 and rejects mismatched hashes. |
| **Untrusted remote inference endpoints** | `OllamaProvider` enforces `isLoopbackOllamaEndpoint` (`127.0.0.1`, `localhost`, `::1`); remote URLs throw `UNTRUSTED_ENDPOINT`. | Unit test blocks `https://remote-attacker.example:11434`. |
| **Prompt/response data leakage across Profiles & Private Mode** | `ai_runtime_settings` is keyed by `profile_id` with `ON DELETE CASCADE`; diagnostic prompts/responses are never persisted to SQLite; Private Windows block `updateSettings` and `runDiagnosticPrompt`. | Unit test (`database.test.ts`) + E2E Private Window lockdown test. |
| **Unsafe IPC / UtilityProcess escape** | Every Main IPC handler verifies `isTrustedChromeSender` + Zod schemas (`AiDiagnosticPromptSchema`, etc.). Worker accepts only `WorkerInboundMessageSchema`; no shell/filesystem APIs exposed. | Verified in `apps/desktop/src/main/index.ts` & `apps/desktop/src/worker/ai-worker.ts`. |
| **Unauthorized autonomous browser actions from LLM JSON** | `StructuredBrowserActionProposalSchema` & `StructuredTaskPlanProposalSchema` require `proposalOnly: true`; Diagnostic Runner attaches zero webpage content and executes zero browser actions. | Unit test (`index.test.ts`) rejects `proposalOnly: false` / `Runtime.evaluate`. |
| **Worker hang or crash crashing the browser** | `ElectronUtilityWorkerTransport` runs `node-llama-cpp` in an isolated `UtilityProcess` with timeouts and crash recovery. | E2E kills `verb-ai-worker` with `SIGKILL` and verifies browser tabs remain interactive and worker recovers. |

---

## 2. Third-Party Licensing Review

- **`node-llama-cpp` (`3.22.4` + `@node-llama-cpp/*`):** **MIT License** — compatible with proprietary distribution (`Verb.`).
- **Curated Models (`CURATED_MODEL_REGISTRY`):** Exclusively **Apache License 2.0** checkpoints verified directly via Hugging Face repository metadata/LICENSE headers (weights are downloaded separately by users on demand and never embedded inside installers).
