# Implementation Progress Tracker — Verb.

**Last Updated:** 2026-12-16  
**Calculation Rule:** Progress is tracked strictly by verified requirement completion (`Tested` / `Released`), never subjective percentages.  
**Allowed Statuses:** `Planned` | `Researching` | `In development` | `Implemented` | `Tested` | `Blocked` | `Experimental` | `Released`

---

## Feature & Requirement Registry

| Req ID | Feature Name | Priority | Impl Status | Test Status | Security Review | Supported Platforms | Known Limitations | Related Files | Commit | Next Action |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **REQ-000** | Phase 0 Research & Architecture Docs | P0 | Implemented | Tested | Reviewed | Cross-platform docs | Trademark legal search & formal counsel pending (₹0 budget) | `docs/research/*`, `docs/PRD.md`, `docs/architecture/ARCHITECTURE.md`, `docs/decisions/*` | `fee080e` | Complete |
| **REQ-001** | Phase 0 Minimal Feasibility Prototype | P0 | Implemented | Tested | Reviewed | macOS Intel (`darwin-x64` verified); Win/Linux untested | Prototype scope only; hidden-tab CDP & `qwen3.5:2b` latency documented | `apps/phase0-prototype/*` | `fee080e` | Maintained for regression |
| **REQ-002** | Verb Browser Core (`WebContentsView`, Tabs, Nav, Zoom, Find, Fullscreen, Errors) | P0 | Implemented | Tested | Reviewed | macOS Intel (`darwin-x64` built & E2E tested); Win/Linux untested | Live third-party logins pending user creds; Widevine DRM unsupported | `apps/desktop/*`, `packages/browser-core/*`, `packages/tab-manager/*`, `packages/session-manager/*`, `packages/design-system/*` | Pending commit | Founder review of Phase 1 |
| **REQ-003** | Verb Intent (Unified Bar + Tier 1 Deterministic) | P0 | Implemented | Tested | Reviewed | macOS Intel (`darwin-x64` tested); Win/Linux untested | Tier 2/3 local LLM routing deferred to Phase 3–4 | `packages/intent-engine/*`, `apps/desktop/src/renderer/src/components/Toolbar.tsx` | Pending commit | Extend in Phase 3–4 |
| **REQ-004** | Traditional Browser (Bookmarks, History DB, Downloads UI, Profiles, Session Restore) | P0 | Planned | Planned | Planned | Win, macOS, Linux | Session downloads & shortcuts implemented; full SQLite history/bookmarks/profiles in Phase 2 | `docs/PRD.md` | — | Start in Phase 2 |
| **REQ-005** | Local AI Runtime & Model Manager (`Verb Pulse`) | P0 | Planned | Planned | Planned | Win, macOS, Linux | 16 GB / 4 GB VRAM ref laptop limited to 1B–3B models alongside tabs | `docs/research/LOCAL_AI_RESEARCH.md` | — | Start in Phase 3 |
| **REQ-006** | Verb Intelligence & Lens | P1 | Planned | Planned | Planned | Win, macOS, Linux | Depends on REQ-005 | `docs/PRD.md` | — | Start in Phase 4 |
| **REQ-007** | Verb Autopilot & Proof | P1 | Planned | Planned | Planned | Win, macOS, Linux | Depends on REQ-005 & REQ-008 | `docs/architecture/ARCHITECTURE.md` | — | Start in Phase 5 |
| **REQ-008** | Verb Guard (Phase 1 IPC/URL/Sandbox Baseline; Phase 6 Agent Policy/Approvals) | P0 | Implemented (Baseline) | Tested (Baseline) | Reviewed (Baseline) | macOS Intel verified; Linux `safeStorage` unit-tested | Agent policy engine & bound approvals active in Phase 5–6; Linux runtime untested | `packages/security/*`, `apps/desktop/src/main/index.ts` | Pending commit | Harden in Phase 6 |
| **REQ-009** | Verb Voice (VAD, STT, TTS, Barge-In) | P1 | Planned | Planned | Planned | Win, macOS, Linux | Hindi/Marathi local TTS relies on community fine-tunes | `docs/research/VOICE_RESEARCH.md` | — | Start in Phase 7 |
| **REQ-010** | Verb Spaces, Compare, Notes, Memory | P1–P2 | Planned | Planned | Planned | Win, macOS, Linux | Depends on SQLite + `sqlite-vec` | `docs/PRD.md` | — | Start in Phase 8 |
| **REQ-011** | Verb Replay & Studio | P2 | Planned | Planned | Planned | Win, macOS, Linux | Must exclude passwords/OTPs/payments | `docs/PRD.md` | — | Start in Phase 9 |
| **REQ-012** | Official Website (`verb.sumitjagtap.dev`) | P1 | Planned | Planned | Planned | Web (Cloudflare Pages) | Must wait until real installers exist for download links | `docs/research/ZERO_COST_FEASIBILITY.md` | — | Start in Phase 11 |
| **REQ-013** | Cross-Platform Packaging & Release Pipeline | P1 | Planned | Planned | Planned | Win, macOS, Linux | Apple Developer ID (\$99/yr) & Windows signing certs cost money | `docs/research/ZERO_COST_FEASIBILITY.md` | — | Start in Phase 12 |
