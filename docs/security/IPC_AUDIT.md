# Electron & IPC Security Audit — Verb Desktop

**Date:** 2026-12-17  
**Audited Files:** `apps/desktop/src/main/{index.ts,browser-controller.ts,autopilot-host.ts}`, `apps/desktop/src/preload/index.ts`, `packages/security/src/index.ts`

---

## 1. Electron Renderer & WebContentsView Baseline

- **Trusted Shell (`BrowserWindow`):** `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`, `webSecurity: true`, preload `apps/desktop/out/preload/index.js` exposing solely `window.verbBrowser` via `contextBridge.exposeInMainWorld`.
- **Untrusted Website Tabs (`WebContentsView`):** Separate partition per profile (`persist:verb-profile-*` / ephemeral `verb-private-*`), zero preload API, `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`, `webSecurity: true`. Confirmed `window.verbBrowser === undefined` and `require === undefined` inside live `WebContentsView` (`desktop-smoke.mjs`).
- **Remote Debugging:** Zero public `--remote-debugging-port` flags in production desktop runtime; CDP attaches internally via `webContents.debugger` inside Main only.

---

## 2. IPC Sender & Schema Audit

Every `ipcMain.handle(...)` route calls `resolveTrustedController(event)` which checks `isTrustedChromeSender(...)` (`senderId === ctrl.win.webContents.id`, `isMainFrame === true`, and trusted origin `file://` or dev loopback `http://127.0.0.1` / `http://localhost`):

- **Window, Tabs, Split View & Reader:** `verb:state:get`, `verb:tab:*`, `verb:nav:*`, `verb:intent:submit`, `verb:split:*`, `verb:reader:*` — Zod-validated (`CreateTabInputSchema`, `NavigateInputSchema`, `SplitRatioSchema`, etc.); `will-navigate` and `validateWebUrl` block `file://`, `javascript:`, `data:`, `vbscript:`.
- **Persistence & Files:** `verb:history:*`, `verb:bookmarks:*`, `verb:downloads:*`, `verb:profiles:*`, `verb:workspaces:*`, `verb:privacy:*` — Zod-validated, profile-scoped SQLite queries (`VerbDatabase`), `sanitizeUntrustedFilename` against path traversal.
- **Local AI & Intelligence:** `verb:pulse:*`, `verb:intelligence:*` — Private Windows reject settings/diagnostics (`isPrivateWindow` guards); Safe Mode blocks every AI inference and webpage-extraction route while normal browsing remains operational: `verb:pulse:model-load`, `verb:pulse:diag-start`, `verb:intelligence:send`, `verb:intelligence:regenerate`, `verb:intelligence:attach-tabs`, `verb:intelligence:attach-selection`, `verb:intelligence:source-refresh`, and `verb:intelligence:lens`. These gates are asserted live in `tests/end-to-end/phase6-e2e.mjs` (`safeModeApiGates`, five representative routes exercised).
- **Autopilot & Verb Guard (`Phase 5–6`):** `verb:autopilot:*` & `verb:guard:*` — Zod-validated (`AutopilotStartTaskSchema`, `AutopilotApprovalDecisionSchema`, `GuardSetSitePolicySchema`, `GuardVerifyManifestSchema`, etc.); zero generic eval or shell IPC channels exist.
