# Agent Persistence — SQLite Migration v4

**Version:** 0.5 (Phase 5)  
**Date:** 2026-12-17  
**Package:** `@verb/database` (`packages/database/src/{migrations.ts,database.ts}`)

---

## 1. Migration `v4` (`004_verb_autopilot`) Tables

All Autopilot data is strictly partitioned by `profile_id` with foreign-key cascading inside `node:sqlite`:

| Table | Purpose |
| :--- | :--- |
| `agent_tasks` | Task identity, `profile_id`, `workspace_id`, workflow kind, state, step/retry counts, timestamps, summary. |
| `agent_task_scopes` | Serialized `AgentAuthorizationEnvelope` per task. |
| `agent_plans` | Structured plan JSON + user revision state. |
| `agent_actions` | Redacted tool execution logs (`args_redacted_json`, decision, status, duration, evidence). |
| `agent_observations` | Redacted latest observation metadata & bounded excerpt per task (no secret fields). |
| `agent_approvals` | Approval requests & consumption status (`pending`, `approved`, `denied`, `consumed`, `invalidated`) + `payload_sha256`. |
| `agent_evidence` | `Verb Proof` receipts + verification predicate outcomes + grounded source references. |
| `agent_checkpoints` | Latest serialized active step state for safe inspection & startup recovery. |
| `agent_task_events` | Chronological state transition & event audit stream. |
| `agent_settings` | Profile-level Autopilot enablement, default max steps/duration/retries, retention window. |

---

## 2. Privacy & Recovery Guarantees

- **Zero Private Window Storage:** `AutopilotService.startTask` rejects `isPrivateWindow === true` cleanly, ensuring zero Autopilot DB writes during private browsing.
- **No Secret Persistence:** Passwords, OTPs, cookies, and payment inputs are blocked from observation and tool arguments before touching disk, and log summaries pass `redactSensitiveContextText`.
- **Clean Crash Recovery:** On startup (`recoverInterruptedOnStartup`), any profile task left in a non-terminal active state transitions cleanly to `interrupted` without blind replay.
- **Verified Upgrade & Rollback:** `database.test.ts` verifies clean migration from earlier schema versions to `v4`, transactional writes, and rollback safety.
