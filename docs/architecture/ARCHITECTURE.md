# System Architecture — Verb. Browser

**Version:** 0.5 (Phase 5 Implemented)  
**Date:** 2026-12-17  

---

## 1. High-Level Process Topology

Verb uses a strict **multi-process privilege separation** built on Electron:

```text
+-------------------------------------------------------------------------+
|                           ELECTRON MAIN PROCESS                         |
|  - Window & WebContentsView Layout Manager (browser-core / tab-manager) |
|  - Session Partition Manager (persist:verb-*, ephemeral private)        |
|  - Deterministic Intent Router (Tier 1)                                 |
|  - Agent State Machine & Independent Policy Engine (Verb Guard)         |
|  - Internal CDP Controller (webContents.debugger — NO external port)    |
|  - SQLite + sqlite-vec Persistence & safeStorage Secrets                |
+------------+---------------------------+--------------------------------+
             | Validated IPC             | UtilityProcess MessagePort
             v (contextBridge)           v
+-------------------------+   +-------------------------------------------+
|  CHROME UI RENDERER     |   |  AI & VOICE UTILITY PROCESS(ES)           |
|  (sandbox: true,        |   |  - node-llama-cpp (GGUF) / Ollama Adapter |
|   contextIsolation:true)|   |  - whisper.cpp STT / Silero VAD / TTS     |
|  - Tab Strip, IntentBar |   |  - Zero direct filesystem/browser access  |
|  - AI Sidebar, Settings |   |  - Inference cancellation via AbortSignal   |
+-------------------------+   +-------------------------------------------+

             | Isolated WebContentsView(s) — sandbox: true, nodeIntegration: false
             v
+-------------------------------------------------------------------------+
|                 UNTRUSTED WEB CONTENT RENDERERS (1 per tab/site)        |
|  - Zero Verb IPC privileges (no preload API)                            |
|  - Navigation & popup validation (will-navigate, setWindowOpenHandler)  |
|  - Observed only via bounded Main-process CDP (AX tree + DOM metadata)  |
+-------------------------------------------------------------------------+
```

---

## 2. Core Architectural Principles

1. **Trusted Shell vs. Untrusted Web Separation:**
   - The browser UI (`chrome://verb` / bundled `renderer/`) runs in its own isolated `BrowserWindow` root `webContents` with strict CSP (`default-src 'self'; script-src 'self'`).
   - Every website tab runs in a separate `WebContentsView` with **no `verbAPI` preload**, `nodeIntegration: false`, `contextIsolation: true`, and `sandbox: true`.
2. **Utility Process AI Isolation:**
   - Native C++ inference (`node-llama-cpp`, `whisper.cpp`) runs inside an Electron `UtilityProcess` rather than the Main process event loop, preventing token generation from freezing browser tabs or UI responsiveness.
3. **Three-Tier Intelligence Routing (`intent-engine`):**
   - **Tier 1 (Deterministic):** Regex/parser rules handle URLs, searches, tab operations, navigation, mute, and emergency stop with zero LLM latency.
   - **Tier 2 (SLM, 1B–3B):** Local classification, page Q&A, concise summaries, simple tool proposals.
   - **Tier 3 (Larger Local / Optional User-Configured Provider):** Multi-step planning, cross-tab comparison, optional vision.
4. **CaMeL-Inspired Agent Loop (`agent-engine` + `permission-engine`):**
   - State machine: `Created → Planning → Running → Verifying → Completed` (plus `AwaitingApproval`, `Paused`, `Cancelled`, `Failed`, `PartiallyCompleted`).
   - Execution loop: `Understand → Plan → Observe → Propose → Authorize → Execute → Verify → Report`.
   - The LLM **never** directly executes browser actions or JavaScript. It returns a typed tool proposal; `permission-engine` validates epoch, element safety, domain rules, and approval bindings before `agent-tools` dispatches CDP commands.
5. **Session & Storage Architecture (`session-manager` + `database`):**
   - Website cookies, IndexedDB, and storage live inside Chromium session partitions (`persist:verb-profile-<id>` / `persist:verb-default` for persistent profiles; non-persistent `verb-private-<id>` for Private mode).
   - App state, bookmarks, history, download metadata, workspaces, site permissions, and session recovery snapshots live in local SQLite via `node:sqlite` (`@verb/database`, [ADR-006](../decisions/ADR-006-sqlite-engine.md)) with versioned migrations and `VACUUM INTO` backups (`sqlite-vec` deferred to Phase 8). Authentication cookies and passwords are **never** copied into SQLite.

---

## 3. Monorepo Layout

```text
verb-browser/
├── apps/
│   ├── phase0-prototype/   # Phase 0 feasibility harness (kept for regression)
│   └── desktop/            # Phase 1–5 Electron desktop app (main, preload, renderer, worker/ai-worker, autopilot-host)
├── packages/               # Implemented Phase 1–5 modules
│   ├── shared-types/       # Domain types + Zod IPC, Assistant/Context & Autopilot schemas
│   ├── security/           # URL validation, IPC sender guard, URL redaction, safe filenames
│   ├── database/           # node:sqlite persistence (v1–v4 migrations), Netscape HTML bookmarks I/O
│   ├── reader-engine/      # @mozilla/readability + linkedom + sanitize-html article pipeline
│   ├── model-manager/      # Curated Apache-2.0 registry, Verb Pulse hardware probe, SHA-256 downloader
│   ├── ai-runtime/         # AiProvider abstraction, node-llama-cpp worker engine, Ollama loopback adapter
│   ├── context-engine/     # Fixed-purpose DOM extractor constants, secret redactor, injection detector, budgeter
│   ├── intelligence/       # Read-only AssistantService, citation validator, conversation persistence/ephemeral store
│   ├── permission-engine/  # Phase 5 Verb Guard policy engine, task envelopes, single-use SHA-256 approvals
│   ├── agent-tools/        # Phase 5 bounded 17-tool registry, internal CDP AX/DOM observer & driver
│   ├── task-verification/  # Phase 5 Verb Verify predicates & redacted Verb Proof receipt builder
│   ├── agent-engine/       # Phase 5 AutopilotService, 15-state machine, planner & hybrid step proposer
│   ├── intent-engine/      # Tier 1 deterministic commands + 4-mode Navigate/Search/Ask/Act router
│   ├── tab-manager/        # Tabs, groups, pinning, search, closed stack, idle sleep logic
│   ├── session-manager/    # Persistent/private partitions, permissions, downloads, basic tracker opt-in
│   ├── browser-core/       # WebContentsView lifecycle, Split View, Verb Lens context menu, safe DOM capture
│   └── design-system/      # Carbon/Lime/Paper CSS tokens + reduced-motion support
├── docs/
│   ├── architecture/       # ARCHITECTURE, DATABASE_SCHEMA, PROFILE_ISOLATION, SESSION_RESTORATION, AI_RUNTIME, MODEL_MANAGER, INFERENCE_WORKER, RESOURCE_MANAGEMENT, INTELLIGENCE_ENGINE, CONTEXT_ENGINE, CONVERSATION_STORAGE, SOURCE_GROUNDING, AGENT_ENGINE, AGENT_STATE_MACHINE, BROWSER_TOOL_REGISTRY, TASK_AUTHORIZATION, TASK_VERIFICATION, AGENT_PERSISTENCE
│   ├── compatibility/      # Live auth & website media matrices
│   ├── benchmarks/         # Phase 1–5 AI & browser baselines
│   ├── security/           # SECURITY.md, PHASE2–5 security reviews, PHASE5_THREAT_MODEL, AGENT_PROMPT_INJECTION_TESTS
│   └── reports/            # Phase reports
└── tests/
    ├── compatibility/      # Live Electron compat probe
    └── end-to-end/         # Playwright desktop smoke, Phase 2–5 E2E, and benchmark suites
```
*(Remaining packages such as `voice-engine`, `memory-engine`, `workflow-engine`, and `apps/website` will be added progressively in Phases 6–11.)*
