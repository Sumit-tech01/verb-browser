# Website & Media Compatibility Findings — Verb. Browser

**Test Date:** 2026-12-16  
**Environment:** Electron `45.7.0` / Chromium `156.0.8078.129` on `darwin-x64` (Intel MacBook Pro)  
**Test Script:** `tests/compatibility/compat-probe.mjs`

---

## 1. Media, Codec, & Web Platform Matrix (Observed)

| Capability | Observed Probe Result (`darwin-x64`) | Notes & Limitations |
| :--- | :--- | :--- |
| **HTML5 H.264 (`video/mp4; codecs="avc1.42E01E"`)** | `canPlayType()` → `"probably"` | Supported on macOS `darwin-x64` Electron `45.7.0` build (platform/codec path). **Untested on Windows/Linux**, where stock Electron builds may omit proprietary H.264/AAC! |
| **HTML5 VP9 (`video/webm; codecs="vp9"`)** | `canPlayType()` → `"probably"` | Open royalty-free codec bundled in Chromium. |
| **HTML5 AV1 (`video/mp4; codecs="av01.0.04M.08"`)** | `canPlayType()` → `"probably"` | Open royalty-free codec bundled in Chromium. |
| **HTML5 AAC (`audio/mp4; codecs="mp4a.40.2"`)** | `canPlayType()` → `"probably"` | Same cross-platform caveat as H.264; **untested on Windows/Linux**. |
| **HTML5 Opus / MP3** | `canPlayType()` → `"probably"` | Supported cleanly. |
| **YouTube Homepage & Video Element** | Rendered (`title: "YouTube"`, `videoElements: 1`) | Initial load emits `ERR_ABORTED (-3)` during `?themeRefresh=1` redirect; handled cleanly by `shouldIgnoreLoadError(-3)`. Active multi-minute video playback & DRM streams not benchmarked here. |
| **Widevine DRM (Netflix, Prime Video, etc.)** | **Unsupported** | Stock Electron omits Widevine CDM and requires a Google Widevine license agreement + Castlabs ECS; Verb does **not** bundle proprietary DRM modules. |
| **WebRTC (`RTCPeerConnection` & `getUserMedia`)** | `hasWebRTC: true`, `hasMediaDevices: true`, `hasAudioContext: true` | APIs present; live mic/camera calls trigger `@verb/session-manager` explicit user permission banner (`Allow` / `Deny`). |
| **Built-in PDF Viewer** | `contentType: "application/pdf"` loaded (`plugins: true`) | Loaded without forcing download when `plugins: true` is enabled on `WebContentsView`. Chromium renders PDF inside an internal OOPIF/Shadow plugin frame (`body.innerHTML` empty from page JS). |
| **File Downloads (`will-download`)** | **PASS** (`verb-compat-test.txt`, `26` bytes, `state: "completed"`) | Tracked in `SessionManager` and surfaced in Verb Settings → Recent Downloads. |

---

## 2. Electron Engine Quirks Identified in Phase 0–1
1. **Hidden `WebContentsView` Input Caveat:** Background/hidden views (`show: false` or detached from `contentView`) do not reliably process CDP `mouseWheel` or DOM click hit-testing. Phase 1 keeps background tabs throttled (`backgroundThrottling: true`) and does not perform autonomous background-tab clicks.
2. **Client-Side Redirect `ERR_ABORTED (-3)`:** Sites such as YouTube abort initial navigation mid-flight when setting cookies (`?themeRefresh=1`). `BrowserViewHost` ignores `-3` while displaying clear error screens for all genuine failures (e.g., `ERR_UNSAFE_PORT -312`, `ERR_NAME_NOT_RESOLVED -105`, `ERR_CONNECTION_REFUSED -102`).
3. **macOS SharedImage Mailbox Log Noise:** Electron `45.7.0` logged Chromium `SharedImageManager::ProduceOverlay` warnings to stderr during headless/rapid view teardown in `compat-probe.mjs`; non-fatal to rendering.
