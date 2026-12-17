# Security & Privacy Architecture — Verb.

**Version:** 0.5 (Phase 5 Implemented)  
**Date:** 2026-12-17  
**Status:** Release-Blocking Engineering Baseline  

---

## 1. Security Threat Model

Verb defends against five primary threat classes:
1. **Malicious Webpages Exploiting the Renderer/IPC:** XSS or rogue scripts attempting to reach Node.js or Electron IPC APIs.
2. **Indirect Prompt Injection (OWASP LLM01):** Webpage text, hidden DOM elements, ARIA attributes, or comments attempting to hijack `Verb Autopilot`.
3. **Unauthorized Consequential Actions:** Agents submitting forms, sending messages, deleting data, or purchasing items without bound human consent.
4. **Credential & Session Exposure:** Passwords, OTPs, payment fields, or session cookies leaking into LLM prompts, logs, screenshots, or AI memory.
5. **Supply-Chain & Update Tampering:** Compromised model downloads, dependency vulnerabilities, or forged application update metadata.

---

## 2. Mandatory Electron Security Controls

Every `BrowserWindow` and `WebContentsView` MUST enforce:
- `nodeIntegration: false`
- `contextIsolation: true`
- `sandbox: true`
- `webSecurity: true`
- `allowRunningInsecureContent: false`
- Strict IPC sender validation (`validateIpcSender(event)`) confirming requests originate solely from the trusted app UI frame.
- Zero `--remote-debugging-port` exposure in packaged builds.
- `will-navigate` and `setWindowOpenHandler` blocking dangerous schemes (`file://` from remote origins, `javascript:`, `vbscript:`, unapproved custom protocols).
- Strict `Content-Security-Policy` on trusted UI views.

---

## 3. Agent Policy Engine (`Verb Guard` & `permission-engine`)

1. **Typed Tool Registry Only:** Only explicitly validated schemas (`navigate`, `search`, `observePage`, `listTabs`, `openTab`, `closeTab`, `switchTab`, `clickElement`, `typeText`, `scrollPage`, `extractText`, `extractLinks`, `waitForCondition`, `verifyCondition`, `requestApproval`, `finishTask`, `cancelTask`) exist. Arbitrary `Runtime.evaluate` is **forbidden** as an LLM tool.
2. **Navigation Epoch & Element Ref Binding:** Every observed `elementRef` binds to `(tabId, navigationEpoch, backendDOMNodeId)`. Page navigation invalidates prior references immediately.
3. **Untrusted Data Isolation:** Observed webpage content is delimited and tagged untrusted; it can never grant permissions, widen domain scopes, or bypass approval states.
4. **Sensitive Input Hard Block:** `typeText` inspects element type/attributes via CDP (`DOM.describeNode` / AX properties) and deterministically refuses `password`, `one-time-code`, and credit-card/CVV inputs.
5. **Exact-Payload Consequential Approvals:** Sending messages/emails, public posts, form/job submissions, file uploads, account modifications, deletions, and financial actions pause in `AwaitingApproval` and bind approval to `(actionType, origin, payloadSha256)`. Any mutation invalidates the approval.
6. **Emergency Kill Controls:** Immediate single-action stop for all agent tasks, pause/cancel current task, mute microphone, end voice session, revoke site permission, disable AI, and wipe local AI memory.

---

## 4. Secrets, Privacy & Update Integrity

- **OS Keychain (`safeStorage`):** Check `safeStorage.getSelectedStorageBackend()` before storing secrets. On Linux, if `basic_text` fallback is detected (missing `libsecret`/KWallet), refuse silent insecure storage and notify the user explicitly.
- **Private Browsing Isolation:** Ephemeral Chromium partition (`verb-private-*`); zero writes to `history_entries`, `memory_items`, `embeddings`, or `conversations`.
- **Log Redaction:** Execution logs and `Verb Proof` receipts redact bearer tokens, email/phone patterns where configured, and never capture password field values.
- **Model & Binary Integrity:** Every downloaded GGUF/voice model and release installer must verify against a pinned SHA-256 checksum (and cryptographic signature for app updates before enabling auto-updates).
- **Zero Default Telemetry:** No background analytics or browsing data leaves the machine.

---

## 5. Phase 1 Implemented Security Baseline (`@verb/security`, `@verb/session-manager`, `apps/desktop`)
- All IPC handlers validate sender identity (`isTrustedChromeSender` checking `webContents.id`, `mainFrame`, and trusted origin) and parse inputs with strict Zod schemas from `@verb/shared-types`.
- Autonomous agent execution (`webContents.debugger` / CDP automation) is **disabled** in `apps/desktop` during Phase 1 until Phase 5–6 permission and receipt verification systems are complete.
- `SessionManager` enforces per-partition permissions, auto-denies `usb`/`hid`/`serial`/`midi`/`openExternal`, prompts explicitly for `media`/`geolocation`/`notifications`, and clears ephemeral private session storage/cache on window disposal.

---

## 6. Phase 2 Implemented Controls (`@verb/database`, `@verb/reader-engine`, Privacy Center)
- **Prepared-Statement SQLite Persistence:** `@verb/database` uses parameterized `node:sqlite` queries with Zod validation on every IPC payload, separating profiles via both `profile_id` database partitioning and distinct `persist:verb-profile-*` Chromium sessions.
- **URL Redaction & Untrusted Import Validation:** `sanitizeHistoryUrl` strips fragments and OAuth/secret parameters; `parseBookmarksHtmlPreview` rejects unsafe schemes (`javascript:`, `file:`, `data:`) before import; `sanitizeUntrustedFilename` prevents download path traversal.
- **Sanitized Reader Pipeline:** `@verb/reader-engine` sanitizes extracted `@mozilla/readability` HTML via a strict `sanitize-html` allowlist (`http`/`https` schemes only; `<script>`, `<iframe>`, and inline event attributes stripped).
- **Explicit Crash Recovery & Privacy Guarantees:** Unclean shutdowns (`shutdown_clean = 0`) trigger an explicit New Tab recovery banner instead of blind form replay; Private browsing writes zero rows to `history_entries`, `download_records`, `site_permissions`, or `browser_sessions`. See [Phase 2 Security Review](./PHASE2_SECURITY_REVIEW.md).

---

## 7. Phase 3 Implemented Controls (`@verb/model-manager`, `@verb/ai-runtime`, Verb Pulse)
- **Verified HTTPS Model Downloads:** Only curated Hugging Face HTTPS origins + allowlisted CDN redirect hosts are permitted; partial files require exact `downloadSizeBytes`, 4-byte `GGUF` magic bytes, and full streaming SHA-256 digest verification before atomic installation, with symlink and path-traversal defenses (`lstatSync` + `sanitizeUntrustedFilename`).
- **Process & Endpoint Isolation:** Embedded `node-llama-cpp` inference runs exclusively inside an Electron `UtilityProcess` (`ai-worker.js`) with Zod-validated messaging; `OllamaProvider` blocks non-loopback endpoints (`UNTRUSTED_ENDPOINT`); Private Windows disable AI settings mutations and diagnostic prompts; structured browser action outputs remain strictly `proposalOnly: true`. See [Phase 3 Security Review](./PHASE3_SECURITY_REVIEW.md).

---

## 8. Phase 4 Implemented Controls (`@verb/context-engine`, `@verb/intelligence`, `SafeMarkdown`)
- **Fixed-Purpose DOM Extraction (Zero LLM JS Execution):** Only application-owned constants (`SAFE_PAGE_CONTEXT_SCRIPT`, `SAFE_SELECTION_SCRIPT`) execute in `BrowserViewHost` to collect visible headings, text, and selection—explicitly excluding `password`, `hidden`, `one-time-code`, `cc-` fields, `document.cookie`, `localStorage`, and private/suspended tabs.
- **Untrusted Context Boundaries & Secret Redaction:** Webpage text is sanitized by `redactSensitiveContextText`, wrapped in `<<UNTRUSTED_WEB_CONTEXT ...>>` tags, verified by `detectUntrustedInjectionSignals`, bound to `(profileId, tabId, navigationEpoch)` with instant stale detection on navigation, and validated via `validateSourceCitations` + `sanitizeMarkdownLinks` (`SafeMarkdown` React-only renderer with zero `dangerouslySetInnerHTML`).
- **Read-Only `Act` Gate & Private Volatility:** `Verb Intent` rejects `Act` requests cleanly (`act_unavailable`); Private Window and Ephemeral chats stay strictly in volatile memory with zero SQLite rows. See [Phase 4 Security Review](./PHASE4_SECURITY_REVIEW.md) and [Prompt Injection Tests](./PROMPT_INJECTION_TESTS.md).

---

## 9. Phase 5 Implemented Controls (`@verb/permission-engine`, `@verb/agent-tools`, `@verb/task-verification`, `@verb/agent-engine`)
- **Opaque CDP Grounding (Zero LLM `Runtime.evaluate`):** `@verb/agent-tools` reads visible active-tab AX/DOM trees via Electron `webContents.debugger` (`observePageViaCdp`) and exposes only opaque `refId` tokens (`e1`, ...) bound to `(profileId, tabId, origin, frameId, navigationEpoch, observationGen)`. Live pre-action DOM sensitivity re-verification (`verifyLiveElementSensitivity`) defeats TOCTOU attribute swaps.
- **Independent `Verb Guard` Policy & Single-Use Approvals:** `evaluateAgentToolPolicy` enforces task origin allowlists, hard-blocks password/OTP/card inputs (`require_manual_takeover`), pauses fixture submissions with single-use `(actionType, destinationOrigin, targetIdentity, exactPayload, navigationEpoch, payloadSha256)` tokens, blocks Private Windows, and keeps real external consequential actions `unsupported` until Phase 6 review. See [Phase 5 Threat Model](./PHASE5_THREAT_MODEL.md), [Phase 5 Security Review](./PHASE5_SECURITY_REVIEW.md), and [Agent Prompt-Injection Tests](./AGENT_PROMPT_INJECTION_TESTS.md).
