# ADR-001: Browser Engine Selection — Electron (`WebContentsView`)

- **Status:** Accepted (Phase 0 Baseline — Re-evaluate if Google OAuth blocks critical workflows)
- **Date:** 2026-12-16
- **Deciders:** Verb Engineering Team & Founder

## Context
Verb requires a real Chromium-class web engine supporting multiple tabs, persistent sessions, process sandboxing, programmatic AX/DOM inspection, proprietary closed-source distribution, and ₹0 build infrastructure across Windows, macOS (Intel & Apple Silicon), and Linux.

## Options Evaluated
1. **Electron (`WebContentsView` + `webContents.debugger`)** — MIT License.
2. **Custom Chromium Fork** — BSD-3-Clause, built from source.
3. **Chromium Embedded Framework (CEF)** — BSD-3-Clause, C++ host.
4. **Qt WebEngine** — LGPLv3 / Commercial.

## Decision
Select **Electron using `WebContentsView`** for Phases 0–2+.

## Rationale
- **License:** MIT license cleanly allows proprietary closed-source app code with standard third-party notices. (Avoids Qt WebEngine LGPLv3 dynamic relinking & anti-tivoization obligations.)
- **Zero-Cost Build Feasibility:** Builds in seconds-to-minutes on standard laptops and fits within GitHub Actions free CI limits, whereas a custom Chromium fork requires 100–200 GB+ NVMe disk, 16–64 GB RAM, 1–8+ hours per compile, and continuous 4-week upstream security merges.
- **Velocity & Isolation:** `WebContentsView` separates browser chrome UI from untrusted websites with native OS sandboxing and exposes CDP `1.3` internally via `webContents.debugger` without opening a TCP debugging port.

## Consequences & Known Risks
- **Google OAuth (`accounts.google.com`):** Phase 1 live probe (`tests/compatibility/compat-probe.mjs`) confirmed direct `https://accounts.google.com/` and `https://mail.google.com/` render the `WebLiteSignIn` identifier form in Electron `45.7.0` (`Chromium 156.0.8078.129`), while third-party `"Continue with Google"` OAuth and post-identifier verification remain at risk of Google's `403 disallowed_useragent` / embedded-browser check. Verb documents this honestly, preserves stock User-Agent strings, and keeps `@verb/browser-core` cleanly decoupled.
- **Client Redirect Aborts (`ERR_ABORTED -3`):** Phase 1 live probe observed YouTube emitting `did-fail-load` (`-3`) during initial `?themeRefresh=1` self-redirect; `@verb/browser-core` ignores `-3` while surfacing all genuine load errors.
- **Codecs/DRM:** On macOS `darwin-x64`, `HTMLMediaElement.canPlayType()` reported `"probably"` for H.264, VP9, AV1, AAC, Opus, and MP3; Windows/Linux H.264/AAC availability remains untested, and Widevine DRM is absent in stock Electron.
- **Bundle & Memory Overhead:** Observed Phase 1 baseline is `298.6 MB` idle (`4` processes) and `909.5 MB` at 10 tabs, dropping cleanly to `400.6 MB` (`5` processes) when 9 tabs close.
