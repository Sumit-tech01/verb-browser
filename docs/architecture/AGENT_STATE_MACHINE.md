# Agent State Machine — Verb Autopilot

**Version:** 0.5 (Phase 5)  
**Date:** 2026-12-17  
**Implementation:** `packages/agent-engine/src/state-machine.ts` (`AGENT_VALID_TRANSITIONS`, `canTransitionAgentState`, `assertValidAgentTransition`)

---

## 1. Supported States (15)

| State | Terminal | Meaning |
| :--- | :---: | :--- |
| `created` | No | Task and authorization envelope initialized in SQLite. |
| `planning` | No | Structured `AgentPlan` being generated. |
| `awaiting_plan_review` | No | Complex/reviewed task paused until user approves or edits plan. |
| `running` | No | Active loop ready for next observation/proposal cycle. |
| `observing` | No | Reading visible tab AX/DOM state via `observePageViaCdp`. |
| `executing` | No | Dispatching one policy-approved bounded tool call. |
| `awaiting_approval` | No | Paused pending single-use SHA-256-bound human approval. |
| `verifying` | No | Evaluating `AgentVerificationPredicate[]` via `@verb/task-verification`. |
| `recovering` | No | Handling transient error within `maxRetries`. |
| `paused` | No | Paused by user, manual takeover, or auth/CAPTCHA wall detection. |
| `completed` | **Yes** | Required verification predicates passed cleanly; `Verb Proof` issued. |
| `partially_completed` | **Yes** | Bounded timeout/stop/partial evidence recorded honestly. |
| `failed` | **Yes** | Required verification failed or unrecoverable error occurred. |
| `cancelled` | **Yes** | Cancelled by user or plan rejection; further steps rejected cleanly. |
| `interrupted` | **Yes** | Marked cleanly on startup (`recoverInterruptedOnStartup`) if app exited mid-run. |

---

## 2. Transition Invariants

- All transitions pass through `assertValidAgentTransition(from, to)`, rejecting illegal state jumps (e.g., `completed -> running` or `cancelled -> executing`).
- Terminal states (`completed`, `partially_completed`, `failed`, `cancelled`, `interrupted`) have empty outgoing transition sets.
- Delayed async responses or model outputs arriving after cancellation/terminalization are ignored and persisted state remains immutable.
- `awaiting_plan_review` may transition to `planning`, `running`, `paused`, or `cancelled`.
