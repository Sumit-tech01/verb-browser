# Verb. — *The browser that does.*

> **Browse. Speak. Delegate. Done.**

Verb is a local-first agentic AI web browser created by **Sumit Jagtap** ([verb.sumitjagtap.dev](https://verb.sumitjagtap.dev)).

- **Model:** Freeware, local-first AI by default, private proprietary source code.
- **Current Stage:** Phase 6 — Verb Guard Hardening & Autonomous Agent Reliability (`apps/desktop`, `@verb/permission-engine`, `@verb/agent-engine`, `@verb/security`, `@verb/database` Migration `v5`).

## Documentation

- [AGENTS.md](./AGENTS.md) — Permanent engineering & security rules
- [Product Requirements (PRD)](./docs/PRD.md)
- [System Architecture](./docs/architecture/ARCHITECTURE.md) ([Database Schema](./docs/architecture/DATABASE_SCHEMA.md), [Profile Isolation](./docs/architecture/PROFILE_ISOLATION.md), [Session Restoration](./docs/architecture/SESSION_RESTORATION.md), [AI Runtime](./docs/architecture/AI_RUNTIME.md), [Model Manager](./docs/architecture/MODEL_MANAGER.md), [Inference Worker](./docs/architecture/INFERENCE_WORKER.md), [Resource Management](./docs/architecture/RESOURCE_MANAGEMENT.md), [Intelligence Engine](./docs/architecture/INTELLIGENCE_ENGINE.md), [Context Engine](./docs/architecture/CONTEXT_ENGINE.md), [Conversation Storage](./docs/architecture/CONVERSATION_STORAGE.md), [Source Grounding](./docs/architecture/SOURCE_GROUNDING.md), [Agent Engine](./docs/architecture/AGENT_ENGINE.md), [Agent State Machine](./docs/architecture/AGENT_STATE_MACHINE.md), [Browser Tool Registry](./docs/architecture/BROWSER_TOOL_REGISTRY.md), [Task Authorization](./docs/architecture/TASK_AUTHORIZATION.md), [Task Verification](./docs/architecture/TASK_VERIFICATION.md), [Agent Persistence](./docs/architecture/AGENT_PERSISTENCE.md), [Verb Guard](./docs/architecture/VERB_GUARD.md))
- [Security & Privacy Architecture](./docs/security/SECURITY.md), [Phase 2 Review](./docs/security/PHASE2_SECURITY_REVIEW.md), [Phase 3 Review](./docs/security/PHASE3_SECURITY_REVIEW.md), [Phase 4 Review](./docs/security/PHASE4_SECURITY_REVIEW.md), [Phase 5 Threat Model](./docs/security/PHASE5_THREAT_MODEL.md), [Phase 5 Security Review](./docs/security/PHASE5_SECURITY_REVIEW.md), [Phase 6 Threat Model](./docs/security/PHASE6_THREAT_MODEL.md), [Phase 6 Security Review](./docs/security/PHASE6_SECURITY_REVIEW.md), [Approval Security](./docs/security/APPROVAL_SECURITY.md), [Capability Model](./docs/security/CAPABILITY_MODEL.md), [Data-Flow Policy](./docs/security/DATA_FLOW_POLICY.md), [Prompt-Injection Evaluation](./docs/security/PROMPT_INJECTION_EVALUATION.md), [Incident Response](./docs/security/INCIDENT_RESPONSE.md), [IPC Audit](./docs/security/IPC_AUDIT.md), [Dependency Audit](./docs/security/DEPENDENCY_AUDIT.md) & [Secure Update Design](./docs/security/SECURE_UPDATE_DESIGN.md)
- [Design System](./docs/DESIGN_SYSTEM.md)
- [Roadmap](./docs/ROADMAP.md)
- [Test Matrix](./docs/TEST_MATRIX.md)
- [Progress Tracker](./docs/PROGRESS.md)
- [Authentication Matrix](./docs/compatibility/AUTHENTICATION_MATRIX.md) & [Website Compatibility](./docs/compatibility/WEBSITE_COMPATIBILITY.md)
- [Model Comparison](./docs/research/MODEL_COMPARISON.md)
- [Phase 6 Agent Evaluation](./docs/benchmarks/PHASE6_AGENT_EVALUATION.md) & [Browser Baseline](./docs/benchmarks/PHASE6_BROWSER_BASELINE.md)
- [Phase 1–6 Reports](./docs/reports/PHASE6_REPORT.md)
- [Research Suite](./docs/research/) & [Architecture Decision Records](./docs/decisions/)

## Commands

```bash
# Install workspace dependencies (Corepack pins pnpm@10.34.10)
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm install

# Launch Verb Desktop in development mode
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm dev

# Run lint, typecheck, all unit tests, and production desktop build
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm lint
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm typecheck
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm test
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm build

# Run E2E smoke, Phase 2/3 E2E, & benchmark suites against built desktop app
node tests/end-to-end/desktop-smoke.mjs
node tests/end-to-end/phase2-e2e.mjs
node tests/end-to-end/phase3-e2e.mjs
node tests/end-to-end/phase4-e2e.mjs
node tests/end-to-end/phase5-e2e.mjs
node tests/end-to-end/phase6-e2e.mjs
node tests/end-to-end/benchmark-phase3-browser.mjs
node tests/end-to-end/benchmark-phase4-models.mjs
node tests/end-to-end/benchmark-phase5-agent.mjs
node tests/end-to-end/benchmark-phase6-agent.mjs

# Package unpacked desktop app directory (macOS Intel darwin-x64)
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm --filter @verb/desktop pack:dir

# Phase 0 feasibility prototype regression suite
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm prototype:lint && COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm prototype:verify
```
