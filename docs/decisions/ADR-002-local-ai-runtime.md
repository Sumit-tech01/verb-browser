# ADR-002: Local AI Runtime — Hybrid `node-llama-cpp` UtilityProcess + Ollama Adapter

- **Status:** Accepted & Verified on `darwin-x64` (Updated in Phase 3)
- **Date:** 2026-12-16

## Context
Verb must run AI locally by default with ₹0 subscription cost, avoid requiring end users to install CLI daemons manually, keep multi-GB GGUF weights outside the desktop installer, and protect Chromium UI/tab responsiveness on 8–16 GB consumer laptops.

Phase 0–2 benchmarking showed up to 35.7s latency for `qwen3.5:2b` (`Q8_0`, default `think: true`) over Ollama on Intel macOS. Phase 3 hardware diagnostics revealed why:
1. Both Ollama `0.40.21` (`size_vram: 0`) and `node-llama-cpp@3.22.4` (`@node-llama-cpp/mac-x64`, `gpu: false, supportsGpuOffloading: false`) execute on **CPU-only (6 math cores / AVX2)** on `darwin-x64`, even when an AMD Radeon Pro 5300M (Metal 3) discrete GPU is present. Metal prebuilt binaries target `darwin-arm64` (Apple Silicon), Windows Vulkan/CUDA targets `win-x64`, and Linux CUDA/Vulkan targets `linux-x64`.
2. Cold model loading of a 2.33–2.7 GB `Q8_0` model + 331M projector adds ~7.4 seconds before token evaluation, while default `thinking: true` emits hidden reasoning tokens at ~19.7 tok/s.

## Decision
1. **Primary Embedded Runtime (`@node-llama-cpp/mac-x64` / `node-llama-cpp@3.22.4`, MIT):** Runs inside an isolated **Electron `UtilityProcess`** (`ai-worker.js`) communicating with the Main process over structured `parentPort` messages. Verified to load cleanly inside Electron `45.7.0` (`Node 24.23.0`) via N-API without native C++ rebuilds or renderer exposure.
2. **Optional Ollama Adapter (`127.0.0.1:11434` loopback only):** Automatically discovers local Ollama models when available, exposes configurable `keep_alive`, `num_ctx`, `num_predict`, optional `think` control (`false` for fast deterministic/JSON tasks), streaming NDJSON parsing, and abort cancellation. Never mandatory and never auto-installed via hidden shell commands.
3. **Adaptive Three-Tier Intelligence + Mode Profiles (`Eco`, `Balanced`, `Performance`):**
   - **Tier 1 (Instant, 0 LLM):** Deterministic parser (`@verb/intent-engine`).
   - **Tier 2 (Essential, Q4_K_M 0.5B–2B):** Lightweight Apache-2.0 GGUF models for fast CPU/edge inference, summarization, intent classification, and validated structured JSON proposals.
   - **Tier 3 (Advanced, 3B–4B+ Apache-2.0):** Optional larger models gated by hardware memory thresholds.
4. **Electron Packaging (`electron-builder`):** Unpack `node_modules/node-llama-cpp/**/*` and `node_modules/@node-llama-cpp/**/*` via `asarUnpack` (plus `.npmrc` hoisting if needed by `pnpm`), while keeping GGUF weights outside `Verb.app` via verified on-demand HTTPS downloads with pinned SHA-256 checksums.

## Consequences
- Users get a zero-external-setup embedded path AND full compatibility with existing Ollama installations.
- Verb Pulse reports detected discrete/integrated GPUs separately from **verified inference acceleration** (`CPU AVX2` on Intel macOS vs `Metal` on Apple Silicon).
- If the embedded UtilityProcess crashes or stalls, Main terminates and respawns it without affecting Chromium windows or browsing tabs.
