# Verb. — *The browser that does.*

> **Browse. Speak. Delegate. Done.**

Verb is a local-first agentic AI web browser created by **Sumit Jagtap** ([verb.sumitjagtap.dev](https://verb.sumitjagtap.dev)).

- **Model:** Freeware, local-first AI by default, private proprietary source code.
- **Current Stage:** Phase 2 — Advanced Browser Experience (`apps/desktop`, `@verb/database`, `@verb/reader-engine`).

## Documentation

- [AGENTS.md](./AGENTS.md) — Permanent engineering & security rules
- [Product Requirements (PRD)](./docs/PRD.md)
- [System Architecture](./docs/architecture/ARCHITECTURE.md) ([Database Schema](./docs/architecture/DATABASE_SCHEMA.md), [Profile Isolation](./docs/architecture/PROFILE_ISOLATION.md), [Session Restoration](./docs/architecture/SESSION_RESTORATION.md))
- [Security & Privacy Architecture](./docs/security/SECURITY.md) & [Phase 2 Security Review](./docs/security/PHASE2_SECURITY_REVIEW.md)
- [Design System](./docs/DESIGN_SYSTEM.md)
- [Roadmap](./docs/ROADMAP.md)
- [Test Matrix](./docs/TEST_MATRIX.md)
- [Progress Tracker](./docs/PROGRESS.md)
- [Authentication Matrix](./docs/compatibility/AUTHENTICATION_MATRIX.md) & [Website Compatibility](./docs/compatibility/WEBSITE_COMPATIBILITY.md)
- [Phase 1 Benchmarks](./docs/benchmarks/PHASE1_BASELINE.md) & [Phase 2 Benchmarks](./docs/benchmarks/PHASE2_BASELINE.md)
- [Phase 1 Report](./docs/reports/PHASE1_REPORT.md) & [Phase 2 Report](./docs/reports/PHASE2_REPORT.md)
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

# Run E2E smoke test, Phase 2 E2E test, & benchmarks against built desktop app
node tests/end-to-end/desktop-smoke.mjs
node tests/end-to-end/phase2-e2e.mjs
node tests/end-to-end/benchmark-phase2.mjs

# Package unpacked desktop app directory (macOS Intel darwin-x64)
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm --filter @verb/desktop pack:dir

# Phase 0 feasibility prototype regression suite
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm prototype:lint && COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm prototype:verify
```
