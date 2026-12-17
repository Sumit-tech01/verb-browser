# Task Authorization & Verb Guard Policy

**Version:** 0.5 (Phase 5)  
**Date:** 2026-12-17  
**Package:** `@verb/permission-engine` (`packages/permission-engine/src/{envelope.ts,sensitivity.ts,approvals.ts,policy-engine.ts}`)

---

## 1. Immutable Task Authorization Envelope

Each Autopilot task initializes an `AgentAuthorizationEnvelope` containing:
- `taskId`, `profileId`, `workspaceId`, `objective`
- `permittedOrigins` (normalized origin allowlist), `permittedTools`, `permittedDataSources`, `allowedCategories`
- `maxSteps` (bounded <=30), `maxDurationMs`, `maxRetries`
- `authorizedTabIds`, `createdAt`, `expiresAt`, `cancelled`

Models cannot modify the envelope; origin expansion (`expandEnvelopeWithUserApproval`) requires explicit user plan review or approval.

---

## 2. Independent Policy Outcomes

`evaluateAgentToolPolicy` returns one of five independent outcomes:
1. `allow`: action satisfies profile, private-window exclusion, origin boundary, epoch validity, and non-sensitive criteria.
2. `deny`: out-of-bounds origin, disallowed protocol (`file://`, `javascript:`, etc.), stale `navigationEpoch`/`observationGen`, private-window invocation, or cancelled state.
3. `require_approval`: consequential submit/send/post/delete/payment/upload control on an approved Phase 5 fixture origin.
4. `require_manual_takeover`: `typeText` targeting sensitive fields (`password`, `one-time-code`, `cc-number`/`cvv`, hidden secret inputs) or observed authentication/CAPTCHA walls.
5. `unsupported`: real external non-loopback consequential interactions blocked safely in Phase 5 pending Phase 6 Guard review.

---

## 3. Single-Use SHA-256 Approval Binding

`SingleUseApprovalLedger` binds every approval to:
`(taskId, actionType, destinationOrigin, targetIdentity, exactPayload, navigationEpoch, payloadSha256, expiresAt, approvalId)`
- Approvals are strictly single-use (`consumed` immediately upon execution).
- Any change to `navigationEpoch`, `destinationOrigin`, `targetIdentity`, or `exactPayload` fails `consumeApproval` verification (`invalidated`).
