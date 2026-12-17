# Data-Flow Security Policy — Verb Browser

**Version:** 0.6  
**Date:** 2026-12-17  
**Implementation:** `packages/permission-engine/src/data-flow-policy.ts`, `packages/context-engine/`, `packages/security/src/index.ts`

---

## 1. Tracked Provenance Sources

Every piece of data entering `Verb Intent`, `Verb Intelligence`, or `Verb Autopilot` is classified by origin provenance (`DataProvenanceSource`):
- `user_instruction` (explicit command/objective typed by the user)
- `public_web` (untrusted public webpage text / accessibility nodes)
- `account_page` (logged-in account page restricted by `Verb Trust` `grantAccountAccess`)
- `user_file` (explicitly chosen local file)
- `browser_metadata` / `settings` / `other_tab`
- `model_output` (structured or prose output from local AI — **zero authority**)

---

## 2. Enforced Boundaries

1. **Untrusted Data Cannot Authorize Transfers:** `evaluateDataFlowTransfer` rejects `public_web` or `model_output` attempts to navigate to or exfiltrate across origins outside `envelope.permittedOrigins`.
2. **Account-to-External Guard:** Data sourced from `account_page` or `other_tab` cannot flow to unpermitted cross-origin destinations.
3. **Secret Query Parameter Blocking:** Agent navigations or links carrying sensitive URL query keys (`token=`, `access_token=`, `password=`, `secret=`, `otp=`, `cvv=`, `session=`) are blocked before navigation.
4. **Post-Navigation Redirect Validation:** `BoundedToolExecutor` checks `validateAgentRedirectTarget` immediately after `navigate` finishes loading to block server `302` or JS redirects into unpermitted origins.
5. **Upload & Download Constraints:** `file_upload` is tagged `critical_consequential` (`require_approval`), `evaluateDataFlowTransfer` blocks uploads without `userExplicitlyAuthorizedUpload`, and browser downloads never auto-execute.

---

## 3. Honest Limitations

- Chromium webpages themselves remain able to issue normal standard web requests (XHR/Fetch/Beacon) dictated by their own webpage scripts within Chromium's Same-Origin / CORS rules; Verb restricts **autonomous agent transfers, navigations, extractions, and form entries**, not normal browser page JS networking inside manual browsing.
