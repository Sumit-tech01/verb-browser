# Phase 3 AI Runtime Baseline (`benchmark-phase3-ai.mjs`)

**Date:** 2026-12-16  
**Host:** macOS `26.7.3` (`darwin-x64`), Intel Core i7-9750H (6 cores / 12 threads @ 2.60 GHz), 16 GB RAM, AMD Radeon Pro 5300M 4 GB + Intel UHD 630.  
**Observed Acceleration:** Both `node-llama-cpp@3.22.4` (`@node-llama-cpp/mac-x64`) and Ollama `0.40.21` (`size_vram: 0`) execute **CPU-only** on `darwin-x64`.

---

## 1. Root-Cause Latency Breakdown (Ollama `qwen3.5:2b` Q8_0)

| Condition | Cold Load | TTFT | Total Completion | Output Speed |
| :--- | :--- | :--- | :--- | :--- |
| **`think: true` (cold, `num_ctx: 2048`)** | `6,640 ms` | Hidden reasoning phase | `33,656 ms` | `10.0 tok/s` |
| **`think: false` (warm, `num_ctx: 2048`)** | `1 ms` | `285 ms` | `457 ms` | `17.4 tok/s` |
| **Previous Phase 0/2 Baseline** | — | — | `19,152–35,735 ms` | — |

---

## 2. Embedded UtilityProcess Baseline (`Qwen2.5-0.5B-Instruct Q4_K_M`, Eco Mode)

- **Cold Load Time:** `1,076 ms`
- **3-Run Warm Variability (`"Give a one-sentence fact about CPUs."`):**
  - Run 1: TTFT `425 ms`, Total `782 ms`, `21.7 tok/s`
  - Run 2: TTFT `433 ms`, Total `793 ms`, `21.5 tok/s`
  - Run 3: TTFT `534 ms`, Total `1,084 ms`, `15.4 tok/s`
- **Active Stream Cancellation Latency:** **`22 ms`** (measured from first streamed delta to `abort` completion)
- **Process Memory Impact:**
  - Idle Desktop (`4` processes): `336.9 MB`
  - Embedded Worker Model Loaded (`5` processes): `1,157.1 MB` (`+820.2 MB`)
  - After `unloadAiModel()` (`5` processes): `665.5 MB` (`-491.6 MB` released immediately)

---

## 3. Verified HTTPS Model Download Check (`ModelDownloadManager`)

- **Model:** `qwen2.5-0.5b-instruct-q4_k_m.gguf` from `huggingface.co` (`491,400,032` bytes)
- **Total Download + `GGUF` Header + SHA-256 Verification Duration:** `271,532 ms` (`~4.5 min` on local network)
- **Result:** Passed exact byte length, `GGUF` 4-byte magic signature, and SHA-256 checksum match (`74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db`).
