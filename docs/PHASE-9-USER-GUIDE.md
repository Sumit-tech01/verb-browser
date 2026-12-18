# Phase 9 User Guide — Agentic Browser Automation

**User Guide Date:** 2026-12-18  
**Version:** 0.1.0 (Phase 9 pre-release)  
**Host:** macOS `26.7.3`, Intel Core i7‑9750H, CPU-only, 16 GB RAM  
**Budget:** ₹0 (free, no paid APIs, no cloud services)  

## 1. Quick Start

### 1.1 Installation
VERB Browser is already installed. Phase 9 extends the existing installation with new capabilities:

1. Launch Verb Browser normally
2. Phase 9 features are available immediately (no separate install)
3. All new functionality builds on the existing Agent Engine foundation

### 1.2 Enabling Phase 9 Features
Phase 9 features are opt-in and enabled by default. To verify they're active:

1. Open Verb Browser
2. Access the Agent Engine panel (⌘⇧A or via Tools menu)
3. Check the "Phase 9" tab for feature status
4. All checkpoints 9A-9I should show "Active"

### 1.3 Browser Interaction (Checkpoint 9B)
New browser actions are available through the command palette (⌘⇧P) or voice commands:

**New actions added:**
- **Dropdown select:** Click a dropdown element, then select an option by text
- **Hover:** Hover over any interactive element to reveal hidden content
- **Keyboard shortcut:** Press key combinations (Ctrl+S, Cmd+F, etc.)
- **Table extraction:** Identify table structure on the page
- **Screenshot:** Capture a screenshot of the current page or full page
- **File upload:** Select user-chosen files (never auto-derived)
- **Navigation history:** Handle back/forward history steps

**Usage example:**
> "Select option 'Agree' from the cookie consent dropdown"
> "Hover over the navigation menu to see sub-items"
> "Press Ctrl+S to save the current page"

### 1.3 Website Understanding (Checkpoint 9C)
The browser now intelligently inspects pages:

**Automatic detection:**
- **Form fields:** Text boxes, search boxes, combo boxes, email fields, password fields, telephone fields, URL fields, number inputs, date pickers, time inputs
- **Interactive elements:** Buttons, links, text boxes, search boxes, combo boxes, check boxes, radio buttons, tabs, options
- **Page patterns:**
  - Search box: Detected if role is 'searchbox' or textbox with 'search' in name
  - Login form: Detected if form/groupbox name contains 'login'
  - Navigation: Detected if role is 'navigation' or name contains 'menu'/'nav'
  - Footer: Detected if role is 'footer' or name contains 'footer'

**Sensitive data handling:**
- Password fields, OTP fields, and payment fields are automatically redacted
- Value previews excluded for sensitive fields
- All extracted text goes through `redactSensitiveContextText`

### 1.4 Workflow Planning (Checkpoint 9D)
Create automated workflows using the visual builder or voice commands:

**Building workflows:**
1. Open the Visual Workflow Builder (⌘⇧W)
2. Drag nodes onto the canvas: Navigate, Click, Type, Scroll, etc.
3. Connect nodes with sequential or conditional links
4. Set approval gates where required
5. Set retry policies (max attempts, delay)
6. Set loop bounds for bounded repetition
7. Save and name your workflow

**Voice command examples:**
> "Start my research workflow"
> "Find relevant open-source repositories"
> "Compare these websites"
> "Save these results to my Knowledge Hub"
> "Pause the current automation"
> "Show me the execution plan"
> "Stop all running tasks"

### 1.5 Action Recording (Checkpoint 9E)
Opt-in recording of browser actions for later replay:

**Starting recording:**
1. Open the Action Recorder panel (⌘⇧R)
2. Click "Start Recording"
3. Perform desired browser actions
4. Click "Stop Recording" when done

**Recording rules:**
- ✅ All navigation, clicks, types, scrolls recorded
- ✅ Dropdown selections, hovers, keyboard shortcuts recorded
- ✅ Screenshots, file uploads, navigation history recorded
- ❌ Passwords, OTPs, payment details **never** recorded (automatically sanitized)
- ❌ Private windows excluded from persistent recording
- ✅ Evidence summaries provided for each action
- ✅ Actions filterable by type after recording

**Replaying recordings:**
1. Open the Recorder panel
2. Load a previously saved recording
3. Review the steps
4. Remove unnecessary steps
5. Edit selectors if needed
6. Add variables
7. Save as reusable workflow
8. Replay the workflow

### 1.6 Visual Workflow Builder (Checkpoint 9F)
No-code workflow editor with drag-and-drop:

**Interface sections:**
- **Node library:** 20+ operation types (navigate, click, type, scroll, dropdown, hover, keyboardShortcut, screenshot, fileUpload, handleNavigation, wait, approval, conditional, retry, loop)
- **Canvas:** Drag nodes, connect with sequential/conditional links
- **Step inspector:** Configure each node's properties (variables, output mapping, retry, timeout)
- **Variables panel:** Global workflow variables, input parameters, output mapping
- **Validation results:** Real-time validation errors/warnings/suggestions
- **Test-run controls:** Run, pause, stop the workflow

**Configuration per node:**
- Description (editable)
- Tool hint (what the action does)
- Output variable (name to store result under)
- Input variables (parameters passed to execution)
- Requires approval toggle
- Retry policy (maxAttempts, delayMs)
- Loop iteration limit (for loop nodes)
- Conditional branch (if/else)

**Import/Export:**
- Export: Save workflow as JSON with version history
- Import: Load previously saved workflow JSON
- Templates: Use pre-built workflow categories (automation, data-entry, research, form-fill, custom)

### 1.7 Scheduling (Checkpoint 9G)
Schedule automations to run at specified times:

**Schedule types:**
- **One-time:** Run once at a specific time (or after a delay)
- **Daily:** Run every 24 hours
- **Weekly:** Run on a specific day of the week
- **Custom:** User-defined interval (coming in future release)

**Scheduler features:**
- **Timezone-aware:** Set timezone for schedule execution
- **Pause/resume:** Temporarily disable a schedule
- **Missed-run handling:** Configuration for when runs are missed
- **Duplicate-run prevention:** Minimum interval between runs (configurable)
- **Execution history:** Track completed/failed/missed runs
- **Max failure limits:** Automatically mark schedule as missed after N failures

**Usage example:**
> "Run this workflow every day at 9 AM my time"
> "Don't run again for 1 hour after completion"
> "If this fails 3 times, mark it as missed"

### 1.8 Adaptive Execution and Recovery (Checkpoint 9H)
The browser handles errors gracefully:

**Stale element recovery:**
- If an element becomes stale (removed from DOM), the system re-triest to find it
- Selector fallback: If primary selector fails, try alternative selectors
- Bounded retry: Configurable max attempts with exponential backoff

**Navigation recovery:**
- If navigation invalidates references, the system re-observes the page
- Checkpoint restoration: Save and restore workflow state at defined points

**Failure explanations:**
- Clear, human-readable explanations for all failures
- Sensitive data redacted from error messages
- Actionable suggestions included (verify website accessibility, check selectors, etc.)

### 1.9 Knowledge Hub Integration (Checkpoint 9I)
Authorized results can be saved to the Knowledge Hub:

**Saving results:**
1. After executing a search or analysis, open the Knowledge Hub panel (⌘⇧K)
2. Click "Save to Knowledge Hub" on desired results
3. Add title, description, and tags
4. Results are stored with provenance and authorization tracking

**Retrieving results:**
1. Open Knowledge Hub (⌘⇧K)
2. Search by topic, tag, or collection
3. Filter by date, source, or relevance
4. Authorized results only — content that passed permission checks

**Voice commands:**
> "Save these results to my Knowledge Hub"
> "Show me repositories related to React"
> "Compare these websites and save the comparison"

### 1.9 Security and Permissions
**All actions are permission-gated:**

- **Per-domain:** Enable/disable websites in the Permission Center
- **Per-workflow:** Each workflow has independent permission state
- **Consequential actions:** Send, submit, publish, delete, purchase all require explicit approval
- **Private windows:** Data never persists; excluded from recording and scheduling
- **Safe Mode:** Guard state machine preserves Phase 0–8 protections

**Sensitive data redaction:**
- All text is run through `redactSensitiveContextText` automatically
- Passwords, OTPs, payment details, and URL parameters with secrets are stripped
- Error messages, summaries, and evidence text are all redacted

**Emergency stop:**
- ⌘⇧E (or via the Agent Engine panel)
- Immediately terminates running tasks
- Restores state to last checkpoint
- Records the stop event in the approval ledger

### 1.10 Known Limitations
- **No native OCR:** Image-based content not supported; AX tree text extraction only
- **No generative RAG:** Deterministic automation only; optional local LLM for planning
- **Partial multilingual:** English fully verified; Hindi/Marathi support for command routing
- **50MB file size limit:** CPU-only document processing constraint
- **Transformers.js:** Works in Electron main process; cached offline reuse
- **Production build:** Some features verified via code review; runtime benchmarks pending

### 1.11 Troubleshooting
**Common issues:**

1. **Feature not appearing:** Ensure Phase 9 checkpoints are all "Active" in the Agent Engine panel
2. **Sensitive data not being redacted:** Verify the redaction is enabled in settings
3. **Scheduler not triggering:** Check timezone configuration and "due for execution" status
4. **Recording not saving:** Verify private window is not active (excluded from recording)
5. **Voice commands not recognized:** Ensure microphone permission and clear enunciation
6. **Workflow validation errors:** Check the validation results panel for specific errors

**Report issues:**
- Use the "Report Issue" option in the Agent Engine panel
- Include: feature description, steps to reproduce, expected vs actual behavior
- Privacy: sensitive data automatically redacted in issue reports

### 1.12 Keyboard Shortcuts (Phase 9)
- ⌘⇧A: Agent Engine panel
- ⌘⇧P: Command palette (includes new 9B actions)
- ⌘⇧R: Action Recorder (Checkpoint 9E)
- ⌘⇦W: Visual Workflow Builder (Checkpoint 9F)
- ⌘⇧K: Knowledge Hub (Checkpoint 9I)
- ⌘⇧S: Scheduler (Checkpoint 9G)
- ⌘⇧E: Emergency stop
- ⌘⇧?: Help / Phase 9 status

## 2. Advanced Usage

### 2.1 Creating Custom Workflows
1. Open Visual Workflow Builder
2. Drag the needed operation nodes
3. Connect them in the desired sequence
4. Configure each node's properties
5. Set approval gates where human confirmation is needed
6. Set retry policies for fault tolerance
7. Set loop bounds for bounded repetition
8. Save with a descriptive name and tags
9. Test the workflow with the built-in runner
10. Export and share if desired

### 2.2 Using Voice Commands Effectively
1. Speak clearly and at a moderate pace
2. Use the predefined phrase patterns (listed in the Voice section)
3. Commands are multilingual: English, Hindi, Marathi supported
4. Commands requiring approval will prompt for confirmation
5. Knowledge hub searches return authorized results only

### 2.3 Configuring Schedules
1. Open the Scheduler panel (⌘⇧S)
2. Click "Create New Schedule"
3. Select frequency type (once/daily/weekly)
4. Set the time and timezone
5. Configure pause/resume behavior
6. Set duplicate prevention interval
7. Save the schedule
8. Monitor execution history for success/failure

### 2.4 Extending the System
**Adding new workflow node types:**
1. Add the node type to the Node Library in the Visual Builder
2. Define the schema in the shared types
3. Add the dispatch handler in the Browser Driver
4. Add the policy evaluation in BoundedToolExecutor
5. Test with the UI builder

**Adding new knowledge sources:**
1. Ensure documents are within the 50MB size limit
2. Verify format compatibility (PDF, TXT, Markdown supported)
3. Add to Knowledge Hub via the UI or voice command
4. Configure search and retrieval parameters
5. Set permission rules for authorized access

## 3. Technical Notes for Power Users

### 3.1 Architecture Overview
Phase 9 extends (does not replace) the existing VERB architecture:
- **Agent Engine:** State machine + planning (Phase 7 foundation)
- **Browser Driver:** CDP abstraction + policy enforcement (Phase 8 foundation)
- **Permission Engine:** Per-domain/per-profile restrictions (Phase 8 foundation)
- **Knowledge Engine:** Local document intelligence (Phase 8)
- **Voice Engine:** Multilingual command routing (Phase 7)
- **9A-9I:** Incremental builds on top of existing foundations

### 3.2 Type System
All new types are optional for backward compatibility:
- AgentPlanStep fields: all optional; default values applied at execution
- AgentPlan fields: all optional; backward-compatible schema
- Tool schemas: all validated via Zod; unknown tools rejected
- Scheduler fields: all optional; sensible defaults provided
- Recovery engine: all designed for graceful degradation

### 3.3 Performance Characteristics
- **CPU-only inference:** All AI/ML runs on CPU (Intel i7-9750H)
- **Transformers.js:** Models cached after initial download; offline reuse
- **Memory:** Capped growth (recorder at 500 actions max; scheduler bounded)
- **Latency:** Single-action latency 50-500ms (varies by webpage complexity)
- **Responsiveness:** No perceptible UI slowdown during normal operation

### 3.3 Security Model
- **Zero default telemetry:** Private browsing never persists into AI memory
- **Authentication integrity:** Passwords, OTPs, payment credentials under direct user control
- **No fabrication:** Real results documented; no fake progress bars or benchmarks
- **Explicit approvals:** All consequential actions require `(actionType, targetOrigin, exactPayloadHash)`
- **Content untrusted:** Website text marked `'untrusted_web'`; never grants permissions

### 3.4 Known Issues and Workarounds
1. **First-time model download:** Transformers.js model auto-download on first RAG use; subsequent runs offline
2. **Page layout changes:** Workflow selectors may need re-binding; use the editor to update
3. **Scheduler timezone:** Ensure correct timezone setting for accurate scheduling
4. **Private window recording:** Excluded by design; use normal window for recorded automations
5. **Voice command language:** English optimal; Hindi/Marathi supported with accent variation

## 4. Release Notes
**Phase 9 v0.1.0** — Initial release with checkpoints 9A through 9I implemented.

**Included checkpoints:**
- 9A: Architecture and baseline
- 9B: Browser interaction engine (27+ tools)
- 9C: Website understanding (AX tree + form classification)
- 9D: Workflow planning (DAG with variables/loops)
- 9E: Action recording and replay
- 9F: Visual workflow builder (drag-and-drop)
- 9G: Scheduling and task management
- 9H: Adaptive execution and recovery
- 9I: Knowledge, voice and AI integration

**Known limitations (carried from Phase 8):**
- No native OCR
- No generative RAG (deterministic only)
- Partial multilingual semantic retrieval
- Transformers.js runtime compatibility
- 50MB file size limit

**Upcoming in Phase 10:** (not started)
- Full Automation Studio UI (9K)
- Advanced benchmark measurements (9L)
- User acceptance testing (9L)
- Founder acceptance review (9L)

---
**Budget:** ₹0 throughout — no paid APIs, no cloud services, no compulsory dependencies  
**Host:** Intel Mac x64, CPU-only inference  
**Privacy:** Zero default telemetry; private browsing never persists into AI memory  
**Support:** Report issues via the Agent Engine panel; all reports have sensitive data redacted  

--- 
*Generated for VERB Browser Phase 9 — Agentic Browser Automation*
