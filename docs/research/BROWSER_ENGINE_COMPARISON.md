# Browser Engine Comparison — Verb. Browser

**Research Date:** 2026-12-16  
**Author:** Verb Engineering Team (Phase 0)  

---

## 1. Evaluated Foundations

Verb requires:
1. Full modern web rendering (HTML5, CSS, WebGL, WebRTC, video playback, persistent cookies/sessions).
2. Strict process isolation & sandboxing between application UI and untrusted websites.
3. Programmatic accessibility-tree & DOM observation for bounded agent execution.
4. Proprietary closed-source compatibility (MIT/BSD-friendly) and ₹0 build infrastructure.
5. Cross-platform builds (Windows x64, macOS Intel, macOS Apple Silicon, Linux x64).

### Candidate Comparison Matrix (Verified Findings)

| Criterion | Electron (`WebContentsView`) | Custom Chromium Fork | Chromium Embedded Framework (CEF) | Qt WebEngine |
| :--- | :--- | :--- | :--- | :--- |
| **Engine** | Upstream Chromium + Node.js | Upstream Chromium (modified C++) | Upstream Chromium (C/C++ wrapper) | Chromium wrapped in Qt (C++/QML) |
| **License** | **MIT** (Chromium components retain BSD/MIT/LGPL notices) | **BSD-3-Clause** (+ Chromium third-party licenses) | **BSD-3-Clause** (+ Chromium third-party licenses) | **LGPLv3 / GPLv3 / Commercial** |
| **Proprietary Source Compatibility** | **Excellent** — simple attribution | **Excellent** — simple attribution | **Excellent** — simple attribution | **Complex** under LGPLv3 (mandatory dynamic linking + user relinking materials + no device locking) |
| **Build Hardware Requirements** | 1–5 GB disk, 4–8 GB RAM, builds in seconds–minutes | **100–200 GB+ NVMe disk, 16 GB min / 32–64 GB RAM**, 1–8+ hours per build | Heavy if compiling CEF/Chromium from source; prebuilt Spotify CDN binaries exist | Moderate-to-heavy if building Qt from source; large runtime SDK |
| **Maintenance Burden** | **Low** — npm version bump gets Chromium security patches | **Prohibitive for 1 dev / ₹0 CI** — merging upstream every 4 weeks; exceeds GitHub Actions free tier | **High** — manual C++ multi-process IPC, custom tab/UI layer in C++ or web overlay | **Medium-High** — C++/Qt binding maintenance + LGPL compliance |
| **UI Development Velocity** | **High** — React + TypeScript + Tailwind | Low (C++ Views / Aura / WebUI) | Low–Medium (C++ host + HTML overlay) | Medium (Qt Quick / QML or Widgets) |
| **Automation Integration** | Built-in `webContents.debugger` (CDP `1.3`) without exposing TCP port | Native C++ Blink/DevTools hooks | CEF DevTools protocol / C++ DOM visitors | QWebEngineScript / DevTools TCP port |
| **Google Sign-In / OAuth** | **Restricted (`403 disallowed_useragent`)** in embedded `WebContentsView` for Google OAuth flows | **Allowed** if built as a full Chromium browser binary meeting Google's browser criteria (though Google Sync APIs are restricted) | **Restricted (`403 disallowed_useragent`)** by Google OAuth policy | **Restricted (`403 disallowed_useragent`)** by Google OAuth policy |
| **Widevine DRM** | Requires Castlabs ECS fork + Widevine agreement (not in stock Electron) | Requires Google Widevine license agreement | Requires Google Widevine license agreement | Requires Widevine binary + license |

**Sources (Accessed 2026-12-16):**
- Chromium build requirements: `chromium.org` build docs, Yacine Sellami Chromium build benchmarks, `dev.to` Chromium build guides.
- Electron security, `WebContentsView`, and `webContents.debugger`: `electronjs.org` official documentation.
- CEF & Qt WebEngine licensing: Qt licensing docs (`qt.io`), LGPLv3 compliance analyses (`invisto.be`), Electron/CEF comparisons.
- Google OAuth embedded browser restriction: Google OAuth 2.0 policy (`disallowed_useragent`) & Electron community reports.

---

## 2. Automation Approach Evaluation

| Method | How It Works | Strengths | Weaknesses | Verdict for Verb |
| :--- | :--- | :--- | :--- | :--- |
| **Accessibility Tree (`Accessibility.getFullAXTree` via CDP)** | Queries Chromium's semantic AX tree via `webContents.debugger` | Token-efficient, resilient to CSS layout shifts, exposes roles/names/states, maps via `backendDOMNodeId` | Some custom `div` widgets lack ARIA roles (need DOM fallback) | **Primary observation channel** |
| **Bounded DOM Observation** | Inspects visible interactive elements (`a`, `button`, `input`, `select`) with bounding boxes | Catches non-ARIA clickable elements; detects sensitive `input[type="password"]` fields | Larger payload; vulnerable to hidden-DOM prompt injection if unfiltered | **Secondary fallback + sensitive field detector** |
| **Screenshot-Based (VLM)** | Captures viewport PNG and feeds to Vision-Language Model | Understands visual layout, charts, canvas | High latency & VRAM/RAM cost on local 2B–4B models; cannot run reliably on CPU-only laptops | **Optional Tier 3 enhancement only** |
| **Playwright** | External CDP automation driver over WebSocket/pipe | Great for **automated testing** | Requires exposing CDP debugging transport; overkill/risky for in-process agent runtime | **Use for automated test suites, not runtime agent** |

---

## 3. Decision & Recommendation (ADR-001 Input)

### Engineering Assessment
- **Building a Chromium fork from source is NOT feasible in Phase 0–1** under the founder's current hardware (16 GB RAM, 124 GB free disk on Intel MacBook Pro — which is right at the bare minimum and risks OOM/disk exhaustion during Chromium linking) and ₹0 CI budget (GitHub Free private repo provides ~1,200 Windows / ~190 macOS minutes/month, nowhere near enough for multi-hour Chromium C++ compiles).
- **Qt WebEngine** introduces LGPLv3 dynamic-linking and relinking obligations unsuitable for rapid proprietary TypeScript/React iteration.
- **CEF** requires maintaining a full C++ browser host without providing a clear advantage over Electron until/unless Google OAuth compatibility becomes a hard blocker requiring Chromium-level binary identity.
- **Electron (`WebContentsView`)** is the strongest Phase 0–1 foundation: MIT-licensed, rapid TypeScript/React UI iteration, native `webContents.debugger` CDP access with no open TCP port, OS-level renderer sandboxing, and native `electron-builder` packaging.

### Critical Limitation Documented Honestly
- **Google OAuth (`accounts.google.com`) inside `WebContentsView`:** Electron apps frequently encounter Google's `Error 403: disallowed_useragent` when attempting Google Sign-In directly inside embedded `WebContentsView` instances. Standard workaround for app-level OAuth (opening system browser via `shell.openExternal`) does not log the user into a website *inside* Verb's `WebContentsView` session.
- **Mitigation Strategy:**
  1. Test real authentication compatibility explicitly in Phase 0/1 (without fake auth tests or policy bypasses).
  2. Support standard email/password, passkeys/GitHub/SSO providers that permit Chromium `WebContentsView`, and document Google OAuth webview restrictions transparently.
  3. If full Google Account sign-in inside browser tabs becomes an absolute P0 requirement in later phases, evaluate whether a minimal Chromium-shell / CEF Chrome-runtime (`--use-alloy-style` vs Chrome runtime) or external-profile import resolves it legally and technically without violating Google policies.
