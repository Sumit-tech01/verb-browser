# Phase 6 Browser Performance Baseline

**Date:** 2026-12-17  
**Machine:** macOS `26.7.3` (`darwin-x64`), Intel Core i7-9750H (12 logical threads @ 2.60 GHz), 16 GB RAM  
**Script:** `node tests/end-to-end/benchmark-phase3-browser.mjs` (measured after final Phase 6 desktop build, AI models unloaded, no active Autopilot task)

---

## 1. Observed Measurements vs Prior Phases

| Metric | Phase 1 | Phase 2 | Phase 3 | Phase 4 | Phase 5 | **Phase 6 (Current)** |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Cold startup | `1,067 ms` | `1,201 ms` | `1,408 ms` | `1,499 ms` | `1,444 ms` | **`1,881 ms`** |
| Warm startup | `1,087 ms` | `1,187 ms` | `1,471 ms` | `1,304 ms` | `1,301 ms` | **`1,819 ms`** |
| Idle New Tab RSS (AI off) | `298.6 MB` (`0.1%` CPU) | `344.1 MB` | `322.7 MB` (`0%` CPU) | `315.4 MB` (`0%` CPU) | `317.9 MB` (`4` procs, `0%` CPU) | **`327.4 MB`** (`4` procs, `0%` CPU) |
| 1 Tab RSS | — | — | — | — | `392.3 MB` (`5` procs, `3.1%` CPU) | **`402.7 MB`** (`5` procs, `4.1%` CPU) |
| 5 Tabs RSS | — | — | — | — | `630.4 MB` (`9` procs, `2.4%` CPU) | **`641.8 MB`** (`9` procs, `3.4%` CPU) |
| 10 Tabs RSS | `909.5 MB` | `961.1 MB` | `936.0 MB` | `925.8 MB` | `928.6 MB` (`14` procs, `3.6%` CPU) | **`942.3 MB`** (`14` procs, `3.8%` CPU) |
| Tab switch average | `9.0 ms` | — | `10.6 ms` | `10.1 ms` | `17.1 ms` | **`30.9 ms`** |
| After closing 9 tabs | `400.6 MB` | `453.3 MB` | `434.8 MB` | `424.9 MB` | `428.8 MB` (`5` procs, `2.4%` CPU) | **`440.6 MB`** (`5` procs, `2.8%` CPU) |
| Application shutdown | `202 ms` | `294 ms` | `472 ms` | `236 ms` | `586 ms` | **`406 ms`** |

---

## 2. Honest Interpretation

- Traditional browsing still starts in under 2 seconds on this 2019 Intel laptop, idles at `0%` CPU with AI models unloaded, and returns 9 closed tabs' memory (`942.3 MB → 440.6 MB`).
- Phase 6 adds ~`+9.5 MB` idle RSS, `+13.6 MB` at 10 tabs, and ~`+437 ms` cold / `+518 ms` warm startup compared with the single Phase 5 run. The new Verb Guard startup wiring (Migration `v5`, sentinel/guard state initialization, manifest verification IPC) is a plausible contributor, but this single-run measurement does not isolate code cost from macOS scheduling variance; Phase 10 is the proper place for profiling and optimization.
- `Verb Guard` adds zero polling timers while idle, and no AI worker or model is loaded during this baseline. The overall startup target (`< 5 s`) remains met.
- Raw JSON output was captured during verification (`/tmp/verb-bench-browser.log`); values above are recorded verbatim.
