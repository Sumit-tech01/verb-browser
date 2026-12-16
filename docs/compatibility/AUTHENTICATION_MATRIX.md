# Authentication Compatibility Matrix — Verb. Browser

**Test Date:** 2026-12-16  
**Engine Under Test:** Electron `45.7.0` / Chromium `156.0.8078.129` (`darwin-x64`)  
**User-Agent Policy:** Stock unmodified Electron user-agent (`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.129 Electron/45.7.0 Safari/537.36`). No spoofing or restriction bypassing performed.  
**Test Script:** `tests/compatibility/compat-probe.mjs`

---

## 1. Observed Compatibility Matrix

| Website / Flow | Auth Method | Rendering Result (Observed) | Login Result | Session Persistence | Known Limitations | Required Architectural Changes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Google Accounts** (`https://accounts.google.com/`) | Direct first-party sign-in | **Rendered** (`Sign in - Google Accounts`, `WebLiteSignIn`, 11 inputs incl. email/password) | **Pending** (requires manual founder credentials) | Pending live login | Post-identifier credential submission or 2FA may still be flagged by Google's embedded-browser security checks (`This browser or app may not be secure`) due to `Electron/45.7.0` UA. | Monitor live user testing; if Google blocks sign-in post-identifier, evaluate external OAuth or CEF Chrome-runtime per ADR-001. |
| **Gmail** (`https://mail.google.com/`) | Direct Google sign-in | **Rendered** (`Gmail` sign-in prompt via `accounts.google.com/v3/signin/identifier`) | **Pending** (requires manual founder credentials) | Pending live login | Same Google Account sign-in dependency as above. | Same as Google Accounts. |
| **GitHub** (`https://github.com/login`) | Direct username/password + Passkey | **Rendered** (`Sign in to GitHub · GitHub`, 46 inputs, passkey & password forms) | **Pending** (requires manual founder credentials) | Pending live login | Direct form renders cleanly; **"Continue with Google"** OAuth button was **not** executed and remains high-risk for `403 disallowed_useragent`. | Keep direct username/password & Passkey separate from third-party Google OAuth; evaluate external-browser handoff only if needed. |
| **GitHub / LinkedIn via "Continue with Google"** | Third-party OAuth (`accounts.google.com/o/oauth2/...`) | Login entrypoint visible on host page; OAuth redirect not executed without user credentials | **Pending / High Risk** | Pending | Google OAuth 2.0 explicitly restricts embedded webviews (`Error 403: disallowed_useragent`). | Document third-party Google OAuth limitation honestly; advise email/password or Passkey sign-in where Google blocks OAuth. |
| **LinkedIn** (`https://www.linkedin.com/login`) | Direct email/password | **Rendered** (`LinkedIn Login, Sign in | LinkedIn`, 6 inputs) | **Pending** (requires manual founder credentials) | Pending live login | Anti-bot/CAPTCHA challenges may appear after login submission. | Pause any future automation on CAPTCHA/login gates per `AGENTS.md`. |
| **Microsoft Accounts** (`https://login.microsoftonline.com/`) | Direct Microsoft OAuth2/Entra | **Rendered** (`Sign in to your account`, redirected to `oauth2/v2.0/authorize`, 19 inputs/hidden fields at 1.5s wait) | **Pending** (requires manual founder credentials) | Pending live login | Initial page shows "Trying to sign you in" JS transition before rendering email prompt. | None required for rendering; allow sufficient client hydration wait. |
| **YouTube** (`https://www.youtube.com/`) | Unauthenticated render + Google sign-in link | **Rendered** (`YouTube`, `videoElements: 1`) after initial `ERR_ABORTED (-3)` redirect (`?themeRefresh=1`) | **Pending** (requires manual founder credentials) | Pending live login | First load emits Chromium `-3` (`ERR_ABORTED`) on self-redirect; naive `did-fail-load` handlers falsely show an error screen! | **Fixed in `@verb/browser-core`:** `shouldIgnoreLoadError(-3)` ignores `ERR_ABORTED`. |
| **Ordinary Username/Password Form** (`http://127.0.0.1:<port>/login`) | Standard HTTP POST + `HttpOnly; SameSite=Lax` cookie | **Rendered** cleanly (`Ordinary Auth Test`) | **PASS** (redirected to `Auth Dashboard`) | **PASS** (persisted across `reload()`; isolated from Private partition) | None on standard cookie auth. | Already supported cleanly via `persist:verb-default`. |

---

## 2. Policy & Security Compliance
- **Zero Credential Capture:** No founder passwords, OTPs, or cookies were entered, logged, or stored.
- **Zero Bypassing:** Electron's stock User-Agent was preserved verbatim.
- **Honest Status:** Live third-party account logins remain **Pending manual user participation** and are not marked Passed.
