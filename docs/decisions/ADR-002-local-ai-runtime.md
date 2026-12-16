# ADR-002: Local AI Runtime — Hybrid `node-llama-cpp` + Ollama Adapter

- **Status:** Accepted (Phase 0 Baseline)
- **Date:** 2026-12-16

## Context
Verb must run AI locally by default with ₹0 subscription cost, work without forcing non-technical users to install external CLI daemons, avoid bundling multi-GB weights into the browser installer, and scale gracefully on 8–16 GB consumer laptops.

## Decision
1. Embed **`node-llama-cpp`** (`llama.cpp`, MIT license) inside an isolated **Electron `UtilityProcess`** as the primary built-in runtime.
2. Provide an **Ollama local HTTP adapter (`127.0.0.1:11434`)** for users who already manage models via Ollama.
3. Implement **Three-Tier Intelligence Routing**: deterministic commands (Tier 1, 0 LLM), 1B–3B SLMs (Tier 2), and optional 7B+/vision/user-configured models (Tier 3).
4. Download GGUF models separately on demand with resumable downloads and SHA-256 verification.

## Consequences
- Native `.node` binaries in `node-llama-cpp` require `asarUnpack` in `electron-builder` and native OS CI runners for Windows/macOS/Linux builds.
- Models remain decoupled from the installer, keeping installers comfortably under GitHub Releases' 2 GiB asset limit.
