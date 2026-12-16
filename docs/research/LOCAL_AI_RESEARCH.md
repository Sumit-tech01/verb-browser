# Local AI Research — Verb. Browser

**Research Date:** 2026-12-16  
**Author:** Verb Engineering Team (Phase 0)  

---

## 1. Local Inference Runtime Evaluation

Verb requires local AI inference that works out-of-the-box without requiring users to manually configure servers or pay for APIs, while also supporting power users who already run Ollama.

### Verified Findings

| Runtime | License | Integration Model | Hardware Backends | Pros | Cons / Limitations |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`llama.cpp` via `node-llama-cpp`** | **MIT** | Embeddable C++ native addon inside Electron Main/Utility process | Metal (macOS), CUDA, Vulkan, SYCL, CPU (AVX2/NEON) | Zero external install required; direct GGUF loading; structured JSON grammar/tool calling; streaming & cancellation | Native `.node` binaries must be unpacked from ASAR; cross-platform builds require OS-specific CI runners; adds binary size or on-demand runtime download |
| **Ollama (Local Adapter)** | **MIT** | Local HTTP REST API (`127.0.0.1:11434`) | Managed by Ollama (`llamacpp` runner) | Zero Electron bundle bloat; model management already handled; verified working on founder machine (`qwen3.5:2b`) | Requires user to have Ollama installed & running; not self-contained for non-technical users |
| **WebLLM / WebGPU** | **Apache 2.0** | Runs inside Chromium renderer via WebGPU | Browser WebGPU | Sandboxed inside renderer | Competes with webpage GPU memory; limited context/quantization ecosystem vs GGUF; weaker structured grammar enforcement |

**Sources (Accessed 2026-12-16):** `llama.cpp` GitHub (MIT), `node-llama-cpp` npm/docs (MIT), Ollama GitHub (MIT), `electron-builder` native module ASAR documentation, and direct local inspection on founder hardware (`ollama list` / `http://127.0.0.1:11434/api/tags`).

---

## 2. Founder Reference Hardware Baseline (Observed 2026-12-16)

- **Machine:** macOS 26.7.3 (`x86_64`)
- **CPU:** Intel Core i7-9750H @ 2.60 GHz (12 logical cores)
- **RAM:** 16 GiB (`17,179,869,184` bytes)
- **GPU:** AMD Radeon Pro 5300M (4 GB VRAM, Metal 3) + Intel UHD Graphics 630 (1.5 GB dynamic)
- **Installed Local Runtime:** Ollama with `qwen3.5:2b` (1.9B params, `Q8_0`, 2.68 GB file size, `llamacpp` runner, capabilities: `completion`, `vision`, `tools`, `thinking`).

### Engineering Implications of Hardware Constraints
1. A 4 GB VRAM / 16 GB system RAM laptop **cannot comfortably run 7B–14B models alongside a multi-tab Chromium browser** without severe memory pressure or CPU fallback slowdown.
2. Therefore, Verb's **Three-Tier Intelligence** design is mandatory, not optional:
   - **Tier 1 (Deterministic, 0 MB AI RAM):** URL parsing, tab commands (`close other tabs`, `reload`, `switch tab`, `stop`, `mute`), bookmarks, history search.
   - **Tier 2 (Small Local Models, 1B–3B GGUF, ~1.5–3 GB RAM):** Intent classification, page summarization, Q&A, simple structured tool calls.
   - **Tier 3 (Larger Local Models, 7B–14B+, ≥16–32 GB RAM / ≥8 GB VRAM):** Multi-step planning, complex comparisons, optional VLM screenshot analysis.
3. **Idle Unload Policy:** Models must unload or pause automatically after inactivity so normal browsing consumes zero continuous AI RAM/CPU.

---

## 3. Open-Weight Model Candidates & Licensing Check

| Model Family | Typical Size Tiers | License (Verified Overview) | Tool Calling / Structured Output | Commercial Proprietary App Suitability |
| :--- | :--- | :--- | :--- | :--- |
| **Qwen 2.5 / Qwen 3 / Qwen 3.5** (small dense variants, 0.5B–7B) | 0.5B, 1.5B/2B, 3B, 7B | Mostly **Apache 2.0** on smaller dense models (flagship/MoE variants may use Qwen Community License) | Strong multilingual + JSON/tool calling | **High** (verify exact Hugging Face `LICENSE` per model ID in `model-manifests/`) |
| **Gemma (e.g., Gemma 4 edge variants)** | 2B–9B range | **Apache 2.0** on recent Gemma 4 releases (older Gemma 2/3 used custom Gemma Terms) | Good summarization & edge speed | **High** for Apache 2.0 variants (verify per checkpoint) |
| **Llama 3.2 (1B/3B) / Llama 3.1 (8B)** | 1B, 3B, 8B | **Llama Community License** (free under 700M MAU; restricts training competing models) | Strong tool calling | **Conditional** — requires attribution & compliance with Llama license terms |
| **Local Embeddings (`all-MiniLM-L6-v2` / `bge-small-en-v1.5` / `nomic-embed-text`)** | 22M–137M params (~45–270 MB) | MIT / Apache 2.0 | N/A (vector embeddings) | **High** — ideal for `sqlite-vec` semantic memory |

**Sources (Accessed 2026-12-16):** SecondTalent, SysArt Consulting, AI Agent NL, GigaGPU open-weight model license analyses (2025–2026).  
**Limitation:** Model licenses vary by exact checkpoint and parameter size; Verb's `model-manifests/` registry must pin the exact SHA-256 hash, upstream repo URL, and verbatim license identifier for every downloadable model before enabling one-click download.

---

## 4. Recommended Local AI Architecture (Hybrid Embedded + Adapter)

1. **Primary Embedded Runtime:** `node-llama-cpp` running inside a dedicated **Electron Utility Process** (isolated from Main process stability and Renderer UI freeze) for zero-setup users.
2. **Secondary Optional Adapter:** **Ollama Compatibility Adapter** (`127.0.0.1:11434`) automatically detected if the user already has Ollama running—avoiding duplicate model downloads on developer machines like the founder's.
3. **Model Distribution:** Models are **not** bundled inside the Electron installer (keeps installer under ~150–250 MB and within GitHub Releases' 2 GiB file cap). Models are downloaded on demand with resumable HTTP range requests and mandatory SHA-256 verification.
