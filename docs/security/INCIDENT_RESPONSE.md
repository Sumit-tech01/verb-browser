# Incident Response, Kill Switch & Recovery Playbook

**Version:** 0.6  
**Date:** 2026-12-17  
**Implementation:** `packages/permission-engine/src/emergency-lockdown.ts`, `packages/agent-engine/src/agent-service.ts`, `apps/desktop/src/renderer/src/components/panels/VerbGuardPanel.tsx`

---

## 1. Automated Sentinel Escalations (`VerbSentinelMonitor`)

| Observable Signal | Threshold | Automated Response |
| :--- | :---: | :--- |
| `approval_replay` or `approval_tamper` | 1 | **Immediate Emergency Lockdown** (`locked_down`) |
| `worker_failure` | 1 | **Pause task** (`paused`, zero uncertain retry) |
| `sensitive_field` or `profile_mismatch` | 1 | **Pause task & clear approvals** (`require_manual_takeover`) |
| `stale_ref` or `toctou_block` | 3 | **Pause task** requiring manual inspection / re-observation |
| Policy denials (`policy_deny`, `origin_violation`, `malformed_proposal`, `data_flow_block`) | 3 (same cap) / 5 (total) | Revoke offending capability at 3; **Enter Lockdown** at 5 |

---

## 2. Zero-LLM Emergency Kill Switch & Safe Mode

- **Global Shortcut (`Cmd/Ctrl+Shift+X`) & UI Trigger:** Immediately aborts active tasks (`AbortController`), cancels Ollama/`ai-worker` requests, invalidates pending `SingleUseApprovalLedger` entries, unlocks tabs, records a `critical` redacted `SecurityAuditEvent`, and blocks future agent execution until explicitly cleared by the user.
- **Browser Safe Mode:** Preserves 100% of traditional browsing (tabs, history, bookmarks, downloads, Reader Mode, Split View) while disabling `Autopilot`, local AI queries (`Verb Intelligence`), and automatic page-context extraction.

---

## 3. Crash, Tab-Close & Profile-Switch Recovery

- App restart: `recoverInterruptedOnStartup` marks unfinished DB tasks cleanly as `'interrupted'`.
- Profile switch (`handleProfileSwitch`) & active tab closure (`handleTabClosed`): immediately abort active loops, invalidate pending approvals, and transition cleanly to `'paused'` without retrying uncertain external side effects.
