# ADR-006: Local SQLite Engine (`node:sqlite` `DatabaseSync`)

- **Status:** Accepted (Phase 2)
- **Date:** 2026-12-16
- **Deciders:** Verb Engineering Team

## Context
Verb Phase 2 requires a transactional, migration-based local SQLite database (`@verb/database`) for profiles, workspaces, bookmarks, history, download metadata, site permissions, session recovery, and settings—compatible with Electron `45.7.0` (`Node 24.23.0`), Vitest (`Node 22.14.0`), and zero-cost cross-platform `electron-builder` packaging.

## Options Evaluated
1. **Node.js Built-In `node:sqlite` (`DatabaseSync`, `StatementSync`, `backup`)** — Built into Electron `45.7.0` (Node `24.23.0`) and Node `22.14.0` (MIT-licensed Node/SQLite runtime).
2. **`better-sqlite3` (`13.2.0`, MIT)** — Native C++ N-API addon requiring `node-gyp` / `@electron/rebuild` per OS/arch target.

## Decision
Select **`node:sqlite` (`DatabaseSync`)** wrapped behind a typed repository layer in `@verb/database`.

## Rationale
- Verified natively in Electron `45.7.0` (`Node 24.23.0`) with `DatabaseSync`, `StatementSync`, and `backup()` available out-of-the-box.
- Eliminates native C++ `.node` ABI cross-compilation failures across Windows x64, macOS x64/arm64, and Linux x64 under a ₹0 CI budget.
- Supports synchronous prepared statements, `WAL` journaling, `PRAGMA foreign_keys = ON`, `PRAGMA integrity_check`, explicit transactions, and `VACUUM INTO` backups.

## Consequences & Caveats
- On host Node `22.14.0` (Vitest), `node:sqlite` logs a non-fatal `ExperimentalWarning` (absent or mature in Electron's Node `24.23.0`).
- If Phase 8 (`Verb Memory`) requires loading native `sqlite-vec` extensions and `DatabaseSync` extension loading proves constrained on any target OS, `@verb/database` isolates all SQLite calls so migrating the driver adapter to `better-sqlite3` remains localized.
