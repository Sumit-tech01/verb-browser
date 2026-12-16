# Phase 3 Traditional Browser Baseline (`benchmark-phase3-browser.mjs`)

**Date:** 2026-12-16  
**Host:** macOS `26.7.3` (`darwin-x64`), Intel Core i7-9750H @ `2.60GHz` (12 logical cores), `16 GB` RAM, Electron `45.7.0` / Chromium `156.0.8078.129`.  
**Conditions:** `VERB_DISABLE_OLLAMA_PROBE=1`, AI disabled/unloaded unless noted cleanly.

---

## 1. Phase 1 vs. Phase 2 vs. Phase 3 Desktop Comparison

| Metric | Phase 1 Baseline | Phase 2 Baseline | Phase 3 Measured (AI Off) | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Cold startup** | `1,067 ms` | `1,201 ms` | `1,408 ms` | Includes SQLite v2 migration/model registry seed |
| **Warm startup** | `1,087 ms` | `1,187 ms` | `1,471 ms` | AI UtilityProcess stays dormant (`stopped`) until Verb Pulse opens |
| **Idle New Tab RAM / CPU** | `298.6 MB` (`4` procs, `0.1%`) | `344.1 MB` (`4` procs) | `322.7 MB` (`4` procs, `0.0%` CPU) | Zero background AI inference while idle |
| **1 website tab** | `372.1 MB` (`5` procs) | `419.0 MB` (`5` procs) | `381.3 MB` (`5` procs, `3.0%` CPU) | |
| **5 website tabs** | `610.9 MB` (`9` procs) | `660.7 MB` (`9` procs) | `572.1 MB` (`8` procs, `4.2%` CPU) | Measured cleanly alongside Phase 3 build |
| **10 website tabs** | `909.5 MB` (`14` procs) | `961.1 MB` (`14` procs) | `936.0 MB` (`14` procs, `4.4%` CPU) | |
| **After closing 9 tabs** | `400.6 MB` (`5` procs) | `453.3 MB` (`5` procs) | `434.8 MB` (`5` procs, `2.9%` CPU) | `-501.2 MB` released cleanly |
| **Average tab switch** | `9.0 ms` | `14.8 ms` | `10.6 ms` | Responsive browsing unaffected |
| **Graceful shutdown** | `202 ms` | `294 ms` | `472 ms` | Disposes runtime manager cleanly before SQLite close |

*(Note: When the embedded `Qwen2.5-0.5B Q4_K_M` model is actively loaded in `verb-ai-worker`, process count increases by `1` UtilityProcess and RAM increases to `1,157.1 MB`, dropping to `665.5 MB` immediately upon `unloadAiModel()`.)*
