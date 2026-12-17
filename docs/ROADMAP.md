# Development Roadmap — Verb.

**Date:** 2026-12-17  
**Founder:** Sumit Jagtap  

> **Rule:** Implemented ≠ Tested ≠ Released. No phase or release is declared complete without executing its verification matrix and recording actual results in `docs/PROGRESS.md`.

---

## Phases 0–14

| Phase | Name | Primary Deliverables | Exit Gate |
| :--- | :--- | :--- | :--- |
| **Phase 0** | **Research & Feasibility** | 9 research docs, PRD, Architecture, Security, Design System, ADRs, AGENTS.md, Progress tracker, minimal Electron `WebContentsView` + CDP + Ollama prototype | **Completed (`fee080e`)** — Prototype validated; founder conditionally approved Phase 1 |
| **Phase 1** | **Core Browser Foundation** | `apps/desktop`, `browser-core`, `tab-manager`, `session-manager`, `intent-engine` (Tier 1), `security` baseline, `design-system`, `shared-types`, auth/media compatibility matrices, benchmarks | **Completed (`12f9279`)** — Conditionally approved by founder |
| **Phase 2** | **Traditional Browser Experience** | SQLite migrations (`@verb/database` via `node:sqlite`), bookmarks + HTML import/export, history, downloads manager, profiles, spaces, split-screen, sanitized reader mode (`@verb/reader-engine`), session restore + crash recovery, idle tab suspension, privacy center, extended Tier 1 commands | **Completed (`d2dda72`)** — Conditionally approved by founder |
| **Phase 3** | **Local AI Runtime** | `@verb/model-manager`, `@verb/ai-runtime` (`node-llama-cpp` `UtilityProcess` + loopback Ollama adapter), `Verb Pulse` hardware detector & UI, SHA-256 HTTPS model downloads, `Eco/Balanced/Performance` resource modes, structured output validation, streaming & cancellation | **Implemented & Tested (macOS x64)** — CPU-only on Intel Mac documented; Win/Linux/Apple Silicon runtime & Phase 4 assistant deferred |
| **Phase 4** | **Verb Intelligence** | `@verb/context-engine`, `@verb/intelligence`, Migration v3 conversations, `IntelligenceSidebar`, `SafeMarkdown`, `Verb Lens`, `Explain`/`Summarize`/`Translate`/`Compare`/`Study`/`Write`, 4-mode `Verb Intent` (`Act` blocked) | **Implemented & Tested (macOS x64)** — Verified `[Source N]` citations, zero private-mode leakage, prompt-injection defense; PDF binary extractor & Win/Linux/Apple Silicon untested |
| **Phase 5** | **Verb Autopilot & Proof** | `@verb/agent-engine`, `@verb/agent-tools` (17 typed CDP tools), `@verb/permission-engine` (`Verb Guard`), `@verb/task-verification` (`Verb Verify` & `Verb Proof`), Migration `v4` (`10` tables), `AutopilotSidebar` | **Implemented & Tested (macOS x64)** — `10/10` deterministic eval categories + `8/8` live E2E checks pass; `qwen3.5:2b` live proposals `80%` schema/`60%` semantic; external consequential actions blocked until Phase 6 |
| **Phase 6** | **Verb Guard Hardening** | Verb Trust site policies, Verb Audit (Migration `v5`), granular capabilities, origin & data-flow firewalls, redacted audit, Verb Sentinel escalation, zero-LLM Safe Mode/Lockdown, Ed25519 signed release manifest verifier, expanded 50-case & live 10-case agent evaluation | **Implemented & Tested (macOS x64)** — `8/8` live Phase 6 E2E, `50/50` deterministic suite, `0` unauthorized consequential actions in fixtures; live `qwen3.5:2b` `100%` JSON / `80%` semantic (below `>=90%` target); live external consequential actions remain locked; Win/Linux/Apple Silicon & live 3P logins untested |
| **Phase 7** | **Verb Voice** | `voice-engine` (Silero VAD + `whisper.cpp` + Kokoro/Piper), continuous conversation, barge-in (<250 ms target), English/Hindi/Marathi eval, deterministic voice stop | Latency & interruption benchmarks measured on ref hardware |
| **Phase 8** | **Productivity Intelligence** | `Verb Spaces`, `Verb Compare`, `Verb Notes`, `Verb Memory` (`sqlite-vec` semantic vault), retention/export/wipe | Memory exclusions & comparison source URLs verified |
| **Phase 9** | **Verb Replay & Studio** | `workflow-engine`, permitted action recorder (excluding passwords/OTPs/payments), parameterized editor, replay, `Verb Studio` templates | Sensitive fields never recorded; replay verified |
| **Phase 10** | **Performance Optimization** | Baseline & optimization of startup (<5s target), idle RAM/CPU, tab suspension, low-memory graceful degradation | Measurable before/after benchmarks published |
| **Phase 11** | **Public Website** | `apps/website` (Astro + Tailwind) deployed to `verb.sumitjagtap.dev` on Cloudflare Pages, SEO, founder page, legal/privacy/licenses | Real downloads & honest docs only |
| **Phase 12** | **Cross-Platform Packaging** | `electron-builder` targets (Win x64, macOS x64/arm64 DMG, Linux AppImage/`.deb`), `verb-releases` public repo, SHA-256 + signatures | Independently tested install/run on every advertised OS |
| **Phase 13** | **Private Alpha Testing** | Consenting testers, real-task evaluation, crash/security fixes | Zero critical security or data-loss bugs |
| **Phase 14** | **Public Beta** | Verified public binaries, honest release notes, issue triage | Public release checklist 100% passed |
