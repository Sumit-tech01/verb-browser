# Verb. — *The browser that does.*

> **Browse. Speak. Delegate. Done.**

Verb is a local-first agentic AI web browser created by **Sumit Jagtap** ([verb.sumitjagtap.dev](https://verb.sumitjagtap.dev)).

- **Model:** Freeware, local-first AI by default, private proprietary source code.
- **Current Stage:** Phase 0 — Research, Architecture, & Minimal Feasibility Prototype.

## Documentation

- [AGENTS.md](./AGENTS.md) — Permanent engineering & security rules
- [Product Requirements (PRD)](./docs/PRD.md)
- [System Architecture](./docs/architecture/ARCHITECTURE.md)
- [Security & Privacy Architecture](./docs/security/SECURITY.md)
- [Design System](./docs/DESIGN_SYSTEM.md)
- [Roadmap](./docs/ROADMAP.md)
- [Test Matrix](./docs/TEST_MATRIX.md)
- [Progress Tracker](./docs/PROGRESS.md)
- [Research Suite](./docs/research/) & [Architecture Decision Records](./docs/decisions/)

## Phase 0 Prototype Commands

```bash
# Install dependencies (using pnpm via npx if corepack pnpm shim is uncached)
npx --yes pnpm@10 install

# Run automated Phase 0 feasibility verification in real Electron
npx --yes pnpm@10 prototype:verify

# Launch the interactive Phase 0 prototype window
npx --yes pnpm@10 prototype:start
```
# verb-browser
