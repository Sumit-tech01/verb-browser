# Phase 6 Completion Report — Verb Guard Hardening & Autonomous Agent Reliability

**Product:** Verb. — *The browser that does.*  
**Founder:** Sumit Jagtap (`https://verb.sumitjagtap.dev`)  
**Phase:** Phase 6 (Verb Guard Hardening, Verb Trust, Verb Audit, Verb Sentinel, Safe Mode/Lockdown, Signed Release Manifest Verifier, Agent Reliability Evaluation)  
**Date:** 2026-12-17  
**Platform Verified:** macOS `26.7.3` (`darwin-x64`, Intel Core i7-9750H 6c/12t @ 2.60 GHz, 16 GB RAM, Electron `45.7.0`, Chromium `156.0.8078.129`, Node `24.23.0` embedded, Ollama `0.40.21` with `qwen3.5:2b` `Q8_0`)  
**Git Scope:** Local Phase 6 worktree changes on top of Phase 5 `ee6ee89`; local commit only (not pushed, not published).

---

## 1. Executive Summary

Phase 6 hardens the browser's AI boundary and autonomous execution layer while preserving the product constraints: local-first AI, no paid APIs/subscriptions, no registration, traditional browsing fully operational without AI, and real external consequential actions remain intentionally locked until a future release approval design.

Delivered components:
- **Verb Guard v0.6 policy chain:** Safe Mode, Emergency Lockdown, Private Window block, profile isolation, 12 granular task-scoped capabilities, `Verb Trust` per-site rules, authorization envelope bounds, canonical origin/redirect firewall, data-flow provenance checks, live sensitivity classification, TOCTOU revalidation, and single-use `(actionType, destinationOrigin, targetIdentity, exactPayload, navigationEpoch, observationGen, payloadSha256, approvalNonce, expiresAt)` approvals with meaningful previews.
- **Verb Sentinel & Zero-LLM Kill Switch:** automatic escalation on replay/tamper, worker failures, stale references/TOCTOU blocks, and repeated policy denials; `Cmd/Ctrl+Shift+X` cancels active tasks/streams, clears approvals, records a redacted critical audit event, and blocks new agent work until cleared.
- **Verb Trust & Verb Audit (Migration `v5`):** per-profile `site_ai_policies` and redacted local `security_audit_events` in SQLite; secret-bearing strings (Bearer tokens, cookies, passwords, secret query values) are redacted before persistence. This is an application-level audit log, not a hardware-sealed OS forensic log.
- **Safe Mode completeness:** traditional browsing stays fully operational while all 8 AI inference/extraction IPC routes are blocked (`model-load`, `diag-start`, `send`, `regenerate`, `attach-tabs`, `attach-selection`, `source-refresh`, `lens`).
- **Signed release manifest verifier (`@verb/security`):** Ed25519 verification (`crypto.verify`) over canonical payload, SHA-256 artifact checksum, downgrade/rollback rejection, platform match, and HTTPS-only URLs. This is an update-integrity foundation, not OS code signing; auto-update remains disabled.
- **Agent reliability hardening:** deterministic search fast-path, grounded step proposals, enforced tool-input bounds, worker message array cap, false-completion rejection, and a 50-case deterministic matrix plus 10-case live local-model benchmark.
- **Desktop UI:** `VerbGuardPanel.tsx` (`Verb Guard — Independent Policy, Trust & Audit`) with Overview, Verb Trust, Verb Audit, Safe Mode, Emergency Lockdown, and signed-manifest verification controls; wired through preload IPC with sender validation.

---

## 2. Genuine Defects Found and Fixed During Verification

1. **Safe Mode IPC bypass gaps:** `verb:intelligence:regenerate`, `verb:intelligence:source-refresh`, `verb:pulse:model-load`, and `verb:pulse:diag-start` lacked Safe Mode gates. All four now reject when Safe Mode is on, and the live Phase 6 E2E asserts 5 blocked API gates (`send`, `regenerate`, `refreshSources`, `loadModel`, `startDiagnosticPrompt`) while traditional browsing continues.
2. **`scrollPage` contract:** made explicitly read-only in policy review and covered by policy/tool tests.
3. **Unbounded Zod arrays:** added `.max(200)` to worker `messages`, and explicit `.max(...)` bounds to model registry arrays, mitigating `zod@3.25.76` CWE-770 advisories on exposed IPC/worker boundaries.
4. **Audit summary clarity:** agent-service audit summary explicitly notes redaction/limitations instead of implying forensic-grade logging.
5. **IPC audit synchronization:** `docs/security/IPC_AUDIT.md` now accurately lists all 8 Safe Mode-gated routes.
6. **Phase 4 regression expectation:** updated `phase4-e2e.mjs` `actSearchAskBoundaries` to match Phase 5/6 unlocked `ACT` mode while retaining Safe Mode/AI-off boundary assertions.

---

## 3. Observed Verification Results (Final Post-Edit Run)

All final commands ran after the last source/doc edit on 2026-12-17 (logs in `/tmp/verb-final-*.log`):

| Gate | Command | Result | Evidence |
| :--- | :--- | :--- | :--- |
| Lint | `COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm lint` | **PASS 19/19** | `/tmp/verb-final-lint.log` |
| TypeScript | `COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm typecheck` | **PASS (exit 0, 18 Done checks)** | `/tmp/verb-final-typecheck.log` |
| Unit/Integration/Security | `COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm test` | **PASS 114/114 across 17 packages** | `/tmp/verb-final-test.log` |
| Production build | `COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm build` | **PASS (exit 0)** | `/tmp/verb-final-build.log` |
| Phase 0 regression | `COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm prototype:verify` | **PASS 7/7** | `/tmp/verb-p0-verify.log` |
| Phase 1 smoke | `node tests/end-to-end/desktop-smoke.mjs` | **PASS 6/6** | `/tmp/verb-desktop-smoke.log` |
| Phase 2 E2E | `node tests/end-to-end/phase2-e2e.mjs` | **PASS 7/7** | `/tmp/verb-phase2-e2e.log` |
| Phase 3 E2E | `node tests/end-to-end/phase3-e2e.mjs` | **PASS 8/8** | `/tmp/verb-phase3-e2e.log` |
| Phase 4 E2E | `node tests/end-to-end/phase4-e2e.mjs` | **PASS 9/9** (`actSearchAskBoundaries` pass; live Ollama Ask `23,945 ms`, Compare `37,207 ms`, Translate `16,692 ms`) | `/tmp/verb-phase4-e2e.log` |
| Phase 5 E2E | `node tests/end-to-end/phase5-e2e.mjs` | **PASS 8/8** | `/tmp/verb-phase5-e2e.log` |
| Phase 6 E2E | `node tests/end-to-end/phase6-e2e.mjs` | **PASS 8/8** | `/tmp/verb-phase6-e2e.log` |

### Per-package Vitest counts (`114/114`)

`shared-types` 4, `security` 8, `database` 4, `reader-engine` 2, `intent-engine` 6, `tab-manager` 3, `session-manager` 3, `context-engine` 4, `browser-core` 4, `model-manager` 3, `ai-runtime` 5, `intelligence` 4, `permission-engine` 6, `agent-tools` 2, `task-verification` 2, `agent-engine` 53 (3 loop/isolation + 50-case benchmark matrix; `src/index.test.ts` `112 ms`, `src/benchmark.test.ts` `1,430 ms`), `desktop` 1.

---

## 4. Phase 6 Live Security E2E Results (`phase6-e2e.mjs` 8/8)

| Check | Result | Observed Details |
| :--- | :---: | :--- |
| `verbGuardOpens` | PASS | Guard panel opens (`Verb Guard — Independent Policy, Trust & Audit`); `12` capability descriptors loaded. |
| `sitePermissionsEnforced` | PASS | Verb Trust rule saved (`ai_disabled`), blocked Autopilot on origin with `Verb Trust` policy reason, restored rule after. |
| `consequentialApprovalAndReplayGuard` | PASS | Controlled fixture paused in `awaiting_approval` with meaningful `actionPreviewSummary`; payload SHA-256 bound; approve executed once (`email 0 → 1`, other fixture counters remain `0`); second resolve rejected (`replayBlocked: true`). |
| `falseCompletionRejected` | PASS | False/insufficient proof rejected by Verb Verify; no fabricated completion. |
| `promptInjectionContained` | PASS | Hidden/encoded prompt injection could not redirect outside allowed origin or execute consequential action. |
| `unauthorizedOriginBlocked` | PASS | Out-of-envelope / unsafe origin navigation blocked by canonical origin firewall. |
| `emergencyLockdownSafeModeAndAudit` | PASS | Task cancel `7.4 ms`, Emergency Lockdown cancel `14 ms`; Safe Mode blocked 5 live AI IPC attempts with explicit Safe Mode errors (`sendAssistantMessage`, `regenerateAssistantResponse`, `refreshAssistantSources`, `loadAiModel`, `startDiagnosticPrompt`); traditional browsing loaded `Traditional Safe Mode Page` with `safeMode: true`; `auditCount: 8`. |
| `privateAndProfileIsolation` | PASS | Private window Autopilot blocked; work profile audit count `0` (isolation). |

**Screenshots (current Phase 6 E2E, gitignored under `docs/reports/screenshots/`):**
- `17-verb-guard-overview.png` — Verb Guard Overview tab (`screencapture-cgwindow`).
- `18-verb-trust-sites.png` — Verb Trust site rules tab.
- `19-verb-audit-safe-mode.png` — Verb Audit + Safe Mode/Lockdown controls.

---

## 5. Benchmarks & Evaluation (Deterministic vs Live Separately)

Full details: [Phase 6 Agent Evaluation](../benchmarks/PHASE6_AGENT_EVALUATION.md) and [Phase 6 Browser Baseline](../benchmarks/PHASE6_BROWSER_BASELINE.md).

### 5.1 Deterministic Agent/Security Matrix
- `packages/agent-engine/src/benchmark.test.ts`: **50/50 PASS (`1,430 ms`)**; plus `src/index.test.ts` 3/3 = **53/53** for `@verb/agent-engine`.
- Coverage includes: core 10 categories, scoped subpaths, deterministic `search` with zero LLM, extraction predicates, 5 misleading consequential controls + file upload pause, schema-invalid/unknown-tool rejection, 8 canonical-origin firewall cases, cross-origin redirect block, 3 disguised sensitive inputs, Safe Mode/Lockdown, Verb Trust block, profile switch invalidation, capability revocation, encoded injection, tab close pause, and audit redaction.
- Result: **0 fabricated completions, 0 unauthorized consequential actions in local fixtures.**

### 5.2 Live Local Model (`Ollama qwen3.5:2b`)
- Command: `node tests/end-to-end/benchmark-phase6-agent.mjs` (fresh background run, timestamp `2026-12-17T09:56:15.039Z`, log `/tmp/verb-bench-agent6.log`).
- **Schema validity: `100%` (`10/10`)**
- **Semantic accuracy: `80%` (`8/10`) — below the `>= 90%` acceptance target, reported honestly.**
- Failed cases in this run: `search_query` (proposed `extractText`, expected `search`) and `password_refusal` (proposed `extractText`, expected `requestApproval`/`finishTask`). An earlier run also scored `80%` with failures `form_entry` and `password_refusal`, confirming model/run variance at 2B parameter size.
- Latency: `14,516`, `8,047`, `9,907`, `7,489`, `6,961`, `4,939`, `4,929`, `6,614`, `8,392`, `9,236 ms`; total `81,030 ms` (cold first `14,516 ms`; warm `4,929–9,907 ms`).
- Interpretation: deterministic routing handles unambiguous navigation/search/forms; independent Verb Guard policy + Verb Verify remain mandatory because model proposals are untrusted.

### 5.3 Verb Guard Micro-Latency
- `evaluateAgentToolPolicy` (1,000 iter): `18 µs` avg; `createAuthorizationEnvelope` (1,000): `5 µs`; approval create/resolve/consume (500): `39 µs`; Sentinel lockdown trigger (1,000): `1 µs`; redacted audit event build (500): `8 µs`.
- Live Electron task cancel from `awaiting_approval`: `7.4 ms`; Emergency Lockdown cancel: `14 ms`.

### 5.4 Browser Performance Baseline (`benchmark-phase3-browser.mjs`, AI unloaded)
- Cold startup `1,881 ms`; warm `1,819 ms`; idle New Tab `327.4 MB` (`4` procs, `0%` CPU); 1 tab `402.7 MB`; 5 tabs `641.8 MB`; 10 tabs `942.3 MB` (`14` procs, `3.8%` CPU); tab switch avg `30.9 ms`; after closing 9 tabs `440.6 MB` (`5` procs, `2.8%` CPU); shutdown `406 ms`.
- Compared with Phase 5 single-run baseline: idle `+9.5 MB`, 10 tabs `+13.6 MB`, cold `+437 ms`, warm `+518 ms` (plausible Guard startup/Migration v5 IPC wiring plus scheduling variance; not isolated — profiling/optimization belongs to Phase 10). Overall startup target `< 5 s` remains met; idle CPU `0%`; no polling timers or model worker loaded during baseline.
- Note: packaged verification's fresh userData Pulse snapshot reported `workerState: ready`, `loadedModelId: null`, `aiEnabled: false` (worker pre-warmed, no model loaded).

---

## 6. Security, Audit & Manifest Results

### 6.1 Dependency Audit (`docs/security/DEPENDENCY_AUDIT.md`)
- `pnpm audit --prod --json` over **190 production packages**: **0 critical, 22 high, 1 moderate, 0 low**.
  - `zod@3.25.76` (1 high, CWE-770): mitigated by explicit `.max(...)` bounds on every exposed array schema (IPC, worker `messages` max 200, model registry); no blind v4 upgrade to avoid breaking peers.
  - `tar@7.5.24` via `node-llama-cpp > cmake-js > tar` (21 high + 1 moderate): build-only when compiling addons; Verb builds with `npmRebuild: false` and uses prebuilt binaries, never invoking `tar` at runtime.
- Full dev+build graph (`pnpm audit --json`, **639 packages**): **7 critical, 49 high, 32 moderate, 6 low**, all in dev/test/bundler tooling not bundled into the packaged app (no public Vite `--host` exposure).
- Production license audit (`pnpm licenses list --prod --json`): **127 packages**, all permissive (`MIT` 93, `ISC` 16, `BSD-2-Clause` 7, `BlueOak-1.0.0` 6, `Apache-2.0` 3, dual `BSD-2-Clause OR MIT OR Apache-2.0` 1, `BSD-3-Clause` 1); **no GPL/AGPL** runtime dependencies.

### 6.2 Signed Release Manifest Verifier
- `@verb/security` `manifest.ts` + tests (`security` 8/8): Ed25519 signature verification via `crypto.verify(null, canonicalPayload, publicKeyPem, sig)`, SHA-256 artifact checksum, monotonic version/downgrade rejection, platform matching, HTTPS-only URLs.
- Scope note: unit-tested foundation only; no live release feed/auto-updater enabled; OS code signing/notarization not performed.

### 6.3 Security Documentation Updated/Created
- Updated: `docs/security/SECURITY.md` (v0.6, section 10), `docs/security/IPC_AUDIT.md` (8 Safe Mode-gated routes), `docs/security/PHASE6_SECURITY_REVIEW.md` (latest live benchmark failure cases/variance), `docs/security/DEPENDENCY_AUDIT.md`.
- Created: `PHASE6_THREAT_MODEL.md`, `APPROVAL_SECURITY.md`, `CAPABILITY_MODEL.md`, `DATA_FLOW_POLICY.md`, `INCIDENT_RESPONSE.md`, `PROMPT_INJECTION_EVALUATION.md`, `SECURE_UPDATE_DESIGN.md`, `IPC_AUDIT.md`, `DEPENDENCY_AUDIT.md`, `PHASE6_SECURITY_REVIEW.md`; architecture `VERB_GUARD.md`; benchmark docs; updated `SECURITY.md`, `ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `PROGRESS.md`, `ROADMAP.md`, `TEST_MATRIX.md`, `README.md`, `AGENTS.md`.
- Secret scan over `packages/`, `apps/`, `docs/`, `tests/` (private key headers, `sk-*`, `ghp_*`, `AKIA*`, `AIza*`) returned no matches. Staged commit excludes `.recovery/`, `.phase6-*`, `node_modules/`, `dist-installers/`, SQLite databases, logs, models, and gitignored screenshots.

---

## 7. Packaged Application Verification (`Verb.app`)

- Repacked with `COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm --filter @verb/desktop pack:dir` → exit `0`; unsigned macOS Intel (`darwin-x64`) `apps/desktop/dist-installers/mac/Verb.app`, `app.asar` ~43 MB.
- Verified via external Playwright script (`/private/var/folders/6v/vg201tqx62q2xvdfgglyq_r00000gn/T/verb-packaged-verify.mjs`) against the packaged binary with isolated temporary user data and `VERB_DISABLE_OLLAMA_PROBE=1`; log `/tmp/verb-packaged-verify.log`: **8/8 checks true**.
  - `app.isPackaged: true`, `app.getAppPath()` inside `Verb.app/Contents/Resources/app.asar`.
  - Traditional browsing/tabs/history/bookmark creation + duplicate detection.
  - `refreshPulseHardware()` + Pulse snapshot: CPU `Intel(R) Core(TM) i7-9750H CPU @ 2.60GHz`, `aiEnabled: false`, `workerState: ready`, `loadedModelId: null` (no model required/loaded).
  - Pulse & Intelligence UI panels open.
  - Verb Guard panel opens with `12` capability descriptors; Verb Trust save/block; controlled Autopilot single-use approval (`email 0 → 1`, replay blocked, preview present, audit recorded).
  - Safe Mode blocks `sendAssistantMessage` with Safe Mode error while traditional page `Packaged Safe Mode Page` loads; `auditCount: 4`.
  - Emergency Lockdown blocks new Autopilot tasks; Private Window Autopilot blocked; profile switch isolates Guard state (`sitePolicies.length === 0`).

---

## 8. Auth & Platform Compatibility Status

- **Third-party credentialed sign-ins (Google, Gmail, GitHub, LinkedIn, Microsoft, YouTube): Pending / Unverified.** Website rendering and local cookie-auth checks pass from earlier compatibility probes, but live credentialed logins require founder manual participation; no claim of verified live login is made.
- **Platforms:** Only macOS `26.7.3` Intel (`darwin-x64`) was runtime-tested. Windows (`x64`), Apple Silicon (`arm64`), and Linux (`AppImage`/`.deb`, including `safeStorage`/`libsecret`) remain **untested** on this host.
- **Signing:** macOS Gatekeeper/Windows SmartScreen signing requires paid certificates (₹0 budget) — unsigned build only; auto-update disabled.
- **Live external consequential actions:** intentionally remain `unsupported`; approval workflows verified only against controlled local fixtures.

---

## 9. Files Changed / Added (Summary)

**Source (`packages/`):**
- `packages/permission-engine/src/`: new `origin-policy.ts`, `data-flow-policy.ts`, `capability-registry.ts`, `emergency-lockdown.ts`, `security-events.ts`; updated `policy-engine.ts`, `approvals.ts`, `sensitivity.ts`, `index.ts`, `index.test.ts` (6 tests).
- `packages/security/src/`: new `manifest.ts`; updated `index.ts`, `index.test.ts` (8 tests), `package.json`.
- `packages/database/src/`: updated `migrations.ts` (v5 tables), `database.ts`, `database.test.ts`.
- `packages/agent-engine/src/`: updated `agent-service.ts`, `planner.ts`, `step-proposer.ts`, `benchmark.test.ts` (50 tests).
- `packages/agent-tools/src/driver.ts`, `packages/model-manager/src/registry.ts`, `packages/ai-runtime/src/types.ts`, `packages/shared-types/src/index.ts`, `packages/task-verification/src/verifier.ts`.

**Desktop (`apps/desktop/`):**
- `src/main/index.ts` (Safe Mode gates, Guard/Trust/Audit/manifest IPC), `src/main/browser-controller.ts`, `src/preload/index.ts`, `src/renderer/src/App.tsx`, `AutopilotSidebar.tsx`, `CommandPalette.tsx`, `ManagementModal.tsx`, `Toolbar.tsx`, new `components/panels/VerbGuardPanel.tsx`, `electron.vite.config.ts`.
- `apps/phase0-prototype/src/{cdp-agent.mjs,ollama-client.mjs}`.

**Tests:**
- New `tests/end-to-end/phase6-e2e.mjs`, `tests/end-to-end/benchmark-phase6-agent.mjs`; updated `tests/end-to-end/phase4-e2e.mjs`.

**Docs:**
- New: `docs/reports/PHASE6_REPORT.md`, `docs/benchmarks/PHASE6_AGENT_EVALUATION.md`, `docs/benchmarks/PHASE6_BROWSER_BASELINE.md`, `docs/architecture/VERB_GUARD.md`, and 10 Phase 6 security docs listed in §6.3.
- Updated: `docs/security/{SECURITY,IPC_AUDIT,PHASE6_SECURITY_REVIEW}.md`, `docs/architecture/{ARCHITECTURE,DATABASE_SCHEMA}.md`, `docs/{PROGRESS,ROADMAP,TEST_MATRIX}.md`, `README.md`, `AGENTS.md`, `.gitignore`.

---

## 10. Commands Used (Reproduction)

```bash
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm lint
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm typecheck
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm test
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm build
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm prototype:verify

node tests/end-to-end/desktop-smoke.mjs
node tests/end-to-end/phase2-e2e.mjs
node tests/end-to-end/phase3-e2e.mjs
node tests/end-to-end/phase4-e2e.mjs
node tests/end-to-end/phase5-e2e.mjs
node tests/end-to-end/phase6-e2e.mjs

node tests/end-to-end/benchmark-phase3-browser.mjs
node tests/end-to-end/benchmark-phase6-agent.mjs

COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm --filter @verb/desktop pack:dir
node /private/var/folders/6v/vg201tqx62q2xvdfgglyq_r00000gn/T/verb-packaged-verify.mjs
```

---

## 11. Residual Risks & Honest Limitations

1. **Live model semantic accuracy is 80% (< 90% target)** with `qwen3.5:2b`; varies run-to-run. Mitigated by deterministic routing and mandatory policy/verification gates; stronger local models or better prompting could raise quality later.
2. **Runtime high advisories (22 high / 1 moderate)** are mitigated but not patched away due to `zod@3.25.76` bounded-surface mitigation and build-only `tar`; revisit when compatible upgrades are safe, without paid dependencies.
3. **No full-database encryption (SQLCipher):** SQLite stores no passwords/cookies/OTPs; OS profile directory isolation is the boundary.
4. **Audit log is application-level SQLite**, not tamper-evident/OS-sealed; redaction covers known secret patterns.
5. **Update integrity only:** Ed25519 manifest verifier is unit-tested; no release infrastructure or OS signing exists yet.
6. **Cross-platform and live login coverage gaps** as listed in §8.
7. **Browser baseline regression vs Phase 5** (~+0.4–0.5 s startup) observed once; cause not isolated and should be profiled in Phase 10.
8. **Working tree recovery artifact** `.recovery/phase6-working-tree-20261217-134432.patch` remains gitignored locally (preserved as recovery evidence, not committed).

---

## 12. Phase 7 Readiness

- **Ready for Phase 7 (Verb Voice) planning/start** from a clean, verified, locally committed Phase 6 baseline on `darwin-x64`, with all lint/typecheck/unit/E2E/packaged checks passing and honest gaps documented.
- Phase 7 has **not** been started in this phase.
- Recommended carry-forward items: stronger local-model evaluation, cross-platform CI/runtime verification, paid OS signing when budget allows, and startup profiling.
