# Session Restoration & Crash Recovery

**Related code:** [database.ts](file:///Users/apple/verb%20browser/packages/database/src/database.ts), [browser-controller.ts](file:///Users/apple/verb%20browser/apps/desktop/src/main/browser-controller.ts), [browser-core/src/index.ts](file:///Users/apple/verb%20browser/packages/browser-core/src/index.ts), [tab-manager/src/index.ts](file:///Users/apple/verb%20browser/packages/tab-manager/src/index.ts).

---

## 1. Persisted State vs. Excluded State

Regular windows (`isPrivateWindow === false`) persist debounced snapshots (every `1200ms` after tab/navigation/resize/move changes) and synchronous snapshots on `win.on('close')`:

- **Persisted per profile (`browser_sessions`):** window bounds (`x`, `y`, `width`, `height`), `active_workspace_id`, clean-shutdown flag (`shutdown_clean`), and safe split layout descriptor.
- **Persisted per workspace (`workspace_tabs` & `saved_tab_groups`):** tab order, validated URL (`validateWebUrl`), page title, favicon URL, pinned state, group assignment, collapsed group state, zoom factor, and active tab marker.
- **Explicitly excluded:** Private windows, unvalidated non-web schemes (`javascript:`, `file:`, `data:`), form body inputs / POST payloads, passwords/OTPs, and raw authentication tokens stripped by `sanitizeHistoryUrl`.

---

## 2. Clean Restart vs. Unclean Crash Detection

1. While a regular window is running, `browser_sessions.shutdown_clean` is maintained as `0`.
2. On normal window closure (`win.on('close')`), `persistSessionNow(true)` writes `shutdown_clean = 1`.
3. On subsequent launch:
   - **Normal startup (`shutdown_clean === 1`):** Applies `privacy.startupBehavior` (`'restore'` restores the saved active workspace tabs; `'newtab'` opens a clean New Tab; `'urls'` opens configured startup URLs).
   - **Unclean shutdown (`shutdown_clean === 0` with saved workspace tabs):** Sets `crashRecoveryAvailable = true` and opens a safe New Tab with an explicit **Crash Recovery banner** (*Restore previous session* / *Dismiss*) so Verb never blindly replays form submissions or problematic pages without user consent. While `crashRecoveryAvailable` is `true`, background debounced saves are paused until the user restores or dismisses the prompt.

---

## 3. Lazy Tab Restoration & Safe Suspension

- During session or workspace restore (`restoreWorkspaceFromDb(..., lazyBackgroundTabs = true)`), only the active tab and pinned tabs immediately instantiate live Chromium `WebContentsView` processes.
- Inactive regular background tabs are registered in `TabManager` with `suspended: true` (`discarded` placeholder state preserving title, favicon, URL, group, pin, and zoom) and wake on demand (`viewHost.wakeTabIfSuspended`) when switched into view.
- Automatic background tab sleep (`runTabSleepPass`, configured via `privacy.tabSleepMinutes`) delegates to `suspendEligibleIdleTabs`, which **never** discards:
  - active tabs,
  - pinned tabs,
  - tabs currently playing audio (`audible: true`),
  - split-view visible panes,
  - origins with active downloads (`activeDownloadOrigins`), or
  - `agentLocked` tabs (reserved for Phase 5 agent stability).
