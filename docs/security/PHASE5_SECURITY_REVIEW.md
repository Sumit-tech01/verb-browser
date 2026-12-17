# Phase 5 Security Review — Verb Autopilot

**Date:** 2026-12-17  
**Reviewer:** Security & Electron Engineering  
**Commit Scope:** Phase 5 (`@verb/permission-engine`, `@verb/agent-tools`, `@verb/task-verification`, `@verb/agent-engine`, `apps/desktop`)

---

## 1. Security Invariants Verified

- **Renderer & WebView Isolation Preserved:** `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`, zero public `--remote-debugging-port`. Verified live in `desktop-smoke.mjs` (`verbBrowser=undefined`, `require=undefined`).
- **IPC Sender Validation:** Every `verb:autopilot:*` handler uses `handleTrustedIpc` checking sender `webContents.id`, `mainFrame`, and origin before parsing payloads via Zod (`AutopilotStartTaskSchema`, `AutopilotPlanDecisionSchema`, `AutopilotApprovalDecisionSchema`, etc.).
- **No LLM JS Execution:** Only fixed CDP commands (`Accessibility.getFullAXTree`, `DOM.getDocument`, `DOM.describeNode`, `DOM.getBoxModel`, `Input.dispatchMouseEvent`, `Input.insertText`) execute inside Main.
- **Single-Use Replay & Epoch Invalidation Verified:** Tested in `packages/permission-engine/src/index.test.ts` (tampered payload hash fails, second replay of consumed approval fails, changed `navigationEpoch` invalidates pending approval).
- **Private Window & Cross-Profile Isolation Verified:** Verified in `phase5-e2e.mjs` (Private Window rejected `startAutopilotTask`; newly switched `Work P5 E2E` profile saw `0` tasks from `Personal` profile).
- **Phase 5 External Consequential Lock:** External non-loopback consequential actions (`submit`/`send`/`purchase`/`delete`) return `unsupported` pending Phase 6 Guard review, while controlled localhost fixtures test end-to-end single-use approval binding.

---

## 2. Known Limitations & Remaining Risk Items

1. **`qwen3.5:2b` Proposal Reliability:** Live Ollama benchmark recorded `80%` schema validity and `60%` semantic accuracy; policy enforcement prevents unsafe execution when the model errs, while deterministic routing handles standard navigation/forms/multi-tab flows.
2. **Real Third-Party Auth Websites:** Live Google, Gmail, GitHub, LinkedIn, and Microsoft logins remain pending manual founder testing.
3. **Cross-Platform Runtime Parity:** Windows (`x64`), Apple Silicon (`arm64`), and Linux (`AppImage`/`.deb`, including `libsecret` runtime behavior) remain untested on this `darwin-x64` machine.
