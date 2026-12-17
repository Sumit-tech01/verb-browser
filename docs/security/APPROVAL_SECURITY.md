# Verb Consent — Approval Security Architecture

**Version:** 0.6  
**Date:** 2026-12-17  
**Implementation:** `packages/permission-engine/src/approvals.ts`, `apps/desktop/src/renderer/src/components/AutopilotSidebar.tsx`

---

## 1. Cryptographic & Execution Binding

`SingleUseApprovalLedger` generates an explicit `AgentApprovalRequest` bound to **12 attributes**:
1. `taskId`
2. `profileId`
3. `actionType` (`click_consequential`, `file_upload`, etc.)
4. `destinationOrigin`
5. `targetIdentity` (`refId:role:name`)
6. `exactPayload`
7. `navigationEpoch`
8. `observationGen`
9. `payloadSha256` (SHA-256 of canonical descriptor JSON)
10. `createdAt`
11. `expiresAt` (bounded TTL `15 s–300 s`, default `120 s`)
12. `approvalNonce` (128-bit cryptographic random hex)

---

## 2. Replay, Tamper & Context-Shift Defenses

- **Atomic Single-Use Consumption:** Once `consumeApprovedAction` succeeds, `rec.status` transitions immediately to `'consumed'`. Any second execution attempt returns `approval_replay`, fails closed, and triggers `Verb Sentinel` lockdown!
- **Human-Readable Previews (`actionPreviewSummary`):** `AutopilotSidebar` presents the action type, exact destination origin, control/recipient/file preview, navigation epoch, observation generation, and truncated SHA-256 digest — never showing only an opaque hash.
- **Automatic Invalidation:** Navigation (`handleUserBrowserNavigation`), profile switching (`handleProfileSwitch`), active tab closure (`handleTabClosed`), objective redirection (`updateObjective`), TTL expiration, Safe Mode, and Emergency Lockdown all immediately invalidate pending approvals.
- **Zero Forgery Surface:** Approvals can only be resolved via trusted Chrome renderer IPC (`verb:autopilot:approval`); website DOM and model outputs have zero access to `SingleUseApprovalLedger`.
