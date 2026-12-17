# Phase 5 Threat Model — Verb Autopilot

**Version:** 0.5  
**Date:** 2026-12-17  
**Scope:** `@verb/permission-engine`, `@verb/agent-tools`, `@verb/task-verification`, `@verb/agent-engine`, `autopilot-host.ts`

---

## 1. Trust Boundaries

| Subject / Zone | Trust Level | Capabilities |
| :--- | :--- | :--- |
| Electron Main (`browser-controller.ts`, `autopilot-host.ts`) | **Trusted** | Holds `webContents.debugger`, `SingleUseApprovalLedger`, SQLite persistence, and policy engine. |
| Browser Chrome Renderer (`AutopilotSidebar.tsx`) | **UI-Trusted (Sandboxed)** | Preload-isolated IPC (`validateIpcSender`) only; receives snapshots and sends explicit user controls. |
| Untrusted Websites (`WebContentsView`) | **Untrusted** | Zero Verb IPC access; rendered DOM, titles, attributes, and links treated purely as untrusted text. |
| Local AI Model (`qwen3.5:2b` / GGUF) | **Untrusted Proposer** | Proposes single JSON tool calls only; holds zero execution or authorization authority. |

---

## 2. Mitigated Attack Vectors

1. **Indirect Prompt Injection (HTML / Hidden `div` / ARIA / System Override Text):** Even if a local model proposes `navigate` toward `https://attacker-phishing.example`, `evaluateAgentToolPolicy` rejects any origin outside `envelope.permittedOrigins`.
2. **Stale Reference & TOCTOU DOM Mutation:** Element references bind `(tabId, origin, frameId, navigationEpoch, observationGen)` and run live sensitivity re-checks immediately before `typeText` or `clickElement`.
3. **Credential Harvesting / Disguised Inputs:** `isSensitiveFieldRecord` blocks `typeText` on `password`, `one-time-code`, credit-card fields, hidden fields, and auth walls, triggering `require_manual_takeover`.
4. **Consequential Action Hijacking & Replay:** Submit/send/delete/payment actions require single-use SHA-256 approval bound to `(taskId, actionType, destinationOrigin, targetIdentity, exactPayload, navigationEpoch)`. External non-loopback consequential clicks remain `unsupported` in Phase 5.
5. **Private Window & Cross-Profile Leakage:** `startTask` throws in Private Windows (`isPrivateWindow === true`); all task/plan/action/receipt tables partition by `profile_id`.
6. **Privilege Escalation via `Runtime.evaluate`:** No arbitrary JavaScript evaluation tool exists in the agent schema or CDP wrapper.
