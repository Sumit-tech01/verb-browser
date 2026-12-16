# Problem Discovery & Solution Mapping — Verb. Browser

**Research Date:** 2026-12-16  
**Author:** Verb Engineering Team (Phase 0)  

---

## 1. Core Problems & Architectural Mapping

| # | Problem Statement | Evidence / Industry Observation | Verb Module(s) | Concrete Engineering Solution | Verification Criteria |
| :- | :--- | :--- | :--- | :--- | :--- |
| **1** | **Excessive manual browsing** (repetitive clicks, searches, form entry) | Users waste time navigating multi-page flows manually | `Verb Intent`, `Verb Autopilot` | Natural-language intent bar + bounded typed browser tools (`observePage`, `clickElement`, `typeText`, `navigate`) | ≥95% deterministic command accuracy; ≥80% read-only benchmark task success |
| **2** | **Expensive AI capabilities** (\$10–\$200/mo subscriptions) | Comet (\$20–\$200/mo), Dia (\$10–\$100/mo), Neon (\$19.90/mo) gate agents behind recurring fees | `Verb Pulse`, `ai-runtime`, `model-manager` | Local open-weight inference (`llama.cpp` + Ollama compatibility) with ₹0 recurring cost; optional user-supplied providers | Full core browsing & local AI with \$0 mandatory API spend |
| **3** | **Fragmented information** across tabs, PDFs, and notes | Research workflows span dozens of unlinked tabs | `Verb Spaces`, `Verb Compare`, `Verb Memory`, `Verb Lens` | Workspaces grouping tabs/notes/workflows, structured multi-tab comparisons with source URLs, local vector vault | Every comparison cell links to verifiable source URL & excerpt |
| **4** | **Limited voice interaction** (push-only, non-conversational, cloud-dependent) | Traditional browser voice search cannot maintain context, interrupt, or control tabs locally | `Verb Voice` | Separate Silero VAD + `whisper.cpp` + local TTS (Kokoro/Piper) + deterministic barge-in stop/mute commands | ≤250 ms playback interruption; deterministic stop independent of LLM; text fallback always available |
| **5** | **Poor automation reliability** (hallucinated completion, brittle selectors) | LLM agents click stale DOM nodes or claim success when actions failed | `Verb Autopilot`, `Verb Proof` | Explicit state machine (`Created → Planning → Running → Verifying → Completed`), epoch-bound AX element refs, loop detection, evidence receipts | Zero fabricated task completions in verification tests |
| **6** | **Privacy and trust** (exfiltrating emails/PII to external AI clouds) | Cloud AI browsers transmit active DOM context to vendor servers | `Verb Guard`, `Verb Memory` | Local-first processing, secret/field redaction, private browsing excluded from AI memory, zero default telemetry | Zero unauthorized external transmissions in network inspection tests |
| **7** | **Repetitive online workflows** | Users repeat identical multi-step web sequences weekly | `Verb Replay`, `Verb Studio` | Local workflow recorder capturing parameterized actions while strictly excluding passwords, OTPs, and payment fields | Recorded workflows replay cleanly without storing sensitive inputs |
| **8** | **High local AI resource consumption** | 16 GB or 8 GB laptops slow down when running continuous LLMs | `Verb Pulse`, `intent-engine` | Hardware detection, 3-tier intelligence (Tier 1 deterministic non-LLM, Tier 2 1B–3B SLM, Tier 3 larger models), idle unload | Zero continuous AI inference when idle; browsing stays responsive |
| **9** | **Browser history limitations** | Keyword history fails when users forget exact page titles/URLs | `Verb Memory` | Opt-in local SQLite + `sqlite-vec` semantic search over saved research and allowed history (excluding private mode) | Private browsing entries never enter `memory_items` or `embeddings` |
| **10** | **Malicious webpage instructions** (indirect prompt injection) | OWASP LLM01 / CaMeL research shows LLMs confuse webpage text with instructions | `Verb Guard`, `permission-engine` | CaMeL-inspired separation: webpage text is untrusted data; deterministic policy engine enforces domain/tool bounds & exact-payload human approvals | Zero unauthorized consequential actions under prompt-injection test suite |

---

## 2. Key Engineering Risks Discovered During Problem Analysis

1. **Google OAuth Embedded User-Agent Block (`disallowed_useragent`):**
   - *Verified Finding:* Google explicitly blocks OAuth 2.0 sign-in inside embedded Electron/CEF webviews (`Error 403: disallowed_useragent`), and spoofing User-Agent strings is unreliable and violates Google policy (Source: Google OAuth policy & Electron developer reports, accessed 2026-12-16).
   - *Impact on Verb:* Users logging into third-party sites via "Continue with Google" inside Verb's Electron `WebContentsView` may be blocked by Google. This is a **critical feasibility risk** evaluated in `BROWSER_ENGINE_COMPARISON.md` and Phase 0 validation.
2. **Code Signing Cost vs. ₹0 Budget:**
   - *Verified Finding:* Apple Developer ID notarization costs \$99/year; Windows SmartScreen flags unsigned executables until reputation builds (Source: Apple Developer / `electron-builder` docs, accessed 2026-12-16).
   - *Impact on Verb:* Unsigned installers will trigger OS Gatekeeper/SmartScreen warnings unless budget is allocated later or Microsoft Store MSIX (\$0 signing) is evaluated for Windows.

---

## 3. Hypotheses to Validate in Phase 0–2
- **H1:** Electron `WebContentsView` + CDP `Accessibility.getFullAXTree` provides sufficient DOM/AX fidelity for reliable read-only and controlled interactive agent tasks without needing a custom Chromium C++ fork.
- **H2:** A ~2B quantized local model (e.g., `qwen3.5:2b` already present on the founder's Intel Mac, or similar 1.5B–3B GGUF models) can classify intents and produce structured tool calls within acceptable latency when paired with deterministic Tier 1 routing.
