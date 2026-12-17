# Phase 5 Completion Report — Verb Autopilot & Verified Browser Execution

**Product:** Verb. — *The browser that does.*  
**Founder:** Sumit Jagtap (`https://verb.sumitjagtap.dev`)  
**Phase:** Phase 5 (Verb Autopilot, CDP Grounding, Verb Guard Policy, Verb Verify & Proof)  
**Date:** 2026-12-17  
**Platform Verified:** macOS `26.7.3` (`darwin-x64`, Intel Core i7-9750H, 16 GB RAM, Electron `45.7.0`, Chromium `156.0.8078.129`, Node `24.23.0`)

---

## 1. Executive Summary

Phase 5 implements **Verb Autopilot**: a bounded, local-first autonomous browser execution architecture inside `apps/desktop` backed by four dedicated TypeScript workspace packages (`@verb/permission-engine`, `@verb/agent-tools`, `@verb/task-verification`, `@verb/agent-engine`), SQLite Migration `v4` (`10` tables in `@verb/database`), unlocked `ACT` mode in `@verb/intent-engine`, visible-tab CDP observation/interaction (`webContents.debugger` without exposing `Runtime.evaluate` or TCP debug ports), single-use SHA-256-bound consequential approvals, and evidence-backed `Verb Proof` JSON/Markdown receipts.

---

## 2. Core Features Implemented

1. **`@verb/permission-engine` (`Verb Guard`):** Task authorization envelopes (`createAuthorizationEnvelope`, `expandEnvelopeWithUserApproval`), conservative sensitivity & auth/CAPTCHA detection (`isSensitiveFieldRecord`, `isConsequentialControlRecord`, `isAuthOrCaptchaLabel`), `SingleUseApprovalLedger`, and `evaluateAgentToolPolicy` (`allow` / `deny` / `require_approval` / `require_manual_takeover` / `unsupported`).
2. **`@verb/agent-tools`:** Zod-validated schemas for 17 typed browser tools, internal CDP `observePageViaCdp` (`Accessibility.getFullAXTree` + `DOM.describeNode` + opaque `refId`), TOCTOU live sensitivity check (`verifyLiveElementSensitivity`), visible-tab mouse/text dispatch (`clickCdpNode`, `typeIntoCdpNode`), and `BoundedToolExecutor`.
3. **`@verb/task-verification` (`Verb Verify` & `Verb Proof`):** Deterministic predicate verifier (`evaluateTaskVerification`) and redacted Markdown/JSON `Verb Proof` builder (`buildProofReceipt`, `formatProofReceiptJson`, `formatProofReceiptMarkdown`). Zero LLM self-graded completions.
4. **`@verb/agent-engine`:** 15-state validated machine (`state-machine.ts`), structured planner (`planner.ts`), hybrid deterministic + bounded local-AI step proposer (`step-proposer.ts`), `AutopilotService` loop (`agent-service.ts`), startup crash recovery (`recoverInterruptedOnStartup`), and 10-category evaluation suite (`benchmark.test.ts`).
5. **`@verb/database` Migration `v4`:** 10 profile-scoped SQLite tables (`agent_tasks`, `agent_task_scopes`, `agent_plans`, `agent_actions`, `agent_observations`, `agent_approvals`, `agent_evidence`, `agent_checkpoints`, `agent_task_events`, `agent_settings`).
6. **`@verb/intent-engine` & Desktop UI:** Enabled `ACT` intent routing and `toggle_autopilot` (`Cmd/Ctrl+Shift+A`); added `AutopilotHost`, `"AUTOPILOT UNDER CONTROL"` status bar, `AutopilotSidebar.tsx` (Plan Review card, single-use SHA-256 Approval card, Timeline/Evidence/History tabs, Pause/Take Over/Redirect/Stop, Proof export).
   - *Key Stability Fix:* Added fast synthetic newtab observation in `autopilot-host.ts` so `observePage` never hangs on `verb://newtab`, and fixed `step-proposer.ts` not to re-navigate backward after dynamic interaction steps already visited the origin URL.

---

## 3. Observed Verification Results

- **Workspace Lint & Typecheck:** `pnpm lint` (`19/19`) PASS; `pnpm typecheck` (`19/19`) PASS.
- **Unit & Integration Suites (`pnpm test`):** **`70/70` PASS** across 17 packages (`shared-types` 4, `security` 7, `database` 4, `reader-engine` 2, `intent-engine` 6, `tab-manager` 3, `session-manager` 3, `context-engine` 4, `browser-core` 4, `model-manager` 3, `ai-runtime` 5, `intelligence` 4, `permission-engine` 3, `agent-tools` 2, `task-verification` 2, `agent-engine` 13 [3 loop + 10 eval], `desktop` 1).
- **End-to-End Suites:**
  - `desktop-smoke.mjs`: **6/6 PASS**.
  - `phase2-e2e.mjs`: **7/7 PASS**.
  - `phase3-e2e.mjs`: **8/8 PASS**.
  - `phase4-e2e.mjs`: **8/9 PASS** (`actModeBlocked` intentionally returns `false` now that Phase 5 unlocked `ACT` mode in `Verb Intent`).
  - `phase5-e2e.mjs`: **8/8 PASS** (`openAutopilotSidebar`, `planReviewAndDocResearch`, `multiTabExecution`, `controlledFormAndApprovalGate`, `dynamicInteraction`, `promptInjectionAndOriginGuard`, `cancelStopsFurtherActions` with pause + manual takeover + cancel, `privateAndProfileIsolation`) + visual verification of `14-autopilot-running.png`, `15-autopilot-approval-gate.png`, `16-autopilot-proof-receipt.png`.
  - `prototype:lint`: PASS; `prototype:verify`: **6/7 PASS** (`localOllamaAndInjectionGuard` timed out at `60,006 ms` in legacy Phase 0 `ollama-client.mjs` without `think: false`; `forcedInjectionGuard` passed).
- **Packaging:** `pnpm --filter @verb/desktop pack:dir` succeeded cleanly, producing unsigned `apps/desktop/dist-installers/mac/Verb.app` (`darwin-x64`); binary launched with `safeStorage` initialized.

---

## 4. Visual Verification Screenshots

- `docs/reports/screenshots/14-autopilot-running.png` — Live Chromium New Tab + Phase 5 `AutopilotSidebar`.
- `docs/reports/screenshots/15-autopilot-approval-gate.png` — `"AUTOPILOT UNDER CONTROL"` banner, `"Sumit Jagtap"` entered into non-sensitive `Full Name`, `password`/`OTP` inputs left blank, and single-use SHA-256 Approval Card (`Payload SHA-256: 3edec2d780d725a9c797...`).
- `docs/reports/screenshots/16-autopilot-proof-receipt.png` — Post-approval `SUBMITTED_OK` state with `Verb Proof` (`form_prepared_not_submitted`, `approval_gate_triggered`) and JSON/Markdown exports.

---

## 5. Benchmarks Summary

- **10-Category Deterministic Evaluation (`benchmark.test.ts`):** `10/10 PASS (100%)` in `362 ms`.
- **Live Ollama `qwen3.5:2b` Tool Proposals (`benchmark-phase5-agent.mjs`):** `80%` JSON schema validity (`4/5`), `60%` semantic accuracy (`3/5`), `30,062 ms` cold / `6,925–14,569 ms` warm latency — reinforcing deterministic fast paths and non-bypassable policy/verification layers.
- **Browser Resource Baseline (`benchmark-phase3-browser.mjs`):** Cold `1,444 ms`, Warm `1,301 ms`, Idle `317.9 MB`, 10 Tabs `928.6 MB` -> `428.8 MB` after closing 9 tabs, Tab switch `17.1 ms`, Shutdown `586 ms`.

---

## 6. Remaining Blockers & Next Phase Recommendations

1. Real external consequential actions remain safely `unsupported` in Phase 5 until **Phase 6: Verb Guard Hardening** (dedicated Approval Center, adversarial prompt-injection fuzzing, and extended policy telemetry).
2. Live credentialed sign-in testing on Google, Gmail, GitHub, LinkedIn, and Microsoft accounts remains **Pending** founder manual participation.
3. Windows (`x64`), Apple Silicon (`arm64`), and Linux (`AppImage`/`.deb`) runtimes and code signing remain untested on this `darwin-x64` workstation.
