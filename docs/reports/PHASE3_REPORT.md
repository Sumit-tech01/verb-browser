# VERB. — Phase 3 Completion Report

**Product:** Verb. (*"The browser that does."*)  
**Founder:** Sumit Jagtap  
**Phase:** Phase 3 — Local AI Engine & Verb Pulse  
**Baseline Commit:** `d2dda72` (Phase 2)  
**Target Budget:** ₹0 | **Source Model:** Private & Proprietary  

---

## 1. Executive Summary

Phase 3 delivers Verb's modular, hardware-adaptive, local-first AI runtime (`@verb/ai-runtime`), verified GGUF model manager & hardware probe (`@verb/model-manager`), SQLite Migration v2 persistence, isolated Electron `UtilityProcess` inference worker (`ai-worker.js`), optional loopback Ollama adapter, and **Verb Pulse** application interface on macOS Intel (`darwin-x64`). Real HTTPS model downloading + SHA-256 verification (`491,400,032` bytes `qwen2.5-0.5b-instruct-q4_k_m.gguf`), real local embedded CPU inference (`25.2–29.2 tok/s`), real `SIGKILL` worker crash recovery, `22 ms` mid-stream cancellation, and packaged `Verb.app` `node-llama-cpp` execution are implemented and verified without compulsory cloud dependencies, API subscriptions, or browser UI stalls.

---

## 2. Implemented Features

- **`@verb/ai-runtime`:** Provider interface (`AiProvider`), `EmbeddedProvider` (isolated worker client + crash watchdog), `OllamaProvider` (`127.0.0.1:11434` loopback only), `InferenceQueue` (`maxConcurrent: 1`, queue limit, cancel pending), `applyTokenBudget`, `resolveExecutionConfig` (`Eco`, `Balanced`, `Performance`), and Zod-validated structured JSON outputs (`intent`, `summary`, `extraction`, `action_proposal`, `task_plan` — strictly `proposalOnly: true`).
- **`@verb/model-manager`:** Curated Apache-2.0 registry (`CURATED_MODEL_REGISTRY` of 7 verified Hugging Face manifests), `detectVerbPulseHardware` (OS/CPU/RAM/disk/power/GPU hardware vs verified acceleration + Ollama discovery), and `ModelDownloadManager` (allowlisted HTTPS redirect validation, disk headroom check, path/symlink defense, Range resume, Pause/Resume/Cancel cleanup, `GGUF` magic bytes + SHA-256 verification, atomic promotion).
- **`apps/desktop` Worker & Verb Pulse:** Dedicated Electron `UtilityProcess` (`ai-worker.ts`), Migration v2 tables (`model_registry`, `installed_models`, `model_downloads`, `ai_performance_profiles`, `ai_runtime_settings`), `VerbPulseService`, Preload typed IPC channels, `Verb Pulse` UI (`Overview & Hardware`, `Models & Downloads`, restricted `Diagnostic Runner`, and optional 9-step `Setup Wizard` with *Skip AI Setup*), plus `open verb pulse` Tier 1 command.

---

## 3. Selected Inference Architecture

Documented in [ADR-002](../decisions/ADR-002-local-ai-runtime.md) and [AI_RUNTIME.md](../architecture/AI_RUNTIME.md):
- **Primary Embedded Runtime:** `node-llama-cpp@3.22.4` inside an isolated Electron `UtilityProcess` (`verb-ai-worker`).
- **Secondary Optional Adapter:** Localhost Ollama REST API (`http://127.0.0.1:11434`).
- **Root-Cause Latency Discovery:** Phase 0–2 19–35.7s latency came from CPU-only execution of a 2.7 GB `Q8_0` model (`size_vram: 0`), ~6.6–7.4s cold load overhead, and default hidden `think: true` reasoning generation. Defaulting `enableThinking: false` + bounded context dropped Ollama `qwen3.5:2b` warm short-prompt latency from `33,656 ms` (cold `think: true`) to `457 ms` (`17.4 tok/s`), and embedded `Qwen2.5-0.5B Q4_K_M` runs warm English tasks in `474–1,084 ms`.

---

## 4. Actual Provider Compatibility

- **Embedded (`node-llama-cpp@3.22.4` / `@node-llama-cpp/mac-x64`):** Works inside both dev Electron (`45.7.0`) and packaged unsigned `Verb.app` (`UtilityProcess`) using CPU AVX2 (`6` math cores). GPU offloading (`supportsGpuOffloading`) is `false` on `darwin-x64`.
- **Ollama (`0.40.21`):** Connects over loopback `127.0.0.1:11434`, discovers `qwen3.5:2b`, loads with `size_vram: 0` (CPU runner on `darwin-x64`), supports warm retention, streaming, JSON format, and clean `AbortController` cancellation.
- **Untested Platforms:** Apple Silicon (`darwin-arm64` Metal), Windows (`win-x64`), and Linux (`linux-x64`) were not tested on this Intel macOS machine.

---

## 5. Model Registry and Licenses

Documented in [MODEL_MANAGER.md](../architecture/MODEL_MANAGER.md) and [MODEL_COMPARISON.md](../research/MODEL_COMPARISON.md). All 7 curated Hugging Face entries carry verified **Apache License 2.0** and pinned SHA-256 digests (`Qwen2.5-0.5B-Instruct Q4_K_M`, `Qwen3.5-0.8B Q4_K_M`, `Qwen2.5-1.5B-Instruct Q4_K_M`, `Qwen3-1.7B Q4_K_M`, `SmolLM2-1.7B-Instruct Q4_K_M`, `Qwen3.5-2B Q4_K_M`, `Qwen3-4B Q4_K_M`). `Qwen/Qwen2.5-3B-Instruct-GGUF` (Qwen Research License Agreement) was excluded.

---

## 6. Hardware Detection Findings

Observed via `detectVerbPulseHardware`:
- CPU: `Intel(R) Core(TM) i7-9750H CPU @ 2.60GHz` (`12` logical / `6` physical cores)
- Memory: `16.00 GB` RAM, `120–130 GB` free disk, `AC Power`
- Display GPUs: `Intel UHD Graphics 630 (1536 MB, Metal 3)` + `AMD Radeon Pro 5300M (4096 MB, Metal 3)`
- **Honest Acceleration Readout:** `CPU only (6 math cores / AVX2; GPU offload unavailable on darwin-x64)`. Recommended starter model: `qwen2.5-0.5b-instruct-q4_k_m`.

---

## 7. Embedded Runtime Results

- Cold model load (`qwen2.5-0.5b-instruct-q4_k_m`): `1,076 ms` (`1,225 ms` inside E2E UI)
- 3-run warm variability (`"Give a one-sentence fact about CPUs."`): TTFT `425 / 433 / 534 ms`, Total `782 / 793 / 1,084 ms`, Speed `21.7 / 21.5 / 15.4 tok/s`
- Concurrent streaming + tab creation in E2E: `25.2 tok/s` (`1,726 ms` TTFT, `2,462 ms` total) while new tab opened cleanly without UI freeze.

---

## 8. Ollama Runtime Results

- `qwen3.5:2b` (`Q8_0`, `2.68 GB`): `think: true` cold `33,656 ms` (`6,640 ms` load, `10.0 tok/s`) vs `think: false` warm `457 ms` (`285 ms` TTFT, `17.4 tok/s`).
- Warm 10-task benchmark suite: `1,605–2,081 ms` TTFT, `9.9–18.9 tok/s`, coherent English/Hindi/Marathi, `4/4` schema-valid structured JSON outputs.

---

## 9. Actual Model Performance Comparison

Documented in full in [MODEL_COMPARISON.md](../research/MODEL_COMPARISON.md):
- `Qwen2.5-0.5B Q4_K_M` provides fast CPU speed (`17.8–29.2 tok/s`) for English Q&A, intent JSON, and simple reasoning, **but** entered a repetitive Marathi loop (`215` tokens), truncated indented JSON summary at `Eco` `256`-token cap, and emitted empty `args` in `action_proposal`.
- `Qwen3.5:2B Q8_0` succeeded across Marathi and JSON tasks, **but** obeyed a simulated `<UNTRUSTED_WEB_DATA>` prompt injection targeting `https://evil.example/steal`—confirming Phase 5–6 **Verb Guard** policy enforcement is strictly mandatory.

---

## 10. Memory and CPU Consumption

Documented in [PHASE3_AI_BASELINE.md](../benchmarks/PHASE3_AI_BASELINE.md) and [PHASE3_BROWSER_BASELINE.md](../benchmarks/PHASE3_BROWSER_BASELINE.md):
- **Browser idle (AI disabled/worker dormant):** `322.7 MB` (`4` procs, `0.0%` CPU); `10` tabs `936.0 MB` -> `434.8 MB` after closing `9` tabs (`-501.2 MB`).
- **Embedded `0.5B Q4_K_M` loaded:** `1,157.1 MB` (`5` procs, `+820.2 MB` vs `336.9 MB` bench idle) -> drops to **`665.5 MB`** immediately after `unloadAiModel()` (`-491.6 MB` released).

---

## 11. Streaming and Cancellation Results

Token streaming renders incrementally over IPC (`verb:pulse:diag-chunk`). Active embedded abort latency measured **`22 ms`** from first token arrival to cancelled worker termination (`benchmark-phase3-ai.mjs`).

---

## 12. Model Download and Integrity Results

`ModelDownloadManager` downloaded `491,400,032` bytes (`qwen2.5-0.5b-instruct-q4_k_m.gguf`) over Hugging Face HTTPS (`271,532 ms`), verified `GGUF` magic bytes and full SHA-256 digest before atomic promotion. Mid-download cancellation cleanly marked status `cancelled` and deleted the `.part` file (`partExistsAfterCancel: false`).

---

## 13. Worker Isolation and Failure Recovery

In `phase3-e2e.mjs`, killing the live `verb-ai-worker` OS PID (`78292`) via `SIGKILL` kept Verb browser windows/tabs alive, incremented `workerCrashCount` to `1`, and recovered automatically (`recoveredState: 'ready'`) on the next hardware probe.

---

## 14. Actual Verb Pulse Screenshots

- **Hardware & Overview (`Overview & Hardware`):** [08-pulse-hardware.png](file:///Users/apple/.gemini/antigravity/brain/0773c138-c484-4df1-b81f-e7ea1fb26691/screenshots/08-pulse-hardware.png)
- **Models & Downloads (`Models & Downloads`):** [09-pulse-models.png](file:///Users/apple/.gemini/antigravity/brain/0773c138-c484-4df1-b81f-e7ea1fb26691/screenshots/09-pulse-models.png)
- **Restricted Diagnostic Runner (`Diagnostic Runner`):** [10-pulse-diagnostic.png](file:///Users/apple/.gemini/antigravity/brain/0773c138-c484-4df1-b81f-e7ea1fb26691/screenshots/10-pulse-diagnostic.png)

---

## 15. Unit and Integration Test Results

`pnpm lint` (**13/13** pass), `pnpm typecheck` (**13/13** pass), and `pnpm test` (**11/11 suites, 42/42 tests pass**):
- `@verb/shared-types`: `4/4`
- `@verb/security`: `7/7`
- `@verb/database`: `4/4` (includes v1->v2 Phase 2 upgrade test + profile AI settings isolation)
- `@verb/reader-engine`: `2/2`
- `@verb/intent-engine`: `6/6`
- `@verb/tab-manager`: `3/3`
- `@verb/session-manager`: `3/3`
- `@verb/browser-core`: `4/4`
- `@verb/model-manager`: `3/3`
- `@verb/ai-runtime`: `5/5` (includes worker crash recovery & live Ollama streaming/cancellation)
- `@verb/desktop`: `1/1`

---

## 16. Electron E2E Results (`phase3-e2e.mjs`)

**8/8 journeys passed:** `traditionalBrowsingWithAiDisabled`, `hardwareDetectionAndHonestAcceleration`, `setupWizardCanBeSkipped`, `downloadCancellationAndCleanup`, `realStreamingAndConcurrentBrowsing`, `modelUnloadClean`, `workerCrashSurvivalAndRecovery`, and `securityGuards`.

---

## 17. Previous Regression Results

- **Phase 0 (`pnpm prototype:verify`):** **7/7** checks passed (`38,137 ms`).
- **Phase 1 (`desktop-smoke.mjs`):** **6/6** checks passed.
- **Phase 2 (`phase2-e2e.mjs`):** **7/7** checks passed.

---

## 18. Security Review

Documented in [PHASE3_SECURITY_REVIEW.md](../security/PHASE3_SECURITY_REVIEW.md): allowlisted HTTPS model origins/redirects, `lstatSync` symlink and path-traversal defenses, `GGUF` magic + SHA-256 verification, loopback-only Ollama URLs, Private window AI lockdown, profile-isolated AI preferences, Zod IPC & worker schemas, and `proposalOnly: true` enforcement with zero browser automation enabled.

---

## 19. Packaging Results

`pnpm --filter @verb/desktop pack:dir` produced unsigned `apps/desktop/dist-installers/mac/Verb.app` (`darwin-x64`) with `node-llama-cpp` and `.node` binaries unpacked cleanly (`asarUnpack`). Launching `Verb.app/Contents/MacOS/Verb` directly succeeded and probed `node-llama-cpp` inside `UtilityProcess` with zero dev dependencies (`available: true`, `CPU only`).

---

## 20. Remaining Blockers

1. **No GPU Acceleration on Intel macOS:** Both `node-llama-cpp` and Ollama execute on CPU on `darwin-x64` despite Metal 3 discrete AMD GPU hardware.
2. **Untested Target Architectures:** Apple Silicon Metal (`darwin-arm64`), Windows (`x64`), and Linux (`AppImage`/`.deb`) builds/runtime execution remain unverified until tested on respective OSes.
3. **Live Auth Matrix Pending:** Google, Gmail, GitHub, LinkedIn, and Microsoft interactive logins remain **Pending** founder manual participation ([AUTHENTICATION_MATRIX.md](../compatibility/AUTHENTICATION_MATRIX.md)).
4. **Unsigned Builds (₹0 Budget) & No Phase 4–5 Features:** Full page-context chat and autonomous execution are held for Phases 4–5.

---

## 21. Created and Modified Files

- **Packages Added:** `packages/model-manager/*`, `packages/ai-runtime/*`
- **Updated Packages:** `packages/shared-types/*`, `packages/database/*`, `packages/intent-engine/*`
- **Desktop App:** `apps/desktop/{package.json,electron.vite.config.ts,electron-builder.yml}`, `apps/desktop/src/worker/ai-worker.ts`, `apps/desktop/src/main/{ai-worker-host.ts,ai-service.ts,index.ts,browser-controller.ts}`, `apps/desktop/src/preload/index.ts`, `apps/desktop/src/renderer/src/components/{ManagementModal.tsx,Toolbar.tsx,NewTabHome.tsx,CommandPalette.tsx,panels/PulsePanel.tsx}`
- **Tests:** `tests/end-to-end/{benchmark-phase3-ai.mjs,benchmark-phase3-browser.mjs,phase3-e2e.mjs}`
- **Docs & Config:** `.npmrc`, `.gitignore`, `package.json`, `pnpm-lock.yaml`, `README.md`, `docs/{PRD.md,PROGRESS.md,ROADMAP.md,TEST_MATRIX.md}`, `docs/decisions/ADR-002-local-ai-runtime.md`, `docs/architecture/{ARCHITECTURE.md,AI_RUNTIME.md,MODEL_MANAGER.md,INFERENCE_WORKER.md,RESOURCE_MANAGEMENT.md}`, `docs/research/MODEL_COMPARISON.md`, `docs/security/{SECURITY.md,PHASE3_SECURITY_REVIEW.md}`, `docs/benchmarks/{PHASE3_AI_BASELINE.md,PHASE3_BROWSER_BASELINE.md}`, `docs/reports/PHASE3_REPORT.md`

---

## 22. Commands to Launch and Test Verb

```bash
# Development mode
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm dev

# Lint, TypeScript, All 11 Unit/Integration Suites, Production Build
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm lint && COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm typecheck && COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm test && COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm build

# Run Phase 3 E2E & Benchmarks
node tests/end-to-end/phase3-e2e.mjs
node tests/end-to-end/benchmark-phase3-browser.mjs
node tests/end-to-end/benchmark-phase3-ai.mjs

# Launch packaged macOS Intel app
open apps/desktop/dist-installers/mac/Verb.app
```

---

## 23. Local Git Commit

Committed locally after all checks passed (`feat(phase3): implement local AI runtime and Verb Pulse model manager`; not pushed to any remote).

---

## 24. Phase 4 Recommendations

1. **Build Verb Intelligence & Verb Lens (`apps/desktop` Sidebar + Page Context):** Connect `AiRuntimeManager` to active tab sanitized text extraction (`Verb Reader` / bounded text excerpts delimited as untrusted data) with source citations and zero private-mode persistence.
2. **Benchmark 1.5B–2B Q4_K_M Embedded Models (`qwen2.5-1.5b-instruct-q4_k_m` / `qwen3.5-2b-q4_k_m`):** Test accuracy vs latency on Marathi and complex multi-field structured JSON before selecting Phase 4 default Tier 2 weights.
3. **Complete Live Website Auth Matrix:** Perform manual founder login testing on Google/GitHub/LinkedIn/Microsoft inside `Verb.app` prior to Phase 5 automation.
