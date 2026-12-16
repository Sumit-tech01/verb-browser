# Phase 1 Performance & Resource Baseline — Verb.

**Measured Date:** 2026-12-16  
**Benchmark Script:** `tests/end-to-end/benchmark-phase1.mjs`  

---

## 1. Reference Hardware & Test Conditions

- **OS:** macOS `26.7.3` (`darwin-x64`, Darwin kernel `25.6.0`)
- **CPU:** Intel(R) Core(TM) i7-9750H CPU @ `2.60GHz` (12 logical cores)
- **RAM:** `16 GB`
- **Engine:** Electron `45.7.0` / Chromium `156.0.8078.129`
- **Build Under Test:** Production `electron-vite build` (`apps/desktop/out/main/index.js`)
- **AI Condition:** `VERB_DISABLE_OLLAMA_PROBE=1` (verifies baseline traditional browser performance with zero AI models loaded)
- **Tab Workload:** Deterministic local HTTP server fixture pages (`Bench Tab 1..10`)

---

## 2. Measured Results (Observed — Zero Fabrication)

| Metric | Observed Value | Notes |
| :--- | :--- | :--- |
| **Cold Startup (to New Tab `h1`)** | **1,067 ms** (~1.07 s) | Fresh `userData` directory; well within the 5,000 ms target |
| **Warm Startup (to New Tab `h1`)** | **1,087 ms** (~1.09 s) | Reused profile directory |
| **Idle Memory (New Tab Home)** | **298.6 MB** working set (`4` processes) | Note: macOS `app.getAppMetrics()` reports `privateBytes: 0`, so `workingSetSize` is used |
| **Idle CPU (New Tab Home)** | **0.1%** | Sampled over 1.5s settle window |
| **Memory — 1 Web Tab** | **372.1 MB** (`5` processes, `1.9%` CPU) | Adds 1 sandboxed renderer process |
| **Memory — 5 Web Tabs** | **610.9 MB** (`9` processes, `1.9%` CPU) | ~59.7 MB incremental working set per tab |
| **Memory — 10 Web Tabs** | **909.5 MB** (`14` processes, `2.0%` CPU) | Linear multi-process Chromium footprint |
| **Memory After Closing 9 of 10 Tabs** | **400.6 MB** (`5` processes) | Confirms `WebContentsView` + renderer processes are disposed cleanly (`14 → 5` processes, `-508.9 MB`) |
| **Tab Switch Latency (avg over 10 tabs)** | **9.0 ms** | Instantaneous `WebContentsView` re-attachment |
| **Window Resize (3 resize cycles)** | **321 ms** total (incl. `300 ms` settle waits) | ~7 ms per layout cycle |
| **Application Shutdown** | **202 ms** | Clean exit with full tab disposal |

---

## 3. Local AI Latency Baseline (From Phase 0 Validation on Same Machine)
- **Ollama `qwen3.5:2b` (`Q8_0`, 2.68 GB) Cold Load + Proposal:** `19,152 ms` – `40,001 ms`
- **Ollama `qwen3.5:2b` Warm Proposal (reproduced in Phase 1 Step 1):** `6,385 ms`
- **Phase 1 Architectural Guardrail:** Because local model inference takes 6.4s–40s on this Intel laptop, Phase 1 isolates Ollama probing off the critical path (non-blocking 1.5s check after window show) and runs **all Tier 1 commands deterministically in <10 ms with zero LLM calls**.
