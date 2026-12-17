# Granular Capability Authorization Model — Verb Guard

**Version:** 0.6  
**Date:** 2026-12-17  
**Implementation:** `packages/permission-engine/src/{capability-registry.ts,envelope.ts}`, `apps/desktop/src/renderer/src/components/panels/VerbGuardPanel.tsx`

---

## 1. Twelve Task-Scoped Capabilities

| Capability ID | Description | Risk Tier | Default Phase 6 Policy |
| :--- | :--- | :---: | :--- |
| `public_read` | Observe & verify public webpages | `low` | Task-scoped origin allowlist |
| `account_read` | Read authorized logged-in account views | `medium` | Requires `Verb Trust` `grantAccountAccess` when configured |
| `navigation` | Scoped URL navigation & web search | `medium` | Task origin + `origin-policy.ts` canonical checks |
| `tab_create` | Open/close task tabs | `medium` | Profile-bound non-private tabs only |
| `tab_switch` | Switch across authorized task tabs | `low` | Restricted to `envelope.authorizedTabIds` |
| `page_scroll` | Scroll active visible viewport | `low` | Requires `tabVisibleInLayout === true` |
| `safe_interact` | Non-consequential UI clicks | `medium` | Requires matching opaque `refId`, epoch, & TOCTOU check |
| `info_extract` | Bounded visible text & link extraction | `low` | Excludes password/OTP/card inputs |
| `form_prep` | Type non-sensitive text into fields | `high` | Hard-blocks sensitive inputs (`require_manual_takeover`) |
| `downloads` | Scoped download status checks | `high` | Requires explicit user awareness |
| `file_upload` | File chooser / upload trigger | `critical` | Always `require_approval` (`unsupported` external) |
| `external_submit` | Submit, send, publish, purchase, delete, settings mutation | `critical` | External live domains locked (`unsupported`); fixtures require bound single-use approval |

---

## 2. Dynamic Revocation & Short-Lived Scope

- Envelopes expire strictly at `maxDurationMs` (capped `<= 300,000 ms`) and `maxSteps` (`<= 30`), never granting permanent background permissions.
- Users (via `Verb Guard`) or `Verb Sentinel` can revoke any capability (`setCapabilityRevoked`) mid-session, immediately blocking queued and subsequent tool dispatches.
