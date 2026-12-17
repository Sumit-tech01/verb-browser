# Verb Guard Architecture (`@verb/permission-engine` & UI)

**Version:** 0.6 (Phase 6)  
**Date:** 2026-12-17  
**Packages:** `@verb/permission-engine`, `@verb/security`, `@verb/agent-tools`, `@verb/agent-engine`, `apps/desktop` (`VerbGuardPanel.tsx`)

---

## 1. Architectural Role

Verb Guard is an **independently enforced policy, authorization, monitoring, and kill-switch layer** executing strictly inside trusted Node/Electron Main processes (`@verb/permission-engine` + `AutopilotService` + `VerbDatabase` Migration `v5`). Language models never evaluate policy, grant capabilities, mint approvals, or invoke arbitrary execution tools.

---

## 2. Module Map (`packages/permission-engine/src/`)

| Module | Responsibility |
| :--- | :--- |
| `policy-engine.ts` | Central `evaluateAgentToolPolicy` entrypoint chaining Safe Mode, Lockdown, Private-Window block, profile match, capability check, `Verb Trust` site rule, envelope bounds, origin firewall, data-flow check, sensitivity classifier, TOCTOU preconditions, and single-use approval consumption. |
| `envelope.ts` | Short-lived `AgentAuthorizationEnvelope` creation, bounds validation (`maxSteps <= 30`, `expiresAt`), and explicit user origin expansion (`expandEnvelopeWithUserApproval`). |
| `origin-policy.ts` | Canonical URL & origin enforcement (`validateAgentUrlAndOrigin`, `validateAgentRedirectTarget`, `evaluateSiteTrustRule`) rejecting credentials-in-URL, trailing dots, punycode without explicit allow, private LAN IPv4/IPv6 ranges, unapproved loopback endpoints, and per-origin trust overrides. |
| `data-flow-policy.ts` | Provenance-aware transfer check (`evaluateDataFlowTransfer`) blocking untrusted page/model-driven cross-origin egress, secret URL query parameters, and unapproved uploads. |
| `capability-registry.ts` | 12 granular short-lived task capabilities (`CAPABILITY_DESCRIPTORS`) and instant revocation checks (`checkGranularCapability`). |
| `sensitivity.ts` | Conservative multi-signal sensitive-field (`password`, `one-time-code`, `cc-`, `hidden`, secret patterns) and consequential-control classifiers + auth/CAPTCHA wall detection. |
| `approvals.ts` | `SingleUseApprovalLedger` binding approvals to `(taskId, profileId, actionType, destinationOrigin, targetIdentity, exactPayload, navigationEpoch, observationGen, payloadSha256, approvalNonce, expiresAt)` with meaningful preview formatting (`formatActionPreviewSummary`). |
| `emergency-lockdown.ts` | `VerbSentinelMonitor` tracking repeated denials, stale refs, replay attempts, and worker crashes with automatic pause, capability revocation, or lockdown responses. |
| `security-events.ts` | Redacted `SecurityAuditEvent` builder (`buildRedactedSecurityAuditEvent`) + Markdown exporter (`formatSecurityAuditMarkdown`). |
