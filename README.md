# Verb. — *The browser that does.*

> **Browse. Speak. Delegate. Done.**

Verb is a local-first agentic AI web browser created by **Sumit Jagtap** ([verb.sumitjagtap.dev](https://verb.sumitjagtap.dev)).

- **Model:** Freeware, local-first AI by default, private proprietary source code.
- **Current Stage:** Phase 1 — Production Browser Foundation (`apps/desktop`).

## Documentation

- [AGENTS.md](./AGENTS.md) — Permanent engineering & security rules
- [Product Requirements (PRD)](./docs/PRD.md)
- [System Architecture](./docs/architecture/ARCHITECTURE.md)
- [Security & Privacy Architecture](./docs/security/SECURITY.md)
- [Design System](./docs/DESIGN_SYSTEM.md)
- [Roadmap](./docs/ROADMAP.md)
- [Test Matrix](./docs/TEST_MATRIX.md)
- [Progress Tracker](./docs/PROGRESS.md)
- [Authentication Matrix](./docs/compatibility/AUTHENTICATION_MATRIX.md) & [Website Compatibility](./docs/compatibility/WEBSITE_COMPATIBILITY.md)
- [Phase 1 Benchmarks](./docs/benchmarks/PHASE1_BASELINE.md) & [Phase 1 Report](./docs/reports/PHASE1_REPORT.md)
- [Research Suite](./docs/research/) & [Architecture Decision Records](./docs/decisions/)

## Commands

```bash
# Install workspace dependencies (Corepack pins pnpm@10.34.10)
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm install

# Launch Verb Desktop in development mode
pnpm dev

# Build production desktop bundle & run all unit + type checks
pnpm typecheck && pnpm test && pnpm build

# Run E2E smoke test & benchmarks against built desktop app
node tests/end-to-end/desktop-smoke.mjs
node tests/end-to-end/benchmark-phase1.mjs

# Phase 0 feasibility prototype regression suite
pnpm prototype:lint && pnpm prototype:verify
```
