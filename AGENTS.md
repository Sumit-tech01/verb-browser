# AGENTS.md — Permanent Engineering & Development Rules for Verb.

**Product:** Verb. — *"The browser that does."*  
**Founder:** Sumit Jagtap  
**License Model:** Private & Proprietary Source Code (`verb-browser`)  

> **Development environment:** Verb is developed using OpenCode. This is a developer tooling choice only; the shipped product has no runtime dependency on OpenCode, Antigravity, or any founder account.

These rules apply permanently to every human and AI agent working in this repository.

---

## 1. Non-Negotiable Product Constraints

1. **Zero compulsory paid APIs or AI subscriptions.** Verb runs local-first AI by default.
2. **No user registration required** and **no runtime dependency on any founder Antigravity account**.
3. **Traditional browsing must remain 100% operational** without AI models installed.
4. **Private proprietary source code.** Never publish source code, secrets, `.env` values, or signing keys to public repositories (`verb-releases`).
5. **Respect third-party licenses.** Never introduce GPL/AGPL runtime dependencies into proprietary app bundles.
6. **Agent Containment:** Autonomous actions are strictly restricted to Verb's browser environment. Never grant the AI unrestricted terminal, OS filesystem, or arbitrary JavaScript execution (`Runtime.evaluate` exposed to LLM).
7. **Authentication & Access Integrity:** Never bypass website login walls, CAPTCHAs, or access restrictions. Passwords, OTPs, and payment credentials stay under direct user control and out of LLM context/AI memory.
8. **Zero Fabrication:** Never fabricate execution results, fake progress bars, fake test passes, or fake benchmarks. Document real limitations honestly.
9. **Explicit Consequential Approvals:** Actions with external side effects (sending emails/messages, posting publicly, submitting forms/job applications, financial transactions, deleting data, uploading sensitive files) require explicit approval bound to `(actionType, targetOrigin, exactPayloadHash)`.
10. **Privacy by Architecture:** Zero default telemetry. Private browsing never persists into AI memory, history, or embeddings.

---

## 2. Mandatory Pre-Implementation Checklist

Before every implementation phase or feature:
1. Inspect existing files in the target package(s).
2. Check `docs/architecture/ARCHITECTURE.md` and relevant `docs/decisions/ADR-*.md`.
3. Review previous test results and `docs/PROGRESS.md`.
4. Identify package and third-party license dependencies.
5. Identify security boundaries and threat vectors (`docs/security/SECURITY.md`).
6. Define the exact scope (no unrequested scope creep).
7. Define measurable acceptance criteria (`docs/TEST_MATRIX.md`).
8. Create a concise implementation plan before editing code.

---

## 3. Coding Standards

- Write modular TypeScript with strict typing (`strict: true`, Zod validation across IPC & tool boundaries).
- Reuse existing workspace packages (`packages/*`); do not duplicate logic or create empty placeholder directories.
- Validate all external inputs (IPC payloads, URLs, CDP responses, model outputs, SQLite queries).
- Handle errors explicitly—never swallow errors silently or mark failed steps as completed.
- Keep Electron security invariants intact: `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`, strict CSP, `event.senderFrame` verification on every IPC handler.
- Preserve existing comments/docstrings unless modifying the documented behavior.
- Do not install paid dependencies or enable auto-billing cloud services.
- Keep documentation (`docs/PROGRESS.md`, `docs/architecture/`, `docs/TEST_MATRIX.md`) synchronized with actual code.

---

## 4. Mandatory Post-Implementation Verification

After every implementation unit:
1. Run lint checks.
2. Run TypeScript type checks.
3. Run relevant automated tests (unit, integration, security regression).
4. Launch the actual Electron application where GUI/display is available and test real user workflows.
5. Inspect application logs and error outputs.
6. Review Electron IPC, navigation, and agent security boundaries.
7. Document **actual observed results** and **unresolved limitations/gaps**.
8. Update `docs/PROGRESS.md` honestly (remember: `Implemented` ≠ `Tested` ≠ `Released`).
9. Create a descriptive local Git commit (never `git push`, publish releases, or deploy to Cloudflare Pages without explicit founder authorization).
10. If a required OS, hardware device, or external website is unavailable, report the exact verification gap—never claim untested functionality works.
