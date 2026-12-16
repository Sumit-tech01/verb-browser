# Model Manager & Hardware Detection (`@verb/model-manager`)

**Modules:** `packages/model-manager/src/{registry.ts,hardware.ts,downloader.ts}`

---

## 1. Curated Model Registry

Every entry in `CURATED_MODEL_REGISTRY` is validated by `ModelRegistryManifestSchema` and contains only upstream-verified Hugging Face HTTPS URLs, exact byte counts, pinned SHA-256 checksums, and Apache-2.0 license notices:

| Model ID | Family & Params | Quantization | Size (Bytes) | Verified License | Tier |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `qwen2.5-0.5b-instruct-q4_k_m` | Qwen 2.5 (0.5B) | `Q4_K_M` | `491,400,032` | Apache-2.0 | Tier 2 Starter |
| `qwen3.5-0.8b-q4_k_m` | Qwen 3.5 (0.8B) | `Q4_K_M` | `532,517,120` | Apache-2.0 | Tier 2 |
| `qwen2.5-1.5b-instruct-q4_k_m` | Qwen 2.5 (1.5B) | `Q4_K_M` | `1,117,320,736` | Apache-2.0 | Tier 2 |
| `qwen3-1.7b-q4_k_m` | Qwen 3 (1.7B) | `Q4_K_M` | `1,282,439,264` | Apache-2.0 | Tier 2 |
| `smollm2-1.7b-instruct-q4_k_m` | SmolLM2 (1.7B) | `Q4_K_M` | `1,055,609,824` | Apache-2.0 | Tier 2 (EN) |
| `qwen3.5-2b-q4_k_m` | Qwen 3.5 (1.9B) | `Q4_K_M` | `1,280,835,840` | Apache-2.0 | Tier 2 |
| `qwen3-4b-q4_k_m` | Qwen 3 (4B) | `Q4_K_M` | `2,497,280,256` | Apache-2.0 | Tier 3 |

*(Note: `Qwen/Qwen2.5-3B-Instruct-GGUF` uses Qwen Research License Agreement and was intentionally omitted from one-click redistribution defaults.)*

---

## 2. Verb Pulse Hardware Detection (`hardware.ts`)

`detectVerbPulseHardware` probes OS, CPU model/cores, physical/free RAM, disk free bytes (`fs.statfsSync`), macOS GPU displays (`system_profiler`), power source (`powerMonitor.isOnBatteryPower`), Ollama local tags/ps, and live embedded `node-llama-cpp` capabilities (`gpu`, `supportsGpuOffloading`, `cpuMathCores`, VRAM).

Hardware display presence (such as AMD Radeon Pro 5300M Metal 3) is always shown separately from **verified inference acceleration** (`supportsGpuOffloading: false` -> CPU-only AVX2 on `darwin-x64`).

---

## 3. Hardened Download Pipeline (`downloader.ts`)

`ModelDownloadManager` enforces:
1. Approved HTTPS initial host (`huggingface.co` / `hf.co`) and explicit hop-by-hop HTTPS redirect allowlist (`fetchWithValidatedRedirects`).
2. Pre-flight disk check (`downloadSizeBytes + 256 MB` headroom).
3. Path traversal rejection (`sanitizeUntrustedFilename` + `.gguf` basename check) and `lstatSync` symlink rejection on models dir, `.tmp/*.part`, and destination files.
4. Range resume (`Range: bytes=<offset>-`), Pause / Resume / Cancel cleanup (unlinks `.part`).
5. Atomic verification (`verifyModelFileIntegrity`): verifies exact byte length, 4-byte `GGUF` magic header, and full streaming SHA-256 digest before `fs.renameSync` promotes the file into `installed_models`.
