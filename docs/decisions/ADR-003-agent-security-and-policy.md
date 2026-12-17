# ADR-003: Agent Security & Policy Architecture (CaMeL-Inspired `Verb Guard`)

- **Status:** Accepted (Phase 0 Baseline; Implemented in Phase 5 Packages `@verb/permission-engine`, `@verb/agent-tools`, `@verb/task-verification`, `@verb/agent-engine`)
- **Date:** 2026-12-17

## Context
Browser agents reading untrusted webpages inside authenticated browser sessions are vulnerable to indirect prompt injection (OWASP LLM01), stale-element clicks, and accidental submission of sensitive data.

## Decision
1. **No Arbitrary JS Tool:** Never expose `Runtime.evaluate` or raw terminal/filesystem access to the LLM. Expose only Zod-validated typed tools over CDP `Accessibility.getFullAXTree` + bounded DOM metadata.
2. **Epoch-Bound Element Refs:** Bind interactive references to `(tabId, navigationEpoch, backendDOMNodeId)` and reject stale references.
3. **Independent Deterministic Policy Engine:** The LLM proposes actions; `permission-engine` authorizes or blocks them independently of prompt wording.
4. **Password/OTP Hard Block & Bound Approvals:** Block `typeText` on password/OTP/payment fields; require exact-payload human approval `(actionType, origin, payloadSha256)` for consequential actions.
5. **Independent Verification:** `Verb Proof` never marks a task completed solely from an LLM assertion; it records DOM/AX verification evidence.

## Consequences
- Slight UX friction on consequential actions (explicit approval modal), which is an intentional safety property.
