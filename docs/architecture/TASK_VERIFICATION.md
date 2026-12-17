# Task Verification & Verb Proof Receipts

**Version:** 0.5 (Phase 5)  
**Date:** 2026-12-17  
**Package:** `@verb/task-verification` (`packages/task-verification/src/{verifier.ts,proof.ts}`)

---

## 1. Independent Verification (`Verb Verify`)

`finishTask` is strictly a proposal. Before marking a task `completed`, `evaluateTaskVerification` evaluates `AgentVerificationPredicate[]` deterministically against observed state:

- `url_contains` / `url_origin_in`: checks active/observed URL against expected destination.
- `title_contains`: checks observed page title.
- `text_present`: verifies substring presence in grounded `extractedItems` or current observation excerpt.
- `element_present`: checks observed interactive accessibility elements.
- `min_sources_collected`: verifies at least `N` distinct non-empty extracted sources.
- `form_prepared_not_submitted`: verifies non-sensitive `typeText` occurred without unapproved `submit` click execution.
- `approval_gate_triggered`: verifies a `require_approval` boundary paused cleanly and logged `AgentApprovalRequest`.

When required predicates fail (`0` passed required checks → `failed`; partial outcomes/limits → `partially_completed`), `AutopilotService` **refuses** to mark the task `completed`.

---

## 2. Verifiable `Verb Proof` Receipts

`buildProofReceipt` persists and exposes structured receipts containing:
- `receiptId`, `taskId`, `profileId`, `objective`, `startedAt`, `endedAt`, `finalStatus`
- `completedObjectives`, `unresolvedObjectives`, `websitesVisited`
- Redacted `actions` log (`stepNumber`, `toolName`, `status`, `policyDecision`, `origin`, `evidenceSummary`)
- `verificationResults`, `sourceReferences` (grounded URL + redacted excerpt), `approvalRecords` (with `payloadSha256`), `recoveryAttempts`, `errors`, and `modelConfig`.
- Exportable locally via `formatProofReceiptJson` and `formatProofReceiptMarkdown`.
