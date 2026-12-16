# Security & Privacy Research — Verb. Browser

**Research Date:** 2026-12-16  
**Author:** Verb Engineering Team (Phase 0)  

---

## 1. Threat Surface of a Local-First Agentic Browser

An agentic browser merges two high-risk domains:
1. **Desktop Electron Shell** (Chromium renderer + Node.js main process + OS credentials/files).
2. **Autonomous Web Agent** (LLM reading untrusted third-party websites while holding authenticated user sessions).

---

## 2. Electron Security Hardening (Verified Baseline)

From Electron's official security guidelines (accessed 2026-12-16):
1. **`nodeIntegration: false`**, **`contextIsolation: true`**, **`sandbox: true`** on **all** renderers—both `WebContentsView` web pages and trusted browser chrome UI.
2. **Strict IPC Sender Validation:** Every `ipcMain.handle` / `ipcMain.on` listener validates `event.senderFrame.url` and origin so untrusted webviews can never call privileged browser/agent IPC channels.
3. **No Remote Debugging TCP Port:** Never launch production Verb with `--remote-debugging-port`. Internal CDP automation uses `webContents.debugger` exclusively inside the Main process.
4. **Navigation & Popup Containment:** Intercept `will-navigate` and `setWindowOpenHandler` on every `WebContentsView` to block dangerous protocols (`file://`, `javascript:`, `data:` top-level, unknown OS URI schemes).
5. **Content Security Policy (CSP):** Trusted UI pages enforce `default-src 'self'; script-src 'self'; object-src 'none'`.

---

## 3. Prompt Injection & Agent Security (Verified Research)

### Verified Findings
- **OWASP LLM01 (Prompt Injection / Indirect Prompt Injection):** LLMs process instructions and untrusted webpage content in the same token stream. Hidden text, aria-labels, HTML comments, or form placeholders can instruct an agent to exfiltrate data or submit unintended forms (Source: OWASP Agentic Security / LLM Top 10, accessed 2026-12-16).
- **CaMeL (*Defeating Prompt Injections by Design*, Google DeepMind, arXiv:2503.18813):** Demonstrates that system-prompt wording alone cannot defend against prompt injection. Security requires **data provenance tracking** and an **independent capability/policy engine** separating untrusted webpage content (quarantined) from authorized tool calls (Source: CaMeL paper & OWASP Agentic guidance, accessed 2026-12-16).

### Verb Security Architecture Derived From Research
1. **Untrusted Data Boundary:** All DOM/AX tree observations and extracted text are tagged `source: untrusted_web_content` and wrapped in structured data delimiters before entering LLM context.
2. **Independent Policy Engine (`permission-engine`):** The LLM only *proposes* a typed tool call. Deterministic TypeScript policy code checks:
   - Is the tool in the allowlist?
   - Does the target `elementRef` belong to the current verified navigation epoch and non-password field?
   - Is the destination domain permitted for the active task?
   - Does the action cross a consequential boundary?
3. **Exact-Payload Human Approval (`Verb Guard`):** Actions such as sending emails/messages, posting publicly, submitting forms/job applications, financial transactions, or uploading files require explicit human approval bound to `(actionType, targetOrigin, exactPayloadHash)`. If the target or payload mutates after approval, execution halts and re-requests approval.
4. **Password, OTP & CAPTCHA Boundary:** Typed automation (`typeText`) deterministically blocks `input[type="password"]`, `autocomplete="one-time-code"`, and payment fields. CAPTCHAs and login gates pause the agent for manual user takeover.

---

## 4. Credential & Storage Security (`safeStorage` Limitations)

Verified findings on Electron `safeStorage` across OS platforms (Electron docs / Safeguard.sh, accessed 2026-12-16):
- **macOS Keychain:** Isolates per app via code signature; **critical caveat:** unsigned or changing ad-hoc signatures across updates trigger repeated OS Keychain prompts.
- **Windows DPAPI:** Encrypts per OS *user*, not per app—any process under the same Windows user account can invoke DPAPI decryption.
- **Linux `libsecret`/KWallet:** **Critical vulnerability if keyring daemon is absent**—Chromium silently falls back to `basic_text` (a hardcoded plaintext-equivalent key in Chromium source!). Verb **must** check `safeStorage.getSelectedStorageBackend()` and warn or refuse silent plaintext credential storage if `basic_text` is active.
- **Chromium Session Separation:** Website cookies and auth tokens stay inside Chromium's isolated session partitions (`persist:verb-*` or ephemeral private partitions) and are **never** copied into SQLite AI tables or LLM prompts.

---

## 5. Limitations
- Local malware running with full OS user privileges cannot be defeated by user-space desktop sandboxing alone.
- Complete elimination of LLM misinterpretation on adversarial webpages is an active research problem; Verb mitigates impact via deterministic capability bounds and human-in-the-loop approvals rather than claiming "100% unhackable AI".
