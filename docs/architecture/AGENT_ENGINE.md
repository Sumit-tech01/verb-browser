# Agent Engine Architecture — Verb Autopilot

**Version:** 0.5 (Phase 5)  
**Date:** 2026-12-17  
**Package:** `@verb/agent-engine` (`packages/agent-engine/`)  
**Host Bridge:** `apps/desktop/src/main/autopilot-host.ts`  
**UI:** `apps/desktop/src/renderer/src/components/AutopilotSidebar.tsx`

---

## 1. Purpose & Separation of Concerns

`Verb Autopilot` is Verb's bounded, local-first autonomous browser execution system. Responsibility is separated across four independent packages rather than granting any LLM unrestricted browser control:

1. **`@verb/agent-engine`** (`AutopilotService`, `generateStructuredAgentPlan`, `proposeNextAgentStep`, state machine): coordinates task lifecycle, planning, bounded loop iteration, interruption/pause/manual-takeover, crash recovery, and history persistence.
2. **`@verb/agent-tools`** (`BoundedToolExecutor`, `observePageViaCdp`, `clickCdpNode`, `typeIntoCdpNode`, strict Zod schemas): observes active visible `WebContentsView` accessibility + DOM metadata through Chromium's internal `webContents.debugger` (CDP) without opening a TCP debugging port and without exposing `Runtime.evaluate` to models.
3. **`@verb/permission-engine`** (`Verb Guard` — `evaluateAgentToolPolicy`, `createAuthorizationEnvelope`, `SingleUseApprovalLedger`, sensitivity & consequential classifiers): independently evaluates every proposed tool call before execution.
4. **`@verb/task-verification`** (`Verb Verify` & `Verb Proof` — `evaluateTaskVerification`, `buildProofReceipt`, Markdown/JSON exporters): verifies task predicates against actual browser state and extracted evidence, rejecting fabricated completions.

---

## 2. Execution Loop

Every active run inside `AutopilotService.executeLoop()` follows:

`Understand → Plan → Observe → Propose → Authorize → Execute → Verify → Continue or Finish`

Before every step:
- Checks `run.abortController.signal.aborted`, `run.envelope.cancelled`, `Date.now() > run.envelope.expiresAt`, and `task.stepCount >= run.envelope.maxSteps`.
- Re-observes via `observePage` whenever stale or un-observed (returning a clean synthetic observation when on internal `verb://newtab` so CDP never hangs on unattached internal chrome views).
- Triggers automatic `paused` manual takeover if an authentication wall or CAPTCHA pattern is detected (`isAuthOrCaptchaLabel`).
- Runs `proposeNextAgentStep` (deterministic fast path for explicit URLs, multi-tab extraction/comparison, explicit field assignments, explicit button clicks, and sensitive-field guard probes; optional bounded local AI JSON proposal for ambiguous reasoning).
- Passes every proposal through `BoundedToolExecutor.executeToolCall` → `evaluateAgentToolPolicy` → single-use `AgentApprovalRequest` pause if `require_approval` → live TOCTOU sensitivity check (`verifyLiveElementSensitivity`) → visible CDP action → SQLite persistence.

---

## 3. Visible-Tab Composition & User Control

- Interactive CDP actions (`clickElement`, `typeText`, `scrollPage`) require the target tab to be visible and composited (`isTabVisibleInLayout`).
- Active agent tabs are locked (`isAgentLocked = true`) against idle auto-suspension for the duration of the run.
- Manual user navigation outside internal agent navigations marks unexpected intervention in task events.
- A persistent `"AUTOPILOT UNDER CONTROL"` bar and `AutopilotSidebar` provide immediate **Pause**, **Take Over**, **Redirect**, and **Stop** controls, plus emergency cancellation via `Cmd/Ctrl+Shift+A` / `verb:autopilot:cancel`.
