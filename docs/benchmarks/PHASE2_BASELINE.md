# Phase 2 Performance Baseline & Comparison — Verb.

**Date:** 2026-12-16  
**Measurement Scripts:**
- Desktop app runtime: [benchmark-phase2.mjs](file:///Users/apple/verb%20browser/tests/end-to-end/benchmark-phase2.mjs) (built `apps/desktop/out/main/index.js`, `VERB_DISABLE_OLLAMA_PROBE=1`)
- Large-dataset SQLite check: [database.test.ts](file:///Users/apple/verb%20browser/packages/database/src/database.test.ts) (`5,000` bookmarks + `5,000` history entries in `node:sqlite`)

---

## 1. Test Environment

- **Operating System:** macOS `26.7.3` (`darwin-x64`, Darwin `25.6.0`)
- **CPU:** Intel Core i7-9750H @ `2.60GHz` (12 logical cores)
- **RAM:** `16 GB`
- **Runtime:** Electron `45.7.0`, Chromium `156.0.8078.129`, Node `24.23.0` (Electron built-in `node:sqlite`)
- **Conditions:** Local HTTP test server (`127.0.0.1`), GPU compositing active, `VERB_DISABLE_OLLAMA_PROBE=1`.

---

## 2. Phase 1 vs. Phase 2 Desktop Measurements

| Metric | Phase 1 Baseline | Phase 2 Measured | Delta / Notes |
| :--- | :--- | :--- | :--- |
| **Cold startup** | `1,067 ms` | `1,201 ms` | `+134 ms` (includes SQLite schema creation + initial profile/space seeding) |
| **Warm startup** | `1,087 ms` | `1,187 ms` | `+100 ms` (SQLite open + profile/settings hydration) |
| **Session-restore startup** | — | `1,338 ms` | Launches saved workspace with lazy background tab strategy |
| **Idle New Tab RAM / Procs / CPU** | `298.6 MB` (`4` procs, `0.1%`) | `344.1 MB` (`4` procs, `0.1%`) | `+45.5 MB` (Phase 2 idle sampled after pre-seeding 200 bookmarks into store) |
| **1 active website tab** | `372.1 MB` (`5` procs) | `419.0 MB` (`5` procs, `2.5%` CPU) | `+46.9 MB` |
| **5 active website tabs** | `610.9 MB` (`9` procs) | `660.7 MB` (`9` procs, `2.9%` CPU) | `+49.8 MB` |
| **10 active website tabs** | `909.5 MB` (`14` procs) | `961.1 MB` (`14` procs, `3.0%` CPU) | `+51.6 MB` |
| **Split View (with 10 tabs open)** | — | `965.0 MB` (`14` procs, `4.7%` CPU) | `+3.9 MB` delta; **0 extra renderer processes** (reuses active `WebContentsView`) |
| **Memory recovery after closing 9 tabs** | `400.6 MB` (`5` procs) | `453.3 MB` (`5` procs, `1.4%` CPU) | `-507.8 MB` reclaimed cleanly; 9 tab renderer processes released |
| **Average tab switch latency** | `9.0 ms` | `14.8 ms` | Includes workspace session persistence scheduling |
| **Workspace switch latency** | — | `24.8 ms` | Persists outgoing workspace & restores target workspace |
| **Profile switch latency** | — | `30.2 ms` | Tears down views, switches partition/DB scope, restores target workspace |
| **Graceful app shutdown** | `202 ms` | `294 ms` | Clean close triggers `before-quit` + synchronous SQLite flush + `will-quit` DB close |

---

## 3. SQLite Database & Large-Dataset Measurements

| Measurement | Condition | Observed Result |
| :--- | :--- | :--- |
| **Initial SQLite file footprint (`sqliteFileBytesAfterInit`)** | Fresh userData dir after schema init | `4,096 bytes` (plus WAL header during active writes) |
| **IPC bookmark creation (200 entries via renderer)** | 200 individual `createBookmark` IPC calls + state broadcasts | `632 ms` (`~3.16 ms`/call end-to-end) |
| **IPC bookmark filter (200 entries via `getState`)** | Filter matching `"Entry 42"` in renderer | `2.0 ms` (`1` match) |
| **IPC history search (`queryHistory`, 10 visited tabs)** | Matching `"Bench Tab"` | `2.3 ms` (`10` matches) |
| **Large dataset bulk insert (SQLite transaction)** | `5,000` bookmarks + `5,000` history rows (`:memory:`) | `57.1 ms` |
| **Large dataset bookmark search (`5,000` rows)** | `listBookmarks` + substring match | `22.46 ms` |
| **Large dataset indexed history search (`5,000` rows)** | `queryHistory` with domain + search filters | `3.67 ms` |

---

## 4. Honest Performance Assessment & Next-Phase Opportunities

1. Startup remains well under the 5-second PRD target (`1.20 s` cold, `1.34 s` session restore).
2. Split View adds negligible memory overhead (`+3.9 MB`) and spawns zero duplicate renderers because existing `WebContentsView` tabs are arranged side-by-side.
3. During Phase 10, `broadcastState()` payloads over IPC can be split into incremental delta channels so bulk operations over thousands of bookmarks never re-serialize unchanged history/downloads arrays on every mutation.
