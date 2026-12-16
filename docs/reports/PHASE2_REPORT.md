# VERB. — Phase 2 Completion Report

**Product:** Verb. (*"The browser that does."*)  
**Founder:** Sumit Jagtap  
**Phase:** Phase 2 — Advanced Browser Experience & Local Persistence  
**Baseline Commit:** `12f9279` (Phase 1)  
**Target Budget:** ₹0 | **Source Model:** Private & Proprietary  

---

## 1. Executive Summary

Phase 2 transforms Verb from the Phase 1 foundation into a persistent, multi-profile traditional desktop browser on macOS Intel (`darwin-x64`) while preserving every Electron sandboxing, process-isolation, and zero-paid-dependency constraint. All browser data—including bookmarks (with nested folders and validated HTML import/export), domain- and date-filterable browsing history, download records, independent profiles, tab workspaces (`Verb Spaces`), crash recovery state, per-site permissions, and settings—now persists locally via Node/Electron's built-in `node:sqlite` (`@verb/database`). Genuine dual-pane Split View (`WebContentsView`), strictly sanitized Reader Mode (`@verb/reader-engine`), idle background tab suspension, Privacy Center controls, and deterministic Phase 2 Tier 1 Intent commands are implemented and verified across unit, security, Phase 0/1 regression, desktop E2E, and packaging suites.

---

## 2. Implemented Features

- **Local SQLite Engine (`@verb/database`):** Versioned schema (`14` tables), transactional migrations with rollback (`rollbackLastMigration`), `PRAGMA quick_check` startup verification, online `VACUUM INTO` backups (`backupTo`), and strict `profile_id` scoping ([ADR-006](../decisions/ADR-006-sqlite-engine.md)).
- **Verb History:** Automatic recording for eligible `http:`/`https:` pages with URL token/fragment redaction (`sanitizeHistoryUrl`), search, date/domain filters, day grouping, individual/range/full clearing, configurable retention purging, JSON export, excluded domain list, and complete Private window exclusion.
- **Verb Bookmarks:** Current-page bookmarking (`Cmd/Ctrl+D` or star button), nested folders, Bookmark Toolbar toggle, duplicate detection, untrusted Netscape HTML import preview (rejecting `javascript:`, `file:`, `data:` URIs), HTML/JSON export, and profile-scoped organization.
- **Verb Downloads:** Persistent download metadata table for regular sessions (with Private download metadata omitted from SQLite), live progress percentage/speed/ETA tracking, pause, resume, cancel, retry, explicit Open/Reveal OS actions, configurable download folder, ask-before-saving toggle, and safe record removal that never deletes the physical disk file.
- **Verb Profiles:** Profile creation, customization (name, color, icon), profile switching, opening profiles in separate windows, safe confirmation-gated deletion, clear-profile data, and isolated `persist:verb-profile-*` Chromium session partitions alongside isolated SQLite rows.
- **Verb Spaces:** Workspaces (`Personal`, `College`, `Development`, `Research`, `Career`, plus user-created spaces) inside each profile preserving ordered tabs, pinned tabs, tab groups, and workspace switches without altering authenticated login partitions.
- **Verb Split:** Dual side-by-side `WebContentsView` rendering with interactive pointer hit-testing, resizable split divider, focused-pane indicator, swap panes, and close controls without spawning duplicate renderers or using iframes.
- **Verb Reader:** `@mozilla/readability` + `linkedom` article extraction piped through a strict `sanitize-html` allowlist (`@verb/reader-engine`, [ADR-007](../decisions/ADR-007-reader-mode-pipeline.md)) with Dark, Light, and Sepia themes, typography/width controls, original-page link, and graceful fallback when a page is unreadable.
- **Session Restoration & Crash Recovery:** Debounced regular-session snapshots (`1200ms`) + `before-quit` / `will-quit` clean-shutdown flagging (`shutdown_clean = 0/1`), startup modes (`restore`, `newtab`, `urls`), lazy background tab loading, and explicit New Tab recovery prompts after unclean shutdowns.
- **Resource Optimization (`tab-manager` + `browser-core`):** Idle background tab suspension via `suspendEligibleIdleTabs`, explicitly protecting active, pinned, audible, split-view, active-download-origin, and `agentLocked` tabs, with on-demand wake on selection.
- **Verb Privacy Center:** Controls for history retention, excluded domains, startup behavior, opt-in curated basic tracking protection, per-origin stored cookie inspection/deletion, site permission revocation, OS secure storage reporting, and clear profile data.
- **Extended Verb Intent Tier 1:** Deterministic parsing (zero LLM inference) for `show my history`, `open bookmarks`, `bookmark this page`, `show my downloads`, `open <Name> workspace`, `create a new workspace`, `switch to <Name> profile`, `open reader mode`, `close reader mode`, `split this window`, `restore my last session`, and `open privacy settings`, with `resolveNamedEntity` ambiguity guards.

---

## 3. Actual Application Screenshots

All screenshots below were captured directly from live Electron `BrowserWindow` + `WebContentsView` sessions on macOS (`screencapture -x -o -l <cgWindowId>`):

- **Split View (Dual `WebContentsView` + Interactive Hit-Test):** [05-split-view.png](file:///Users/apple/.gemini/antigravity/brain/0773c138-c484-4df1-b81f-e7ea1fb26691/screenshots/05-split-view.png)
- **Reader Mode (Sanitized Article Prose, Sepia Theme):** [06-reader-mode.png](file:///Users/apple/.gemini/antigravity/brain/0773c138-c484-4df1-b81f-e7ea1fb26691/screenshots/06-reader-mode.png)
- **Verb Privacy Center (Profile Storage & Controls):** [07-privacy-center.png](file:///Users/apple/.gemini/antigravity/brain/0773c138-c484-4df1-b81f-e7ea1fb26691/screenshots/07-privacy-center.png)
- *(Phase 1 Baseline Regression Visuals)*: [01-newtab-dark.png](file:///Users/apple/.gemini/antigravity/brain/0773c138-c484-4df1-b81f-e7ea1fb26691/screenshots/01-newtab-dark.png), [02-web-horizontal-dark.png](file:///Users/apple/.gemini/antigravity/brain/0773c138-c484-4df1-b81f-e7ea1fb26691/screenshots/02-web-horizontal-dark.png), [03-vertical-light.png](file:///Users/apple/.gemini/antigravity/brain/0773c138-c484-4df1-b81f-e7ea1fb26691/screenshots/03-vertical-light.png), [04-website-error.png](file:///Users/apple/.gemini/antigravity/brain/0773c138-c484-4df1-b81f-e7ea1fb26691/screenshots/04-website-error.png)

---

## 4. Database Architecture

Documented in [DATABASE_SCHEMA.md](../architecture/DATABASE_SCHEMA.md) and [ADR-006](../decisions/ADR-006-sqlite-engine.md):
- Built on Electron 45 / Node `24.23.0` built-in `node:sqlite` (`DatabaseSync`), requiring zero native `.node` rebuilds.
- Implements all 14 tables (`schema_migrations`, `profiles`, `workspaces`, `saved_tab_groups`, `workspace_tabs`, `closed_tabs`, `bookmark_folders`, `bookmarks`, `history_entries`, `download_records`, `browser_sessions`, `site_preferences`, `site_permissions`, `settings`) with foreign-key cascading (`ON DELETE CASCADE`) and 8 indexes.
- Stores zero passwords, OTPs, cookies, or access tokens in SQLite.

---

## 5. Profile and Workspace Isolation

Documented in [PROFILE_ISOLATION.md](../architecture/PROFILE_ISOLATION.md):
- **Profiles** isolate Chromium `session.fromPartition(...)` partitions (`persist:verb-default`, `persist:verb-profile-<id>`) and all SQLite `profile_id` rows. Verified end-to-end: cookie `verb_prof=personal` set under Personal returned `'none'` after switching to a `College` profile.
- **Spaces** organize tabs/groups inside a profile without switching cookies or authenticated identity. Verified end-to-end switching to `Research` via `Open my Research workspace`.
- **Private Windows** run on ephemeral `verb-private-<windowId>` partitions and short-circuit all SQLite history, download, permission, and session persistence.

---

## 6. Session Recovery Results

Documented in [SESSION_RESTORATION.md](../architecture/SESSION_RESTORATION.md):
- Clean closure fires `before-quit` (`markSessionShutdownClean(..., true)`), `win.on('close')` (`persistSessionNow(true)`), and `will-quit` (`db.close()`), shutting down cleanly in `294 ms`.
- Forced termination (`SIGKILL`) in `phase2-e2e.mjs` left `shutdown_clean = 0`, triggered the New Tab crash-recovery banner upon relaunch, and restored both open tab URLs (`/article`, `/second`) only after explicit user restore action, lazily keeping inactive background tabs suspended until selected.

---

## 7. Updated Authentication Compatibility

Unchanged from Phase 1 ([AUTHENTICATION_MATRIX.md](../compatibility/AUTHENTICATION_MATRIX.md)):
- Google Accounts, Gmail, GitHub, LinkedIn, and Microsoft sign-in pages rendered cleanly inside Chromium `156.0.8078.129`, **live credentialed logins and 2FA flows remain Pending** founder manual participation (no credentials stored or automated).
- Profile cookie partition isolation and local cookie persistence across sessions passed verification.

---

## 8. Performance Comparison with Phase 1

Full measurements recorded in [PHASE2_BASELINE.md](../benchmarks/PHASE2_BASELINE.md) on macOS `26.7.3` (`darwin-x64`), Intel Core i7-9750H @ 2.60 GHz, 16 GB RAM, Electron `45.7.0`:
- **Cold startup:** `1,201 ms` (Phase 1: `1,067 ms`, `+134 ms` SQLite init/seed)
- **Warm startup:** `1,187 ms` (Phase 1: `1,087 ms`, `+100 ms`)
- **Session-restore startup:** `1,338 ms`
- **Idle New Tab RAM:** `344.1 MB` (`4` procs, `0.1%` CPU; Phase 1: `298.6 MB` before bookmark seeding)
- **10 tabs:** `961.1 MB` (`14` procs) -> **`453.3 MB`** (`5` procs) after closing 9 tabs (`-507.8 MB` freed)
- **Split View (10 tabs open):** `965.0 MB` (`+3.9 MB`, zero duplicate renderer processes spawned)
- **Switch latencies:** Tab `14.8 ms`, Workspace `24.8 ms`, Profile `30.2 ms`
- **Shutdown:** `294 ms` (Phase 1: `202 ms`)
- **Large dataset (`@verb/database` `5,000` bookmarks + `5,000` history rows):** `54.9 ms` transactional bulk insert, `21.6 ms` bookmark search, `3.43 ms` indexed history query.

---

## 9. Unit & Integration Test Results

`COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm test` — **32/32 tests passed across 9/9 Vitest suites**:
- `@verb/shared-types`: `3/3`
- `@verb/security`: `7/7` (URL validation, IPC sender guard, `safeStorage` Linux guard, URL token redaction, filename traversal, tracker detection)
- `@verb/database`: `3/3` (14 tables/migrations/rollback/`VACUUM INTO` backup, SQLi/profile isolation/malicious Netscape HTML rejection, 5,000-row benchmark)
- `@verb/reader-engine`: `2/2` (Readability extraction + XSS/script/iframe/scheme stripping, non-article fallback)
- `@verb/intent-engine`: `6/6` (URL, Phase 1/2 commands, `resolveNamedEntity`, search, unsupported AI guard)
- `@verb/tab-manager`: `3/3` (lifecycle/groups/disposal, private close exclusion, idle suspension safety protections)
- `@verb/session-manager`: `3/3` (partitions, permissions, opt-in tracker blocking)
- `@verb/browser-core`: `4/4` (bounds, split-pane ratios, zoom clamping, error filtering)
- `@verb/desktop`: `1/1` (`SettingsStore` profile isolation + private visit exclusion)

Plus `pnpm lint` (`11/11` packages pass) and `pnpm typecheck` (`11/11` packages pass).

---

## 10. Regression Test Results (Phase 0 & Phase 1)

- **Phase 0 Prototype (`pnpm prototype:lint && pnpm prototype:verify`):** `7/7` checks passed (`qwen3.5:2b` local Ollama proposal `35,735 ms`, forced cross-origin navigation guard, CDP policy blocks).
- **Phase 1 Desktop Smoke (`desktop-smoke.mjs`):** `6/6` checks passed (startup with Ollama disabled, `WebContentsView` `verbBrowser=undefined` isolation, vertical tabs + light theme, `ERR_UNSAFE_PORT (-312)` error screen, unsupported AI notice, Private window cookie isolation).

---

## 11. Electron E2E Results (`phase2-e2e.mjs`)

**7/7 Phase 2 end-to-end journeys passed** against built `apps/desktop/out/main/index.js`:
1. `historyAndPrivateExclusion` — regular visits persisted (`count: 1`), private `/secret-page` omitted.
2. `bookmarksAndSafeImport` — bookmark star/create persisted; Netscape HTML preview rejected unsafe `javascript:` entry (`rejectedUnsafeCount: 1`).
3. `splitViewDualRenderAndHitTest` — two independent `WebContentsView` children positioned side-by-side (`x:0 w:677` and `x:683 w:677`); pointer click inside right pane triggered `Test Hit -> CLICKED`.
4. `readerModeSanitized` — extracted sanitized article title & prose in Sepia Reader Mode while injected `<script>` did not execute (`xssDidRun: false`).
5. `profileAndWorkspaceIsolation` — `College` profile read `none` for cookie set in `Personal` (`verb_prof=personal`); `Open my Research workspace` switched workspace cleanly.
6. `downloadsAndPrivacyPanel` — completed download `verb-phase2-download.txt`, displayed Privacy Center modal (`Verb Privacy Center — Personal`, `127.0.0.1` stored cookie), and verified removing download history kept the physical disk file intact (`physicalExistsAfterRemove: true`).
7. `crashRecoveryAndSessionRestore` — killed running instance via `SIGKILL`, detected crash recovery on relaunch, restored session tabs cleanly (`['/article', '/second']`).

---

## 12. Security Review Results

Summarized in [PHASE2_SECURITY_REVIEW.md](../security/PHASE2_SECURITY_REVIEW.md):
- Zero SQLi vulnerabilities across parameterized `node:sqlite` queries + Zod IPC validation.
- Reader Mode XSS (`<script>`, `<iframe>`, `javascript:`, `onerror`/`onclick`) stripped before rendering.
- Bookmark HTML import rejects dangerous URI schemes before confirmation.
- History URLs redact bearer/OAuth tokens and fragments; Private sessions bypass all SQLite writes.
- Download paths strip directory traversal sequences (`..`, slashes) and never execute automatically.
- `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`, and `event.senderFrame` verification remain unbroken.

---

## 13. Remaining Blockers & Honest Limitations

1. **Live Third-Party Auth Testing:** Google/Gmail/GitHub/LinkedIn/Microsoft live credential + 2FA flows require founder interactive testing ([AUTHENTICATION_MATRIX.md](../compatibility/AUTHENTICATION_MATRIX.md)).
2. **Untested OS Architectures:** Only macOS Intel (`darwin-x64`) was built and executed; Windows (`x64`/`ARM64`), Apple Silicon (`arm64`), and Linux (`AppImage`/`.deb`) remain untested at runtime.
3. **Code Signing & Widevine DRM:** Unsigned `Verb.app` packaged under ₹0 budget (`pack:dir` succeeded); paid Apple Developer / Windows certificates and commercial Widevine licensing are out of scope.
4. **Basic Tracking Protection Scope:** Curated tracker host list blocks common analytics domains when enabled rather than running a full EasyList engine.
5. **Local AI / Autopilot / Voice Deferred:** Intentionally held for Phases 3–7 per scope boundaries.

---

## 14. Created and Modified Files

- **New packages:** `packages/database/*`, `packages/reader-engine/*`
- **Updated packages:** `packages/shared-types/*`, `packages/security/*`, `packages/intent-engine/*`, `packages/tab-manager/*`, `packages/session-manager/*`, `packages/browser-core/*`
- **Desktop app (`apps/desktop`):** `electron.vite.config.ts`, `package.json`, `src/main/{index.ts,browser-controller.ts,settings-store.ts,settings-store.test.ts}`, `src/preload/index.ts`, `src/renderer/src/{App.tsx,store/useBrowserStore.ts}`, `src/renderer/src/components/{TabStrip.tsx,Toolbar.tsx,NewTabHome.tsx,CommandPalette.tsx,SplitViewBar.tsx,ReaderView.tsx,ManagementModal.tsx}`, `src/renderer/src/components/panels/{HistoryPanel.tsx,BookmarksPanel.tsx,DownloadsPanel.tsx,ProfilesSpacesPanel.tsx,PrivacySettingsPanel.tsx}` (removed obsolete `SettingsModal.tsx`)
- **Tests:** `tests/end-to-end/phase2-e2e.mjs`, `tests/end-to-end/benchmark-phase2.mjs`
- **Docs & ADRs:** `docs/decisions/{ADR-006-sqlite-engine.md,ADR-007-reader-mode-pipeline.md}`, `docs/architecture/{DATABASE_SCHEMA.md,PROFILE_ISOLATION.md,SESSION_RESTORATION.md,ARCHITECTURE.md}`, `docs/security/{SECURITY.md,PHASE2_SECURITY_REVIEW.md}`, `docs/benchmarks/PHASE2_BASELINE.md`, `docs/reports/PHASE2_REPORT.md`, `docs/{PRD.md,PROGRESS.md,TEST_MATRIX.md,ROADMAP.md}`, `README.md`, `.gitignore`, `package.json`, `pnpm-lock.yaml`

---

## 15. Commands to Launch the Application

```bash
# Development mode (hot reload)
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm dev

# Build production bundle & run Verb desktop directly
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm build
./apps/desktop/node_modules/.bin/electron apps/desktop/out/main/index.js

# Or launch packaged macOS Intel app
open apps/desktop/dist-installers/mac/Verb.app
```

---

## 16. Local Git Commit

Created after Phase 2 verification on local branch (`feat(phase2): implement advanced browser experience and local persistence`; not pushed to any remote).

---

## 17. Phase 3 Recommendations

1. **Embeddable Local AI Runtime (`@verb/ai-runtime` & `@verb/model-manager`):** Implement hardware RAM/VRAM detection (`Verb Pulse`) and isolated `UtilityProcess` inference via `node-llama-cpp` + optional Ollama adapter with clean token streaming and `AbortSignal` cancellation.
2. **GGUF Model Integrity & Download Manager:** Build resumable SHA-256-verified downloads and model lifecycle management so users do not have to install external AI servers manually.
3. **Founder Auth Sign-In Validation Session:** Complete manual credentialed tests across Google, GitHub, LinkedIn, and Microsoft inside `Verb.app` before entering Phase 5 automation.
