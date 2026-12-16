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
- **Google OAuth (`accounts.google.com`):** Embedded webviews trigger Google's `403 disallowed_useragent` check. Verb will document this honestly, test real compatibility, never bypass security policies, and keep the `browser-core` abstraction clean so a Chromium/CEF-chrome-runtime backend remains swappable if needed in later phases.
- **Codecs/DRM:** Stock Electron excludes H.264/AAC and Widevine DRM.
- **Bundle & Memory Overhead:** ~150–250 MB installer baseline and higher baseline RAM than pure C++ shells, mitigated via automatic tab suspension.
