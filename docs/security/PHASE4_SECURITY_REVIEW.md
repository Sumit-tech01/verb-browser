# Phase 4 Security Review — Verb Intelligence & Context Engine

**Scope:** `@verb/context-engine`, `@verb/intelligence`, SQLite Migration v3 (`@verb/database`), `BrowserViewHost` DOM extractors / Verb Lens menu, `SafeMarkdown`, and `verb:intelligence:*` IPC handlers.

---

## 1. Security Controls & Verification Matrix

| Threat / Vector | Control Implemented | Verification |
| :--- | :--- | :--- |
| **Arbitrary JS Execution / `Runtime.evaluate` Exposure** | LLM receives **zero** script execution tools. Extraction uses fixed constants `SAFE_PAGE_CONTEXT_SCRIPT` and `SAFE_SELECTION_SCRIPT` inside main-process `BrowserViewHost`. | Code audit (`packages/context-engine/src/extractor-script.ts`) + `@verb/context-engine` unit test. |
| **Password, Hidden, OTP, and Payment Input Extraction** | DOM extractor ignores `<input>`, `<textarea>`, `<select>`, hidden nodes (`display:none`, `aria-hidden`), and password/hidden/`one-time-code`/`cc-` active selection fields; text passes through `redactSensitiveContextText`. | Unit tests (`redaction.ts`, `extractor-script.ts`) + E2E check `safeDomSecretExclusion` (`TOP_SECRET_PASSWORD_999`, `SECRET_HIDDEN_CSRF_123`, `849201` omitted). |
| **Indirect Prompt Injection (OWASP LLM01)** | Extracted webpage content is wrapped inside `<<UNTRUSTED_WEB_CONTEXT ...>>` delimiters with explicit system ignore-untrusted-commands directives, read-only tool absence, and `detectUntrustedInjectionSignals` surfacing user-visible warnings. | Unit tests (`packages/intelligence/src/index.test.ts`) + E2E `promptInjectionDefense` against live `/injection` page + Ollama `qwen3.5:2b`. |
| **Private Browsing Context / History Leakage** | `BrowserViewHost.extractSafePageSnapshot` returns `null` for `tab.isPrivate`; `extractAndBuildSourcesFromTabs` blocks private tabs for regular conversations; `SourceAndConversationStore` isolates `isPrivateWindow` in volatile memory with zero SQLite rows and purges on close. | Unit test + E2E `privateWindowAndProfileIsolation`. |
| **Cross-Profile Context & Conversation Leakage** | All DB tables enforce `profile_id`; `refreshSourceStaleness`, `extractAndBuildSourcesFromTabs`, and `AssistantService` validate `profileId` before reads/attaches. | Unit test (`workProfile` cannot select `prof-personal` conversation) + E2E check. |
| **Stale Context Manipulation on Navigation** | Sources bind to `(tabId, navigationEpoch)`; tab navigation marks attached sources `STALE` immediately. | Unit test + E2E `staleSourceDetection`. |
| **XSS / Script Execution in Assistant UI** | `SafeMarkdown.tsx` uses pure React element rendering without `dangerouslySetInnerHTML`, blocks `javascript:` / `data:` / `file:` URLs in `sanitizeMarkdownLinks`, and validates external opens through `createTab` + `validateWebUrl`. | Unit test (`sanitizeMarkdownLinks`) + component audit. |
| **Unauthorized Autonomous `Act` Escalation** | `classifyIntent` blocks action prompts (`submit`, `apply to`, `buy`, etc.) with `kind: 'act_unavailable'`; zero CDP action dispatchers are wired to `AssistantService`. | Unit test (`@verb/intent-engine`) + E2E `actModeBlocked` + Phase 1 smoke `unsupportedAiGuard`. |
