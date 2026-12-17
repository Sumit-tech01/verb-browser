# Phase 4 Traditional Browser & Memory Baseline (`benchmark-phase3-browser.mjs`)

**Date:** 2026-12-17  
**Host:** macOS `26.7.3` (`darwin-x64`), Intel Core i7-9750H @ `2.60GHz` (`12` logical cores), `16 GB` RAM, Electron `45.7.0` / Chromium `156.0.8078.129`.  
**Conditions:** With `@verb/context-engine`, `@verb/intelligence`, SQLite Migration v3 (`conversations`, `conversation_messages`, `conversation_sources`, `assistant_settings`), `IntelligenceSidebar`, and `Verb Lens` integrated; `VERB_DISABLE_OLLAMA_PROBE=1`, AI dormant until user interaction.

---

## 1. Cross-Phase Desktop Resource Comparison (Phases 1 → 4)

| Metric | Phase 1 | Phase 2 | Phase 3 | Phase 4 (Measured) | Delta vs. Phase 3 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Cold startup** | `1,067 ms` | `1,201 ms` | `1,408 ms` | **`1,499 ms`** | `+91 ms` (Migration v3 + Assistant IPC setup) |
| **Warm startup** | `1,087 ms` | `1,187 ms` | `1,471 ms` | **`1,304 ms`** | `-167 ms` (well within `<= 5,000 ms` target) |
| **Idle New Tab RAM / CPU** | `298.6 MB` (`4` procs) | `344.1 MB` (`4` procs) | `322.7 MB` (`4` procs, `0.0%` CPU) | **`315.4 MB`** (`4` procs, `0.0%` CPU) | `-7.3 MB` |
| **1 website tab** | `372.1 MB` (`5` procs) | `419.0 MB` (`5` procs) | `381.3 MB` (`5` procs) | **`390.1 MB`** (`5` procs, `3.2%` CPU) | `+8.8 MB` |
| **5 website tabs** | `610.9 MB` (`9` procs) | `660.7 MB` (`9` procs) | `572.1 MB` (`8` procs) | **`628.8 MB`** (`9` procs, `3.4%` CPU) | `+56.7 MB` (`-31.9 MB` vs Phase 2) |
| **10 website tabs** | `909.5 MB` (`14` procs) | `961.1 MB` (`14` procs) | `936.0 MB` (`14` procs) | **`925.8 MB`** (`14` procs, `3.5%` CPU) | `-10.2 MB` |
| **After closing 9 tabs** | `400.6 MB` (`5` procs) | `453.3 MB` (`5` procs) | `434.8 MB` (`5` procs) | **`424.9 MB`** (`5` procs, `2.5%` CPU) | **`-500.9 MB` released cleanly** |
| **Average tab switch** | `9.0 ms` | `14.8 ms` | `10.6 ms` | **`10.1 ms`** | `-0.5 ms` |
| **Graceful shutdown** | `202 ms` | `294 ms` | `472 ms` | **`236 ms`** | `-236 ms` |

---

## 2. Key Takeaways

- Adding `Verb Intelligence` and SQLite Migration v3 adds **zero idle CPU overhead** (`0.0%`) and essentially zero idle RAM penalty (`315.4 MB`), because AI inference processes stay dormant unless explicitly invoked.
- Traditional multi-tab switching remains fast at **`10.1 ms`**, and closing 9 background `WebContentsView` tabs cleanly reclaims **`500.9 MB`**.
