# Verb Context Engine Architecture (`@verb/context-engine`)

**Version:** 0.4  
**Modules:** `packages/context-engine/src/{redaction.ts,extractor-script.ts,budget.ts}`

---

## 1. Fixed-Purpose Controlled DOM Extraction

Verb **never** exposes `Runtime.evaluate`, DevTools protocol eval, or model-constructed JavaScript to local LLMs. All webpage reading routes through `BrowserViewHost` main-process methods using two immutable application constants in [extractor-script.ts](file:///Users/apple/verb%20browser/packages/context-engine/src/extractor-script.ts):

- `SAFE_PAGE_CONTEXT_SCRIPT`: Extracts `document.title`, `location.href`, active selection, visible `h1–h3` headings, visible `http`/`https` links (`<= 15`), and visible block/leaf text (`h1–h4, p, li, blockquote, pre, td, th`, and leaf `div` elements without child blocks).
- `SAFE_SELECTION_SCRIPT`: Reads `window.getSelection().toString()` up to `12,000` characters for **Verb Lens**.

### Mandatory Exclusions
1. Hidden DOM nodes (`script`, `style`, `noscript`, `template`, `[hidden]`, `[aria-hidden="true"]`, `display: none`, `visibility: hidden`, `opacity: 0`).
2. All `input`, `textarea`, and `select` elements in full-page extraction; active element checks reject `type="password"`, `type="hidden"`, `autocomplete*="one-time-code"`, and `autocomplete*="cc-"` during selection capture.
3. Zero access to `document.cookie`, `localStorage`, `sessionStorage`, `IndexedDB`, or HTTP authorization headers.
4. Private browsing tabs (`tab.isPrivate === true`) and suspended tabs (`tab.isSuspended === true`) return `null` / `''` from `BrowserViewHost.extractSafePageSnapshot` and `extractSelectedText`.

---

## 2. Redaction, Injection Detection & Navigation Staleness

- **Secret Redaction (`redactSensitiveContextText`):** Strips `Bearer <token>`, JWTs, API key prefixes (`sk-`, `ghp_`/`gho_`/etc., `AKIA`), labeled credentials (`password=`, `otp:`, `pin=`, `secret=`), and 13–19 digit payment card patterns before text enters storage or LLM prompts.
- **URL Sanitization (`buildBoundedContextSource`):** Strips query secrets/fragments via `sanitizeHistoryUrl` and rejects non-`http`/`https` schemes in metadata links.
- **Epoch & Profile Staleness (`refreshSourceStaleness`):** Every `ContextSourceRecord` binds to `(profileId, tabId, navigationEpoch)`. Navigating the tab increments `navigationEpoch`, immediately flagging the source `stale: true` with `"Tab navigated since extraction; refresh context before relying on it."`; closing the tab, switching profiles, or encountering a private tab likewise marks/invalidates the source.
- **Token Budgeting (`allocateMultiSourceBudget` & `planConversationBudget`):** Distributes remaining prompt budget proportionally across active non-stale sources while reserving output tokens and keeping the user's latest prompt and recent conversation tail intact.
