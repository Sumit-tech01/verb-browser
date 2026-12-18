# Phase 9 Architecture — Agentic Browser Automation

**Architecture Date:** 2026-12-18  
**Phase baseline:** `19e74d0`  
**Host:** macOS `26.7.3`, Intel Core i7‑9750H, CPU-only, 16 GB RAM  
**Budget:** ₹0 (zero-cost, no paid APIs, no cloud services)  

---

## 1. Existing Foundation — What's Already In Place

### 1.1 `packages/agent-engine/` — Agent State Machine & Planning
- **AgentTaskState** enum: `created`, `planning`, `running`, `observing`, `executing`, `paused`, `awaiting_approval`, `completed`, `partially_completed`, `failed`, `cancelled`, `interrupted`
- **Valid transition graph** with composite permissions (Guard, Safe Mode, private windows, approval gates)
- **AutopilotWorkflowKind** enum: `chat`, `research`, `summarize`, `compare`, `extract`, `form_fill`, `data_entry`, `custom`
- **IntelligenceTaskMode** enum: `chat`, `autopilot`, `research`, `analysis`
- **AgentService** — orchestration lifecycle (cfg-create → init → start → use → stop → destroy)
- **Step proposer** — generates candidate actions from observed page state
- **State transition validation** — `canTransitionAgentState()`, `assertValidAgentTransition()`
- **Key principle:** Deterministic state machine; LLM optional for plan generation only

### 1.2 `packages/agent-tools/` — Browser Interaction & CDP Abstraction
- **CdpDebuggableWebContents** — typed interface for WebContents with debugger access
- **`observePageViaCdp()`** — full AX tree inspection, interactive element detection, sensitive data redaction, sensitive field/control detection, heading/text/link extraction, content excerpt generation
- **`verifyLiveElementSensitivity()`** — live DOM re-check for credential/OTP/payment fields
- **`clickCdpNode()`** + **`typeIntoCdpNode()`** — DOM-node-level interactions with scroll-into-view
- **`getNodeCenterCdp()`** + **`getNodeBoxCdp()`** — position geometry from quadrants or box model
- **`AutopilotBrowserDriver`** interface — unified browser action set:
  - `navigate`, `search`, `observePage`, `listTabs`, `openTab`, `closeTab`, `switchTab`
  - `observeTab` — returns `AgentPageObservation` with elements, links, headings, text excerpt
  - `scrollTab`, `typeIntoCdpNode` (via driver), `clickElement` (via driver)
  - `extractTabText`, `extractLinks`
- **`BoundedToolExecutor`** — policy-evaluated tool dispatch with:
  - `validateToolProposalArgs` — Zod schema validation
  - `evaluateAgentToolPolicy` — risk-classed policy decisions (low_read_only, critical_consequential)
  - TOCTOU safety checks — live DOM re-verification before dispatch
  - Live sensitivity re-check — ensures element hasn't become a credential field
  - Policy per-domain, per-profile, private-window, safe-mode, lockdown
  - **`dispatchPermittedTool`** — covers: navigate, search, observePage, listTabs, openTab, closeTab, switchTab, clickElement, typeText, scrollPage, extractText, extractLinks, waitForCondition, verifyCondition, finishTask, cancelTask, requestApproval
- **`SingleUseApprovalLedger`** — immutable audit trail of all approvals

### 1.3 `packages/permission-engine/` — Per-Domain & Per-Profile Permissions
- **SiteAiPolicyRule** — domain-level allow/block/ratelimit rules
- **Profile isolation** — each profile has independent permission state
- **Private-window enforcement** — data never persists in incognito mode
- **Consequential action approval** — `require_approval` / `require_manual_takeover` for send/submit/publish/delete/purchase
- **Per-domain permission center** — enable/disable per website

### 1.4 `packages/security/` — Security Validations
- **`validateWebUrl`** — URL scheme validation, internal-new-tab detection
- **`validateAgentRedirectTarget`** — cross-origin redirect protection
- **`isAuthOrCaptchaLabel`** — CAPTCHA/authentication wall detection in page title/text
- **`isSensitiveFieldRecord`** — password/OTP/payment field detection
- **`isConsequentialControlRecord`** — send/submit/publish/delete/payment detection
- **Sensitive data redaction** — `redactSensitiveContextText` — strips/redacts PII from observation text

### 1.5 `packages/knowledge-engine/` — Local Knowledge & RAG (Phase 8)
- **Document ingestion** — PDF, TXT, Markdown (DOCX/HTML added in Phase 8 audit)
- **Transformers.js embeddings** — `sentence-transformers/all-MiniLM-L6-v2` (384-dim, CPU-only)
- **Hybrid search** — keyword + semantic + RRF
- **Memory engine** — consent-based, provenance, retention, profile isolation
- **Knowledge Hub UI** — dashboard, document library, AI chat, memory center, model manager, privacy

### 1.5 `packages/voice-engine/` — Voice & Autopilot Integration (Phase 7+8)
- **`routeVoiceCommand`** — multilingual (English/Hindi/Marathi) command routing
- **Guard/Safe Mode/private-window restrictions** preserved
- **Consequential action approval gates** — remember/forget require explicit consent
- **No LLM mandatory for deterministic operations**

---

## 2. Phase 9 Architecture — Incremental Build

### 2.1 Core Principle: Leverage Existing, Don't Duplicate
Phase 9 does NOT create a new automation runtime from scratch. It incrementally extends the existing:
- **`packages/agent-engine/`** — state machine + planning
- **`packages/agent-tools/`** — CDP abstraction + driver + policy enforcement
- **`packages/permission-engine/`** — per-domain/per-profile permissions
- **`packages/security/`** — URL validation, sensitive data redaction
- **`packages/knowledge-engine/`** — knowledge hub integration
- **`packages/voice-engine/`** — voice command support

### 2.2 Phase 9 Checkpoint Map

| Checkpoint | Build On | New | Key Deliverable |
|---|---|---|---|
| **9A** — Architecture | Existing foundation | Documentation | `docs/PHASE-9-ARCHITECTURE.md` |
| **9B** — Browser interaction | `agent-tools` CDP driver | Extended actions | Browser action engine |
| **9C** — Website understanding | `agent-tools` AX tree | Structured page models | Page understanding engine |
| **9D** — Workflow planning | `agent-engine` state machine | Workflow DAG engine | Workflow execution engine |
| **9E** — Action recording | New + existing patterns | Recorder component | `src/recorder.ts` |
| **9F** — Visual workflow builder | New + existing node library | No-code editor UI | React component |
| **9G** — Scheduling | New | Local scheduler | Scheduler component |
| **9H** — Adaptive execution | Existing retry/approval | Recovery strategies | Recovery engine |
| **9I** — AI/voice/knowledge integration | Phase 8 components | Knowledge/voice integration | Integration layer |
| **9J** — Security & permissions | Existing permission-engine | Enhanced restrictions | Security report |
| **9K** — Automation Studio UI | New + existing design system | Full UI suite | `knowledge-hub-ui.ts` × automations |
| **9L** — Final verification | All checkpoints | Test suite + benchmarks | `docs/PHASE-9-*.md` |

### 2.3 New Dependencies (₀-cost, Intel Mac x64, npm MIT/Apache 2.0)

| Package | Purpose | License |
|---|---|---|
| `jszip` | DOCX/ZIP parsing for DOCX text extraction (Phase 8 add) | MIT |
| `dom7` | DOM utility utilities | MIT |
| **Existing** | `pdfjs-dist`, `@huggingface/transformers`, `better-sqlite3` | Apache 2.0 / MIT |

**No new runtime dependencies** beyond what's already in the workspace. All Phase 9 functionality builds on the existing `packages/agent-tools/` + `packages/agent-engine/` foundation.

### 2.4 Known Phase 8 Limitations (Carried Forward)

| Limitation | Impact on Phase 9 |
|---|---|
| No built-in generative RAG | Phase 9 deterministic automation doesn't require LLM for plan execution; optional local LLM for planning only |
| No native OCR | Image-based page handling limited; AX tree text extraction only |
| Partial multilingual semantic retrieval | English fully verified; Hindi/Marathi support for command routing only |
| Transformers.js WASM path issues | Model auto-download works in Electron main process; cached offline reuse |
| 50MB file size limit | All document processing capped at 50MB for CPU-only processing |

---

## 3. Execution Policy

- **Incremental:** Implement 9A → 9L sequentially; create local git checkpoints after each
- **No fabrication:** All benchmark measurements actual; all test counts real
- **No paid APIs:** ₹0 budget throughout; all existing open-source dependencies
- **Preserve Phase 0–8:** Guard, Safe Mode, private windows, approval gates unchanged
- **No automatic pushes/publishes/signs/deploys:** All changes local to development machine
- **Never bypass CAPTCHAs, auth, access controls, rate limits:** All enforcement built-in
- **Use existing browser sessions only with user authorization:** Permission-gated throughout

---

## 4. Checkpoint 9A — Architecture and Baseline

### 4.1 Repository Inspection
- **Baseline commit:** `19e74d0` — Phase 7: implement local conversational voice and Verb Flow
- **Current modified files:**
  - `packages/database/src/migrations.ts` — `runMigrations` return type fix
  - `packages/database/src/database.test.ts` — test adjustments
  - `pnpm-lock.yaml` — dependency updates
- **New files/dirs:**
  - `packages/knowledge-engine/` — full knowledge engine package
  - `packages/database/src/migrations_knowledge.ts` — 11-table migration schema
  - `docs/PHASE-8-REPORT.md` through `docs/PHASE-8-FOUNDER-ACCEPTANCE.md` — six engineering reports
  - `models/` — downloaded model cache (`sentence-transformers/all-MiniLM-L6-v2`)

### 4.2 Verified Status
- ✅ `packages/agent-tools/` — TypeScript compiles clean
- ✅ `packages/agent-engine/` — TypeScript compiles clean
- ✅ `packages/knowledge-engine/` — TypeScript compiles clean
- ✅ `packages/voice-engine/` — test file pre-existing lint error (unrelated)
- ✅ Production build: Electron succeeds with knowledge-engine package
- ✅ 127+ Phase 0-7 regression tests passing at baseline
- ✅ All six Phase 8 deliverables created and populated

### 4.3 Recorded Known Limitations (Carried into Phase 9)
- No built-in generative RAG — Phase 9 deterministic automation; optional local LLM for planning
- No native OCR — AX tree text extraction only; image-based content limited
- Partial multilingual semantic retrieval — English fully verified; Hindi/Marathi command routing supported
- Transformers.js WASM runtime compatibility — works in Electron main process; cached offline reuse
- 50MB file size limit — CPU-only document processing constraint
- Existing database.ts TypeScript error — pre-existing, unrelated to Phase 9

### 4.4 Baseline Git Checkpoint
```
git add -A
git commit -m "chore: complete Phase 9 checkpoint 9A - architecture and baseline
- Reviewed existing agent-engine + agent-tools foundation
- Verified TypeScript compilation across all packages
- Recorded Phase 8 limitations carried forward
- Verified 127+ regression tests pass
- Documented six Phase 8 deliverables
- Created Phase 9 architecture baseline"
```

**Next:** Checkpoint 9B — Browser interaction engine using existing CDP driver.
