# System Architecture — Verb. Browser

**Version:** 0.1 (Phase 0 Baseline)  
**Date:** 2026-12-16  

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
   - Website cookies, IndexedDB, and storage live inside Chromium session partitions (`persist:verb-profile-<id>` for persistent profiles; non-persistent `verb-private-<id>` for Private mode).
   - App state, tasks, receipts, notes, and opt-in embeddings live in SQLite (`better-sqlite3` + `sqlite-vec`) with schema migrations. Authentication cookies are **never** copied into SQLite.

---

## 3. Target Monorepo Layout

```text
verb-browser/
├── apps/
│   ├── phase0-prototype/   # Phase 0 feasibility harness (kept for regression)
│   └── desktop/            # Phase 1+ production Electron app (main, preload, renderer)
├── packages/               # Implemented Phase 1 foundation modules
│   ├── shared-types/       # Domain types + Zod IPC schemas
│   ├── security/           # URL validation, IPC sender guard, permissions, safeStorage check
│   ├── intent-engine/      # Tier 1 deterministic URL/search/command parser
│   ├── tab-manager/        # Tabs, groups, pinning, search, closed stack, resource disposal
│   ├── session-manager/    # Persistent/private partitions, permission prompts, downloads
│   ├── browser-core/       # WebContentsView lifecycle, zoom, find, fullscreen, shortcuts
│   └── design-system/      # Carbon/Lime/Paper CSS tokens + reduced-motion support
├── docs/
│   ├── compatibility/      # Live auth & website media matrices
│   ├── benchmarks/         # Phase 1 baseline measurements
│   └── reports/            # Phase reports
└── tests/
    ├── compatibility/      # Live Electron compat probe
    └── end-to-end/         # Playwright desktop smoke & benchmark suites
```
*(Remaining packages such as `ai-runtime`, `model-manager`, `agent-engine`, `voice-engine`, `database`, and `apps/website` will be added progressively in Phases 2–11.)*
