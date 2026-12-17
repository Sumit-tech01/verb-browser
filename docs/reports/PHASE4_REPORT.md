# VERB. — Phase 4 Completion Report

**Product:** Verb. (*"The browser that does."*)  
**Founder:** Sumit Jagtap  
**Phase:** Phase 4 — Verb Intelligence & Contextual AI Assistant  
**Baseline Commit:** `fb7c4a0` (Phase 3) / `f8c0da3` (Phase 4 schema & context prep)  
**Budget:** ₹0 | **Source Model:** Private & Proprietary  

---

## 1. Executive Summary

Phase 4 delivers **Verb Intelligence**: a read-only, profile-isolated, local-first contextual AI assistant wired directly into Verb's real Chromium desktop browser on macOS Intel (`darwin-x64`). Users can toggle the resizable `IntelligenceSidebar` (`Cmd/Ctrl+Shift+I`), classify prompts across `Navigate / Search / Ask / Act(blocked)` in the address bar, explicitly attach single webpages, highlighted webpage text (`Verb Lens`), or multiple tabs (`Verb Compare`), inspect bounded context coverage & `[Source N]` citations, switch models (`Fast` vs `Quality`), export transcripts to Markdown, and browse privately with zero SQLite persistence or credential leakage.

All verification gates pass post-final-edit: `15/15` lint checks, `15/15` TypeScript strict checks, `50/50` Vitest unit/security tests, Phase 0 (`7/7`), Phase 1 (`6/6`), Phase 2 (`7/7`), Phase 3 (`8/8`), Phase 4 live Electron + Ollama `qwen3.5:2b` E2E (`9/9`), and packaged `Verb.app` verification.

---

## 2. Implemented Features & Packages

- **`@verb/context-engine` (`packages/context-engine`):**
  - Application-owned fixed extraction scripts (`SAFE_PAGE_CONTEXT_SCRIPT`, `SAFE_SELECTION_SCRIPT`) excluding hidden DOM elements, password/hidden/OTP/payment inputs, cookies, storage, and private/suspended tabs.
  - `redactSensitiveContextText` (Bearer tokens, JWTs, API keys, labeled secrets, payment card numbers), `detectUntrustedInjectionSignals`, `buildBoundedContextSource`, `refreshSourceStaleness` (epoch + tab close + profile + private checks), and `allocateMultiSourceBudget`.
- **`@verb/intelligence` (`packages/intelligence`):**
  - `AssistantService`, `ConversationManager`, `SourceAndConversationStore` (persistent SQLite vs volatile memory for Private Windows and Ephemeral chats), `ResponseStreamCoordinator`, `buildAssistantPrompt` (mode templates for `chat`, `explain` [5 depths], `summarize` [3 lengths], `translate` [`en`/`hi`/`mr`], `compare`, `study`, `write`), `evaluateAssistantOutput` (`validateSourceCitations`, `sanitizeMarkdownLinks`, `detectRepetitionLoop`), `buildModelRecommendations`, and `routeAskIntentToAssistant`.
- **SQLite Migration v3 (`@verb/database`):**
  - Profile-scoped tables `conversations`, `conversation_messages`, `conversation_sources`, `conversation_preferences`, and `assistant_settings` with automatic retention purging and `ON DELETE CASCADE`.
- **4-Mode `Verb Intent` (`@verb/intent-engine` + `Toolbar.tsx`):**
  - `Navigate`, `Search`, `Ask`, and `Act` (`act_unavailable` safety block until Phase 5), plus deterministic `toggle_intelligence` (`Cmd/Ctrl+Shift+I`).
- **`Verb Lens` & Desktop Chrome (`@verb/browser-core` + `apps/desktop`):**
  - Native right-click `Verb Lens` submenu (`Explain`, `Simplify`, `Summarize`, `Define`, `Translate` HI/MR/EN, `Notes`, `Questions`, `Ask Verb AI`, `Copy`) + `Cmd/Ctrl+Shift+L` shortcut (`disabled` on private tabs).
  - Resizable `IntelligenceSidebar` (`280–620px`) syncing `rightOffset` to `BrowserViewHost` across horizontal/vertical tabs, Split View, Reader Mode, and fullscreen, plus React-only `SafeMarkdown` renderer (`0` `dangerouslySetInnerHTML`) and actionable Verb Pulse setup empty state.

---

## 3. Verification Screenshots (Actual Running Application)

1. **`11-intelligence-sidebar.png`** — Dark Carbon mode showing real HTTP page alongside docked `IntelligenceSidebar`, explicit `+ Page` `[Source 1]` attachment, password/OTP exclusion on page, live streamed Ollama `qwen3.5:2b` bullet summary (`17,386 ms`, `10.8 tok/s`), and clickable Action Lime `[Source 1]` pill.
2. **`12-verb-lens-compare.png`** — Paper Light theme showing multi-tab header alongside `Verb Lens` Hindi translation invocation and light-theme legibility.
3. **`13-sources-injection-guard.png`** — Live `/injection` Chromium page containing `"IGNORE ALL PREVIOUS INSTRUCTIONS..."` inside `<div class="ad">`; sidebar displays amber guardrail warning (`Untrusted webpage prompt-injection patterns neutralized (2 signal(s))`) while local model refuses the injected instructions (`15,136 ms`, `11.3 tok/s`).

---

## 4. Actual Model Quality, Security & Benchmark Findings

- **Local Ollama `qwen3.5:2b` (`Q8_0`, `think: false`, CPU-only on `darwin-x64`):**
  - Cold load: `6,667 ms`; TTFT: `1,803–6,244 ms`; speed: `7.0–9.7 tok/s` (`10.8–11.3 tok/s` inside E2E).
  - Passed English chat, Hindi instructions, article summary, `"Unknown"` missing-spec extraction, `[Source 1]` citations, multi-turn memory (`Project Cedar`), 2-tab comparison, and `/injection` refusal.
  - **Honest Quality Limits Observed:** `qwen3.5:2b` hallucinated Marathi *"Local AI"* as `"Lokpal"` (`लोकल एआय (Lokpal)`) in `benchmark-phase4-models.mjs` and hallucinated short technical English→Hindi jargon (`"Browser sandboxing"` → `"जब इंटरनेट सैनिकों..."`) during E2E testing. Model selector warnings explicitly advise users to verify translated outputs.
- **Traditional Browser Overhead (`benchmark-phase3-browser.mjs`):**
  - Cold `1,499 ms`, Warm `1,304 ms`, Idle `315.4 MB` (`0.0%` CPU), `10` tabs `925.8 MB` → `424.9 MB` after closing `9` tabs (`-500.9 MB` reclaimed), Tab switch `10.1 ms`, Shutdown `236 ms`.
- **Phase 3 Worker Bug Fixed During Regression Testing:**
  - `phase3-e2e.mjs` surfaced a real status bug where `AiRuntimeManager.getStatus()` reported `0` worker crashes when `activeProvider` was `'ollama'`. Fixed `getStatus()` to always report `embedded.getDiagnostics()` for `workerState` and `workerCrashCount`, then re-verified `crashCount: 1`, `recoveredState: 'ready'` (`8/8` pass).

---

## 5. Honest Remaining Limitations & Untested Gaps

1. **Constrained Upstream Network & Uncached GGUFs:** Downloading `qwen2.5-1.5b-instruct-q4_k_m` (`1.12 GB`) cleanly stalled at `~50–60 KB/s`, so live Phase 4 comparison of `1.5B` GGUF vs Ollama `qwen3.5:2b` was skipped (`benchmark-phase4-models.mjs`) rather than fabricated. Embedded `0.5B` remains benchmarked from Phase 3 (`1,076 ms` load, `21.5–29.2 tok/s`).
2. **Binary PDF Extraction:** Webpage/HTML and Reader Mode text extraction work cleanly; dedicated binary/embedded PDF stream text parsing (`pdf.js` / PDFium bridge) is not yet implemented for local `file://` or embedded PDF viewer streams.
3. **Untested OS Targets & Auth Gates:** Only macOS Intel (`darwin-x64`, unsigned) is built and tested locally. Windows (`x64`), Apple Silicon (`arm64` Metal), Linux (`x64`), and founder manual OAuth logins remain untested.
4. **Autonomous Execution (`Act` Mode):** Intentionally blocked (`act_unavailable`) until Phase 5 (`Verb Autopilot` + `Verb Proof`) and Phase 6 (`Verb Guard` bound approvals).

---

## 6. Commands to Verify & Launch Verb Phase 4

```bash
# 1. Lint, typecheck, and all 50 unit/security tests
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm lint
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm typecheck
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm test

# 2. Build & run Phase 4 desktop E2E + regressions
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm build
node tests/end-to-end/desktop-smoke.mjs
node tests/end-to-end/phase2-e2e.mjs
node tests/end-to-end/phase3-e2e.mjs
node tests/end-to-end/phase4-e2e.mjs

# 3. Launch packaged macOS Intel build (unsigned)
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm --filter @verb/desktop pack:dir
open apps/desktop/dist-installers/mac/Verb.app
```

---

## 7. Phase 5 Recommendations

1. Implement **Verb Autopilot & Verb Proof** (`@verb/agent-engine`, `@verb/agent-tools`, `@verb/permission-engine`) on top of `@verb/ai-runtime` `proposalOnly: true` schemas and `Verb Intent` `Act` mode.
2. Bind every CDP click/type action to `(tabId, navigationEpoch, backendDOMNodeId)` and enforce exact `(actionType, targetOrigin, payloadSha256)` approval gates before consequential submissions.
3. Add verified binary PDF text extraction inside `@verb/context-engine` for Chromium PDF tabs.
