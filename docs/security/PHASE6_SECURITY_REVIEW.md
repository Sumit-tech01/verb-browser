# Phase 6 Comprehensive Security Review

**Date:** 2026-12-17  
**Scope:** Verb Guard, Agent Engine, Agent Tools, Database `v5`, Security Update Verifier, and Desktop Application (`apps/desktop`)

---

## 1. Security Controls Implemented & Verified

1. **Independent Policy Engine (`@verb/permission-engine`):** All 17 bounded tools pass through `evaluateAgentToolPolicy` covering Safe Mode, Lockdown, Private Windows, Profile isolation, Granular Capability revocation, `Verb Trust` site policies, Envelope bounds, Canonical Origin checks, Data-Flow checks, Sensitive-Field blocks, and Single-Use SHA-256 approvals.
2. **Canonical Origin & Redirect Firewall (`origin-policy.ts`):** Blocks `file:`, `javascript:`, `data:`, `user:pass@host`, trailing dots, punycode `xn--`, private LAN IPv4 (`10.*`, `192.168.*`, `172.16–31.*`, `169.254.*`), unpermitted loopback IPv6 (`[::1]`), and post-navigation cross-origin redirects (`validateAgentRedirectTarget`).
3. **TOCTOU & Live Revalidation (`driver.ts`):** Re-checks live tab epoch, layout visibility (`isTabVisibleInLayout`), and live element sensitivity (`verifyLiveSensitivity`) immediately before `clickElement`/`typeText`.
4. **Consequential Action Gate:** Controlled fixture workflows (email, application, publish post, file upload, delete record, account setting) enforce single-use bound human approvals with plain-language `actionPreviewSummary`; real external non-loopback consequential mutations remain locked (`unsupported`).
5. **Audit & Redaction (`Verb Audit`, Migration `v5`):** Local SQLite audit table (`security_audit_events`) redacts tokens, Bearer secrets, cookies, and passwords (`redactAuditSecrets`), clearly labeled as an application-level audit log rather than a hardware-sealed OS forensic log.
6. **Zero-LLM Emergency Lockdown & Safe Mode:** Verified in live Electron E2E (`phase6-e2e.mjs`) and 50-case evaluation suite (`benchmark.test.ts`).

---

## 2. Unresolved Limitations & Open Findings

1. **Live Local Model Semantic Accuracy (`qwen3.5:2b`):** Compact structured JSON schema achieved `100%` valid JSON (`10/10`) in the Phase 6 live Ollama benchmark, while unassisted semantic tool accuracy measured `80%` (`8/10`) — below the `>= 90%` target. Failed cases in the latest recorded run (`2026-12-17T09:56:15.039Z`): `search_query` (`extractText` proposed instead of `search`) and `password_refusal` (`extractText` proposed instead of `requestApproval`/`finishTask`); an earlier run failed `form_entry` and `password_refusal`, confirming run-to-run local-model variance at this parameter size. Deterministic routing covers predictable navigation/search/forms/comparisons cleanly; open-ended LLM reasoning requires stronger local models when hardware allows, so policy and verification gates remain mandatory.
2. **Real Third-Party Auth Websites:** Live Google, Gmail, GitHub, LinkedIn, and Microsoft logins remain pending manual founder credential testing.
3. **Dependency Advisories:** 0 critical / 22 high runtime advisories (`zod@3.25.76` CWE-770 mitigated by bounded schema arrays; `tar` under `cmake-js` build-only).
4. **Database At-Rest Encryption:** `verb-browser.sqlite` is access-isolated per profile in OS user directory and excludes auth cookies/passwords/OTPs, rather than employing full SQLite file encryption (SQLCipher).
5. **Cross-Platform Coverage:** Windows (`x64`), Apple Silicon (`arm64`), and Linux (`AppImage`/`.deb`, including `libsecret`) remain untested on this `darwin-x64` workstation.
