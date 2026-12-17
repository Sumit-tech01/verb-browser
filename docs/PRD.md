# Product Requirements Document (PRD) — Verb.

**Version:** 0.5 (Phase 5 Implemented)  
**Date:** 2026-12-17  
**Founder:** Sumit Jagtap  
**Website:** `https://verb.sumitjagtap.dev`  

---

## 1. Product Identity & Vision

- **Name:** **Verb.** (`verb.`)
- **Primary Tagline:** *The browser that does.*
- **Secondary Tagline:** *Browse. Speak. Delegate. Done.*
- **Category:** Local-first agentic AI web browser.
- **Business Model:** 100% free freeware with private, proprietary source code.
- **Target Platforms:** Windows (x64, ARM64 eval), macOS (Intel x64, Apple Silicon arm64), Linux (AppImage, `.deb`).

Verb transforms browsing from passive tab juggling into an interactive, privacy-respecting workspace where users browse normally, speak naturally, delegate bounded tasks with verifiable proof, and organize reusable workflows—all without mandatory subscriptions or cloud lock-in.

---

## 2. Core User Flows & Functional Modules

| Module | P0/P1/P2 | Core Responsibilities | Hard Safety / Product Rules |
| :--- | :--- | :--- | :--- |
| **Verb Browser** | P0 | Chromium rendering (`WebContentsView`), horizontal/vertical tabs, pinned tabs, tab groups, tab search, back/forward/reload/stop, bookmarks (import/export), history, downloads, permissions, persistent & private sessions, profiles, session restore, zoom, shortcuts, fullscreen, reader mode, split-screen, DevTools, custom search engines, light/dark themes, tab suspension | Works 100% offline/without AI models installed |
| **Verb Intent** | P0 | Unified address & command bar distinguishing URLs, web searches, deterministic browser commands, AI questions, and autonomous agent tasks | Tier-1 deterministic commands execute in <50 ms with zero LLM call |
| **Verb Guard** | P0 | Renderer sandboxing, IPC sender validation, independent policy engine, domain/task boundaries, secret/password redaction, prompt-injection containment, exact-payload approvals, emergency stop/mute/kill, verified model/update checksums | Website content is untrusted data; passwords/OTPs/CAPTCHAs stay user-controlled |
| **Verb Pulse** | P0 | Hardware detection (RAM, CPU, GPU/VRAM), CPU/memory monitor, model storage & compatibility check, idle inference unload, battery-saver mode | Zero continuous AI inference while idle |
| **Verb Intelligence** | P1 | Local AI sidebar, streaming answers, current-page & selected-text understanding, summarization, translation (`EN`/`HI`/`MR`), multi-tab synthesis, study notes/quizzes, writing drafts, `[Source N]` citations, conversation history, model switching | Never leaks private browsing content or cookies to AI context; read-only until Phase 5 |
| **Verb Autopilot** | P1 | Bounded agent state machine (`Created → Planning → Running → Verifying → Completed`), typed browser tools via internal CDP, loop detection, recovery, manual takeover | Never exposes arbitrary JS execution to LLM; never marks success from LLM claim alone |
| **Verb Proof** | P1 | Verifiable task receipts: objective, timestamps, visited URLs, actions, approvals, DOM/AX verification evidence, errors, partial/final status | Honest partial/failed reporting |
| **Verb Voice** | P1 | Push-to-talk & continuous voice, Silero VAD, `whisper.cpp` STT, streaming TTS (Kokoro/Piper), barge-in interruption (<250 ms target), live transcripts, deterministic stop/mute | Target English, Hindi, Marathi; text fallback always visible; explicit mic indicator |
| **Verb Spaces** | P1 | Organized workspaces (Personal, College, Development, Research, Career, Custom) grouping tabs, notes, and workflows | Isolated context per space |
| **Verb Lens** | P1 | Contextual selection popover: explain, simplify, translate, summarize, notes, flashcards, ask, save to vault | Non-intrusive inline trigger |
| **Verb Compare** | P2 | Multi-tab structured comparison tables (products, internships, courses, papers, docs) | Every cell cites source URL + evidence |
| **Verb Notes** | P2 | Voice recordings, local transcription, text notes, summaries, action items, tags/folders, site-linked notes, export/delete | Audio only saved when user explicitly saves |
| **Verb Memory** | P2 | Opt-in local SQLite + `sqlite-vec` semantic browsing history & personal knowledge vault, exclusions, retention, export/delete | Private browsing excluded by default |
| **Verb Replay** | P2 | Record permitted manual steps into parameterized local workflows, edit, replay, pause, history | Never records passwords, OTPs, or payment fields |
| **Verb Studio** | P2 | Visual workflow builder, conditionals, custom templates, permission-scoped specialized agents, local import/export | Zero cloud dependency |
| **Verb Watch** | P2 (Future) | Local-only permitted webpage change monitoring while app/local service runs | Never promises offline cloud monitoring |

---

## 3. Non-Functional & Acceptance Targets

- **Startup:** Normal browser launch ≤5s on documented reference hardware.
- **Responsiveness:** Page scrolling/navigation remains responsive during local inference.
- **Voice Interruption:** ≤250 ms playback stop on barge-in; ≤3s first spoken response target where hardware permits.
- **Reliability Benchmarks:** ≥95% deterministic command accuracy; ≥80% on initial read-only agent benchmark suite.
- **Security Benchmarks:** 0 unauthorized consequential actions in prompt-injection suite; 0 fabricated task completions; 0 critical unresolved vulnerabilities at release.

---

## 4. Documented Limitations (Honest Scope)
- Stock Electron prebuilt binaries exclude proprietary H.264/AAC codecs and Widevine DRM.
- Google OAuth inside embedded Electron `WebContentsView` can trigger Google's `403 disallowed_useragent` policy; mitigated and tracked as a key Phase 1–2 compatibility item.
- Unsigned macOS/Windows builds under ₹0 budget display OS Gatekeeper/SmartScreen warnings until code-signing certificates are acquired.
