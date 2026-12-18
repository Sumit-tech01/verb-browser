# Phase 8 User Guide — Knowledge Hub

**Guide generated:** 2026-12-18
**Version:** 1.0-phase8
**Compatible with:** VERB Browser 45.7.0+, Intel Mac x64, CPU-only

---

## 1. Getting Started

### 1.1 Opening the Knowledge Hub

1. Launch VERB Browser.
2. Click the **Knowledge Hub** icon in the sidebar (or press `Cmd+Shift+K` / `Ctrl+Shift+K`).
3. The Knowledge Hub panel opens with the **Dashboard** tab active.

### 1.2 First-Time Setup

On first opening, the Knowledge Hub will:

1. **Check for local embedding model** — If `sentence-transformers/all-MiniLM-L6-v2` is not cached, it downloads automatically (first time only, ~3.5s).
2. **Show model status** — Green dot = ready; Gray dot = keyword-only mode.
3. **Display storage usage** — Document count, memory count, storage KB.
4. **Prompt for profile selection** — If multiple profiles exist, select one.

### 1.3 Minimum Requirements

- **Intel Mac x64** (Apple Silicon not verified in v1).
- **16 GB RAM** recommended (minimum 8 GB).
- **500 MB free disk space** for model cache + knowledge database.
- **No compulsory paid APIs or cloud services** — everything runs locally.

---

## 2. Importing Documents

### 2.1 Supported File Types

| Format | File Extension | Description |
|---|---|---|
| PDF | `.pdf` | Text-extractable PDFs (scanned PDFs report limitation). |
| Text | `.txt` | Plain text files. |
| Markdown | `.md`, `.markdown` | Markdown syntax stripped to plain text. |

**Not supported in v1:** DOCX, HTML pages (framework in place; v2 planned).

### 2.2 Importing via Drag & Drop

1. In the **Knowledge Hub**, go to the **Documents** tab.
2. Drag one or more supported files onto the drop zone area.
3. Or click **Browse files** and select files from your filesystem.
4. Progress bar shows import status per file:
   - **Processing** — Text extraction in progress.
   - **Indexed** — Chunks generated, embeddings created.
   - **Error** — Failed extraction (see error details).

5. Upon completion, documents appear in the search results and are immediately queryable.

### 2.2.1 Importing via Menu

1. Click **File** → **Import Knowledge**.
2. Select one or more files in the file dialog.
3. Click **Open**.
4. Progress tracked in the status bar at the bottom.

### 2.2.2 Importing Single Documents (Keyboard)

1. `Cmd+Shift+I` / `Ctrl+Shift+I` — Open import dialog.
2. Select file and press **Open**.

### 2.3 Import Progress and Reindexing

- **Progress bar:** Shows overall import progress (0-100%).
- **Cancel button:** Appears during import; stops current operation.
- **Reindexing:** If documents were previously imported but embeddings are missing (e.g., after model reload), the system prompts to reindex. Click **Reindex** in the document card.

### 2.4 Extraction Errors

If a document fails to extract:

1. Error banner appears above the progress bar.
2. Details include: file type not supported, file too large (>50MB), or corrupted PDF.
3. **Workarounds:**
   - Reduce file size (split large PDFs).
   - Convert PDF to text format first.
   - For scanned PDFs: note that OCR is not implemented in v1; use external OCR tools.

---

## 3. Searching Your Knowledge

### 3.1 Types of Search

Three search modes are available:

| Mode | Trigger | Description |
|---|---|---|
| **Keyword** | Auto (when no embedding model) or `Cmd+F` in library | Finds documents by text matching (title, content, chunks). |
| **Semantic** | When embedding model is installed | Finds documents by meaning (vector similarity). |
| **Hybrid** | Default (RRF) | Combines keyword + semantic ranks via Reciprocal Rank Fusion. |

### 2. Using the Search Bar

1. In the **Knowledge Hub**, go to the **Documents** tab.
2. Click the search input: `Search knowledge library...`.
3. Type your query (e.g., "artificial intelligence", "project X", "photosynthesis").
4. Results appear below with:
   - Document title.
   - Retrieval type (Keyword/Semantic/Hybrid).
   - Relevance score.
   - Chunk count.
5. Click a result to see the document preview and source citations.

### 2.2 Refining Search Results

After initial search, you can filter using:

- **Item type:** PDF, Text, Webpage.
- **Tags:** Filter by assigned tags.
- **Collections:** Filter by document collection.
- **Favorite/Archived:** Show only favorite or archived documents.
- **Date range:** Created between specific dates.
- **Profile scope:** Limited to current profile (always on).

### 2.3 Search Shortcuts

| Shortcut | Action |
|---|---|
| `Cmd+K` / `Ctrl+K` | Focus search bar. |
| `Esc` | Clear search and close results. |
| `Enter` on result | Open document preview. |
| `Cmd+L` / `Ctrl+L` | Focus chat input (from search results). |

---

## 4. Knowledge AI Chat

### 4.1 Starting a Conversation

1. Go to the **AI Chat** tab in Knowledge Hub.
2. Type your question in the input: `Ask about your documents...`.
3. Press **Enter** or click **Send**.

### 4.2 Query Types

| Query Type | Example | Expected Response |
|---|---|---|
| **Factoid** | "What does the PDF say about AI?" | Grounded answer with source citations. |
| **Summary** | "Summarize this PDF" | Extractive summary of key points. |
| **Comparison** | "Compare these two documents" | Side-by-side comparison of content. |
| **Memory query** | "What do you remember about my project?" | Retrieved memories with provenance. |
| **Insufficient evidence** | "What did I say about quantum computing?" | "I found no relevant documents." |

### 4.2.1 Example Queries

| Query | Response |
|---|---|
| "What does my PDF say about machine learning?" | "Based on your document, machine learning is discussed on pages 2-4. Key points include: [extract]. Source: [document title, page 2]." |
| "Summarize the PDF I imported earlier" | "Summary: The PDF discusses [topics]. Key conclusions: [points]. (sources: doc title, pages 1-3)" |
| "What do you remember about my project?" | "You saved a memory on [date]: '[memory title]' — [content excerpt]. Category: [preference/fact/instruction/style]." |
| "Find information about budget 2024" | "I found these relevant chunks: [results]. Sources: [doc titles, chunk references]." |

### 4.3 Source Citations

Every grounded answer includes:

- **Inline citations:** `[1]`, `[2]` referring to document IDs.
- **Clickable references:** Each citation is a link to the source document in the Knowledge Hub.
- **Page/chunk references:** `Page 2, Chunk 3` included when available.
- **Copy response:** Button to copy the full answer to clipboard.

### 4.4 Insufficient Evidence

When no relevant documents are found:

- System displays: "I found no relevant documents in your knowledge library to answer this question."
- Suggestions:
  - Import more documents.
  - Use broader search terms.
  - Check if documents were properly indexed (look for extraction errors).
- **Never fabricates** an answer or pretends to have knowledge it doesn't have.

### 4.5 Stopping Generation

- Click **Stop generation** during streaming to halt the current response.
- The last complete segment remains visible.

### 4.5 Clearing Conversation

- Click **Clear conversation** to remove all message history.
- This does not delete documents or memories.

---

## 5. Memory Center

### 5.1 Saving Memories

1. Go to the **Memory** tab.
2. Click **Save a memory** (or press `Cmd+M` / `Ctrl+M`).
3. Fill in:
   - **Title:** Short descriptive title (e.g., "AI project notes").
   - **Content:** The information to save (can be multi-paragraph).
   - **Tags:** Optional tags (e.g., `#ai`, `#project-x`, `#important`).
   - **Opt-in consent:** Must be enabled to save (first time requires explicit opt-in).
4. Click **Save**.

**Consent flow (first time):**
- Dialog appears: "Allow Verb to save this information to your knowledge memory?"
- Options: **Save** (opt-in) or **Not now** (memory not stored).
- Consent can be changed later in **Privacy Settings**.

### 5.2 Remembering Commands (Voice/Manual)

| Command | Action |
|---|---|
| "Remember this information" | Saves current context to memory (requires consent). |
| `@verb remember [text]` | Manual command (if voice integration enabled). |

### 5.3 Retrieving Memories

1. Go to the **Memory** tab.
2. Use the search bar to find memories by:
   - Keyword in title or content.
   - Tag filter (click tag buttons).
   - Category filter (Preference, Interest, Instruction, Fact, Style).
   - Date range (newest/oldest).
3. Memories appear as cards with:
   - Title (truncated if long).
   - Content excerpt (first 200 chars).
   - Creation date.
   - Tags (if any).
4. Click a memory to view full content.
5. Use **Filter** to narrow results.

### 5.3.1 Memory Provenance

Each memory shows:
- **When:** Creation date.
- **Who:** User who saved it (or system if auto-derived).
- **Source:** How it was saved (user, conversation, import, auto).
- **Consent:** Whether opt-in was given.

### 5.4 Editing Memories

1. Hover over a memory card.
2. Click **Edit** (pencil icon).
3. Modify title, content, or tags.
3. Click **Save changes**.
4. **Note:** Category and opt-in status cannot be changed after save (preserves consent tracking).

### 5.5 Deleting Memories

1. Hover over a memory card.
2. Click **Delete** (trash icon).
3. Confirm deletion in the prompt.
4. Memory is removed from:
   - Active retrieval indexes.
   - Database storage.
   - Consent history (log entry added: "forget" action).
5. **Backup limitation:** Exported memories prior to deletion are the only copy; deletion is permanent from the system.

### 5.6 Clearing All Memories

1. Go to **Memory** → **Clear all memories**.
2. Confirm in the dialog: "Are you sure? This cannot be undone."
2. All memories are deleted; consent history retained for audit.
3. Storage usage updates to reflect 0 memories.

### 5.7 Memory Retention Settings

- **Default:** 365 days (1 year) from creation.
- **Override:** In **Privacy Settings** → **Retention days**.
- **Expiration:** Expired memories are automatically removed on next retrieval.
- **Permanent:** Set retention to "0" or "never" to keep memories indefinitely (not recommended for privacy).
- **Private windows:** Memories never persist in private mode, regardless of retention setting.

---

## 5.8 Model Manager

### 9.1 Viewing Installed Models

1. Go to the **Models** tab in Knowledge Hub.
2. **Installed models** section shows:
   - `sentence-transformers/all-MiniLM-L6-v2` (384-dim, CPU-only).
   - Status: Ready / Offline / Error.
   - File size: ~95 MB on disk.
   - Last loaded: Timestamp.

### 9.2 Model Statuses

| Status | Meaning | Behavior |
|---|---|---|
| **Ready** | Model cached and functional | Semantic search, RHF, grounded answers work. |
| **Offline** | Model cache missing/expired | Automatic re-download attempt; falls back to keyword-only. |
| **Error** | Model failed to load | Keyword-only mode; check logs for details. |

### 9.3 Downloading / Re-downloading Models

1. If model is **Offline** or **Error**, click **Re-download**.
2. Progress bar shows download status.
3. On completion, status changes to **Ready**.
3. Model is cached locally; no further downloads needed unless cleared.

### 9.4 Unloading / Deleting Models

1. Click **Unload model**.
2. Model pipeline closed; memory freed (~35MB reclaimed).
2. Status changes to **Offline**.
3. To restore: click **Re-download** (model cache preserved on disk).
4. **Note:** Unloading does not delete the model files from disk; they are simply unloaded from memory.

### 9.5 Offline Operation

- Once model is cached (after first download), it works **without internet**.
- Disconnect from Wi-Fi and verify: Knowledge Hub still functions with semantic search.
- If model cache is cleared (or never downloaded), system operates in **keyword-only mode**.
- **No compulsory paid APIs** — model is free Hugging Face download.

---

## 7. Privacy Settings

### 9.1 Knowledge Permissions

- **Allow knowledge storage in private windows:** 
  - **Enabled:** Knowledge documents and memories persist even in private/window-incognito mode (not recommended for privacy).
  - **Disabled (default):** Private windows use ephemeral in-memory partitions; data never persists. This is the default and recommended setting.

### 9.2 Memory Permissions

- **Memory system enabled:** 
  - On (default): Memory system active; memories can be saved with consent.
  - Off: Memory system disabled; no memories can be saved (existing memories still visible but not modifiable).
- **Require opt-in consent for memory storage:**
  - On (default): First-time memory saves require explicit consent dialog.
  - Off: Memories saved automatically (less privacy, more convenience).

### 9.3 Profile Isolation

- Each profile has completely independent:
  - Document library.
  - Memory center.
  - Embedding models (per-profile cache).
  - Search history.
- **Switching profiles:** Clears in-memory caches; knowledge/memories for previous profile remain stored but inaccessible in new profile context until switched back.
- **Private window note:** Even with a normal profile, private windows enforce ephemeral storage.

### 9.4 Storage Management

**Viewing usage:**
- Go to **Privacy** → **Storage management**.
- Shows: Total documents, Total memories, Used storage (KB), Available space.

**Data deletion:**
- **Clear all memories:** Permanent deletion (with confirmation).
- **Delete individual documents:** From Document Library → select document → Delete.
- **Export data:** Memory Center → Export memories as JSON (downloadable backup).

### 9.5 Data Deletion Confirmation

- All deletion actions require explicit confirmation.
- Deleted memories are removed from retrieval indexes immediately.
- Database rows are deleted on next garbage collection (or immediately via `VACUUM`).
- **Backup recommendation:** Export memories before bulk deletion if you want to keep a copy.

---

## 8. Voice Integration

### 8.1 Voice Commands for Knowledge

The following voice commands integrate with the Knowledge Hub (Phase 7 voice architecture must be enabled):

| Command | Action | Requires Consent |
|---|---|---|
| "Find my notes about [topic]" | Opens Knowledge Hub search with that query | No. |
| "Summarize this PDF" | Opens AI Chat with PDF context | No. |
| "Compare these two documents" | Opens AI Compare view | No. |
| "What do you remember about my project?" | Opens Memory Center with relevant memories | No. |
| "Remember this information" | Saves current context to memory | **Yes** (opt-in consent). |
| "Forget this information" | Removes memory from indexes | **Yes** (confirmation). |
| "Search my knowledge library" | Focuses Knowledge Hub search | No. |
| "Read the answer aloud" | TTS reads last AI Chat response | No. |

### 8.2 Multilingual Command Routing

Commands support English, Hindi, and Marathi (switch language in Settings → Language):

| Language | Example Command | Action |
|---|---|---|
| **English** | "Find my notes about AI" | Knowledge search. |
| **Hindi** | "AI पर अपने नोट्स ढूंढो" | ज्ञान खोज (Knowledge search). |
| **Marathi** | "AI विषयाखाली नोट्स शोधा" | ज्ञान शोध (Knowledge search). |

### 8.3 Guard and Safe Mode Preservation

- **Guard mode:** All consequential actions (remember/forget) require explicit approval.
- **Safe mode:** Restricts access to certain features if security risk detected.
- **Private-window restrictions:** Knowledge retrieval never persists in private mode; commands behave accordingly.
- **Autopilot approval gates:** Preserved — knowledge retrieval does not grant execution permissions for Autopilot actions.

### 8.4 Voice Command Troubleshooting

| Issue | Cause | Fix |
|---|---|---|
| Command not recognized | Voice not enabled | Enable in Settings → Voice. |
| No knowledge results | No documents imported | Import documents first. |
| "Model not available" | Embedding model offline | Wait for auto-reconnect or re-download. |
| Private window commands fail | Privacy enforcement | Normal window required for persistence. |

---

## 9. Troubleshooting

### 9.1 Common Issues

| Issue | Cause | Solution |
|---|---|---|
| "Model not available" error | Model cache corrupted or missing | Click **Re-download** on Models tab; or run `hf download sentence-transformers/all-MiniLM-L6-v2` via terminal. |
| Search returns no results | No documents imported | Import documents via Drag & Drop or File → Import Knowledge. |
| Semantic search falls back to keyword | Model inference error | Check CPU compatibility; model should work on Intel Mac CPU-only. |
| Extraction error on PDF | Corrupted PDF or unsupported format | Try a different PDF; ensure file is not password-protected. |
| Memory won't save | Consent not given | Enable consent in Privacy Settings → Consent controls. |
| Private window won't save memories | Privacy enforcement | Normal window required; private windows are ephemeral by design. |
| Search very slow (>1s) | Too many documents indexed | Consider archiving old documents or increasing hardware. |
| AI Chat gives generic answer | No relevant documents in library | Import more documents or use broader search terms. |

### 9.2 Performance Issues

| Symptom | Likely Cause | Remedy |
|---|---|---|
| Slow embedding generation | Model on CPU, large texts | Accept ~20-40ms per sentence; batch sentences for speedup. |
| High RAM usage (>500MB) | Many documents with embeddings | Expected: ~150 bytes per embedding; ~620MB for 100 docs. Consider archiving old docs. |
| Browser unresponsive during indexing | Main thread blocking | Ensure using Electron 45.7.0+; indexing runs in worker threads; restart app if stuck. |
| Search latency spikes | Linear scan with many vectors | Consider reducing indexed documents; future ANN library (v2). |

### 9.3 Resetting the Knowledge System

To completely reset all knowledge and memories:

1. Go to **Privacy Settings** → **Clear all memories** (confirm).
2. Go to **Documents** → Select all → **Delete** (confirm).
3. Go to **Models** → **Unload model** (optional).
4. Restart VERB Browser.
5. All data is cleared; system returns to fresh state as if first launch.

### 9.4 Getting Support

- **In-app:** Help → Send feedback (includes diagnostics, anonymized).
- **Community:** Verb Browser forum (verb-browser.forum.example).
- **Bug reports:** GitHub Issues (verb-browser/verb-browser).
- **Security issues:** Report to security@verb-browser.example (encrypted preferred).

---

## 10. Known Limitations (User-Facing)

| Limitation | Workaround |
|---|---|
| Scanned PDFs: no text extraction | Use external OCR tools; import resulting text file (.txt) instead. |
| DOCX/HTML not supported | Import content as .txt or .md; convert via external tools. |
| No standalone LLM generation | System provides grounded passages + citations; LLM must be integrated separately. |
| Hindi/Marathi embedding accuracy | English fully verified; other languages have reduced accuracy (acceptable for keyword routing). |
| Model download required for semantic search | First-time download ~3.5s; thereafter offline (cached). |
| 50MB file size limit | Split large files; use TXT/MKD versions if available. |
| Private windows: no persistence | Use normal window for persistent knowledge; private mode is ephemeral only. |
| Offline operation: requires prior model cache | First use needs internet; subsequent uses offline. |

---

## 11. Updating to Future Versions

- **Version 1.0 → 1.1:** Planned DOCX/HTML support, improved multilingual embeddings.
- **Data compatibility:** Knowledge database schema is backward-compatible within v1.x series.
- **Migration:** No manual migration needed; updates overwrite in-place.
- **Backup before updating:** Export memories as JSON (Memory Center → Export) before major version updates.

---

## 12. Licensing and Attribution

- **VERB Browser:** Private & Proprietary Source Code (© Sumit Jagtap).
- **pdfjs-dist:** Used for PDF text extraction. Apache 2.0 License.
- **@huggingface/transformers:** Used for local embeddings. MIT License.
- **sentence-transformers/all-MiniLM-L6-v2:** Model source. MIT License.
- **All third-party licenses:** See `packages/knowledge-engine/LICENSE` and `packages/voice-engine/LICENSE`.

**No compulsory paid APIs, subscriptions, or cloud services.** ₹0 budget maintained.

---

## 13. Updating to Future Versions

- **Version 1.0 → 1.1:** Planned DOCX/HTML support, improved multilingual embeddings.
- **Data compatibility:** Knowledge database schema is backward-compatible within v1.x series.
- **Migration:** No manual migration needed; updates overwrite in-place.
- **Backup before updating:** Export memories as JSON (Memory Center → Export) before major version updates.

---

---
