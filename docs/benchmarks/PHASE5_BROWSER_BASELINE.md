# Phase 5 Browser Performance Baseline

**Date:** 2026-12-17  
**Machine:** macOS `26.7.3` (`darwin-x64`), Intel Core i7-9750H (12 logical threads @ 2.60 GHz), 16 GB RAM  
**Script:** `node tests/end-to-end/benchmark-phase3-browser.mjs` (measured after final Phase 5 desktop build)

---

## 1. Observed Measurements vs Prior Phases

| Metric | Phase 1 | Phase 2 | Phase 3 | Phase 4 | **Phase 5 (Current)** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Cold startup | `1,067 ms` | `1,201 ms` | `1,408 ms` | `1,499 ms` | **`1,444 ms`** |
| Warm startup | `1,087 ms` | `1,187 ms` | `1,471 ms` | `1,304 ms` | **`1,301 ms`** |
| Idle New Tab RSS (AI off) | `298.6 MB` (`0.1%` CPU) | `344.1 MB` | `322.7 MB` (`0%` CPU) | `315.4 MB` (`0%` CPU) | **`317.9 MB`** (`4` procs, `0%` CPU) |
| 1 Tab RSS | — | — | — | — | **`392.3 MB`** (`5` procs, `3.1%` CPU) |
| 5 Tabs RSS | — | — | — | — | **`630.4 MB`** (`9` procs, `2.4%` CPU) |
| 10 Tabs RSS | `909.5 MB` | `961.1 MB` | `936.0 MB` | `925.8 MB` | **`928.6 MB`** (`14` procs, `3.6%` CPU) |
| Tab switch average | `9.0 ms` | — | `10.6 ms` | `10.1 ms` | **`17.1 ms`** |
| After closing 9 tabs | `400.6 MB` | `453.3 MB` | `434.8 MB` | `424.9 MB` | **`428.8 MB`** (`5` procs, `2.4%` CPU) |
| Application shutdown | `202 ms` | `294 ms` | `472 ms` | `236 ms` | **`586 ms`** |

Traditional browsing remains sub-1.5s startup and `0%` idle CPU with AI models unloaded (`Verb Autopilot` introduces zero idle background overhead when no task is active).
