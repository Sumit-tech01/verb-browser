# Source Grounding & Citation Validation (`@verb/intelligence`)

**Module:** `packages/intelligence/src/output-validator.ts`

---

## 1. Stable Context Labeling & Attribution

When users attach browser context (`+ Page`, `+ Selection`, `Compare Tabs`), `AssistantService` assigns ordered labels (`Source 1`, `Source 2`, ...) bound to immutable `ContextSourceRecord` metadata:
- Source title, sanitized `http`/`https` URL (or `null`), extracted bounded excerpt, extraction timestamp, trust level (`untrusted_web` vs `user_input`), and measured character coverage (`coveragePct%`).

---

## 2. Post-Generation Independent Verification (`validateSourceCitations`)

Verb never trusts LLM-generated citations blindly. `evaluateAssistantOutput` runs deterministically on every completed, cancelled, or error response:

1. **Citation Resolution:** Parses `[Source N]` tokens from assistant output and resolves each strictly against `budgetedSources` attached to that request:
   - Exact match → `ValidatedCitation` with `groundingStatus: 'verified_source_id'`, deep-linked to the Source Inspector drawer and original URL.
   - Missing/hallucinated number (e.g., `[Source 99]`) → `groundingStatus: 'uncertain_grounding'`, `sourceId: null`, and explicit `groundingNote` warning (`"Rejected unattached citation(s): Source 99. Verify claims manually."`).
2. **Uncited Response Warning:** When sources were attached but the output failed to cite any `[Source N]`, adds an explicit `Uncertain grounding` banner.
3. **Partial Coverage Honesty:** When budget allocation truncated a source (`coveragePct < 100`), surfaces `"Partial page context (...). Valid source IDs indicate attachment, not independent fact verification."`
4. **Unsafe Link & Loop Defenses:** `sanitizeMarkdownLinks` blocks `javascript:`, `data:`, and `file:` Markdown links cleanly, while `detectRepetitionLoop` flags 4+ repeated 4-word sequences common in under-sized local models.
