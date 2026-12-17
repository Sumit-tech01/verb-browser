# Verb Intelligence Architecture (`@verb/intelligence`)

**Version:** 0.4 (Phase 4 Implemented)  
**Packages:** `@verb/intelligence`, `@verb/context-engine`, `@verb/intent-engine`, `@verb/ai-runtime`, `apps/desktop`

---

## 1. Read-Only Design & Privilege Separation

Phase 4 establishes **Verb Intelligence** as a strictly read-only, profile-isolated, local-first contextual assistant:

- **Zero Autonomous Website Execution:** `AssistantService` (`packages/intelligence/src/assistant-service.ts`) issues inference requests solely through `AiRuntimeManager.streamGenerate(...)` with plain conversational/formatted outputs. No CDP click/type/navigate tools are supplied to or invocable by the assistant in Phase 4.
- **Four-Mode `Verb Intent` Integration:** `classifyIntent(rawInput, searchEngine, explicitMode)` differentiates `navigate`, `search`, `command`, `ask`, and `act_unavailable`:
  - `navigate`, `search`, `command` execute deterministically with zero LLM latency.
  - `ask` opens `IntelligenceSidebar`, attaches explicitly indicated page or comparison tab context when requested (`suggestAttachCurrentPage` / `suggestCompareTabs`), and routes the prompt through `routeAskIntentToAssistant`.
  - `act` / action-intent prompts (`submit`, `apply to`, `buy`, `send email`, etc.) return `kind: 'act_unavailable'`, never silently fall back to web search, and inform the user that autonomous execution awaits Phase 5 (`Verb Autopilot`).

---

## 2. Assistant Workflows & Capability Routing

`prompt-builder.ts` constructs structured system + untrusted-context messages across seven explicit task modes (`IntelligenceTaskMode`):

1. **`chat`**: General local Q&A with optional attached webpage/selection sources and multi-turn conversation history.
2. **`explain` (`Verb Explain`)**: Five selectable depths (`simple`, `beginner`, `detailed`, `technical`, `educational`), separating source-derived claims from general background context.
3. **`summarize` (`Verb Summarize`)**: `brief`, `bullets`, or `detailed` summaries bounded by measured context coverage (`coveragePct%`), reporting explicit truncation notices whenever input exceeds model window budgets.
4. **`translate` (`Verb Translate`)**: Initial targets `en`, `hi`, and `mr` with `detectRepetitionLoop` alerts and honest quality caveats for ~0.5B–2B quantized models.
5. **`compare` (`Verb Compare`)**: Multi-tab side-by-side Markdown tables with per-cell `[Source N]` citations and hard enforcement of `"Unknown (not stated in source)"` for unverified specifications or missing attributes.
6. **`study` (`Verb Study`)**: Structured student notes, revision quizzes, and flashcard text from highlighted or attached material with local `.md` export.
7. **`write` (`Verb Write`)**: User-editable drafts (`email`, `message`, `note`, `cover_letter`, `summary`, `report`, `rewrite`) in `professional`, `friendly`, `concise`, or `academic` tones—never auto-sent or submitted.

---

## 3. Sidebar Layout & `WebContentsView` Composition

`IntelligenceSidebar` (`apps/desktop/src/renderer/src/components/IntelligenceSidebar.tsx`) docks at the right edge of `BrowserWindow` (`280px–620px` user-resizable):
- `App.tsx` passes `rightOffset: sidebarOpen && !browserState.isFullscreen ? sidebarWidth : 0` to `window.verbBrowser.setLayoutInsets(...)`.
- `BrowserViewHost.layoutActiveView()` (`packages/browser-core/src/index.ts`) recalculates `WebContentsView` pixel bounds across horizontal tabs, vertical tabs (`leftOffset: 232`), Split View (`computeSplitPaneBounds`), Reader Mode (`hideAll`), and fullscreen transitions so remote websites never hide behind or overlap the sidebar.
- Markdown output renders through `SafeMarkdown` (`apps/desktop/src/renderer/src/components/SafeMarkdown.tsx`) as pure React elements without `dangerouslySetInnerHTML`, `iframe`, or arbitrary HTML/script parsing.
