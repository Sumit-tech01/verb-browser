# Implementation Progress Tracker — Verb.

**Last Updated:** 2026-12-16  
**Calculation Rule:** Progress is tracked strictly by verified requirement completion (`Tested` / `Released`), never subjective percentages.  
**Allowed Statuses:** `Planned` | `Researching` | `In development` | `Implemented` | `Tested` | `Blocked` | `Experimental` | `Released`

---

## Feature & Requirement Registry

| Req ID | Feature Name | Priority | Impl Status | Test Status | Security Review | Supported Platforms | Known Limitations | Related Files | Commit | Next Action |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **REQ-000** | Phase 0 Research & Architecture Docs | P0 | Implemented | Tested | Reviewed | Cross-platform docs | Trademark legal search & formal counsel pending (₹0 budget) | `docs/research/*`, `docs/PRD.md`, `docs/architecture/ARCHITECTURE.md`, `docs/decisions/*` | Pending commit | Founder review of Phase 0 |
| **REQ-001** | Phase 0 Minimal Feasibility Prototype | P0 | Implemented | Tested | Reviewed | macOS Intel (`darwin-x64` verified); Win/Linux untested in Phase 0 | Prototype scope only; CDP mouseWheel & click hit-testing require active view compositing; `qwen3.5:2b` takes ~19–40s on Intel i7-9750H | `apps/phase0-prototype/*` | Pending commit | Founder approval to start Phase 1 |
| **REQ-002** | Verb Browser Core (`WebContentsView`, Tabs, Nav) | P0 | Planned | Planned | Planned | Win, macOS, Linux | Google OAuth `disallowed_useragent` risk documented | `docs/PRD.md` | — | Start in Phase 1 |
| **REQ-003** | Verb Intent (Unified Bar + Tier 1 Deterministic) | P0 | Planned | Planned | Planned | Win, macOS, Linux | None yet | `docs/PRD.md` | — | Start in Phase 1 |
| **REQ-004** | Traditional Browser (Bookmarks, History, Downloads, Profiles, Private Mode) | P0 | Planned | Planned | Planned | Win, macOS, Linux | Stock Electron lacks Widevine DRM & H.264 | `docs/research/LICENSING_RESEARCH.md` | — | Start in Phase 2 |
| **REQ-005** | Local AI Runtime & Model Manager (`Verb Pulse`) | P0 | Planned | Planned | Planned | Win, macOS, Linux | 16 GB / 4 GB VRAM ref laptop limited to 1B–3B models alongside tabs | `docs/research/LOCAL_AI_RESEARCH.md` | — | Start in Phase 3 |
| **REQ-006** | Verb Intelligence & Lens | P1 | Planned | Planned | Planned | Win, macOS, Linux | Depends on REQ-005 | `docs/PRD.md` | — | Start in Phase 4 |
| **REQ-007** | Verb Autopilot & Proof | P1 | Planned | Planned | Planned | Win, macOS, Linux | Depends on REQ-005 & REQ-008 | `docs/architecture/ARCHITECTURE.md` | — | Start in Phase 5 |
| **REQ-008** | Verb Guard (Policy Engine, Approvals, Redaction) | P0 | Planned | Planned | Planned | Win, macOS, Linux | Linux `safeStorage` requires `libsecret`/KWallet | `docs/security/SECURITY.md` | — | Baseline in Phase 1; harden in Phase 6 |
| **REQ-009** | Verb Voice (VAD, STT, TTS, Barge-In) | P1 | Planned | Planned | Planned | Win, macOS, Linux | Hindi/Marathi local TTS relies on community fine-tunes | `docs/research/VOICE_RESEARCH.md` | — | Start in Phase 7 |
| **REQ-010** | Verb Spaces, Compare, Notes, Memory | P1–P2 | Planned | Planned | Planned | Win, macOS, Linux | Depends on SQLite + `sqlite-vec` | `docs/PRD.md` | — | Start in Phase 8 |
| **REQ-011** | Verb Replay & Studio | P2 | Planned | Planned | Planned | Win, macOS, Linux | Must exclude passwords/OTPs/payments | `docs/PRD.md` | — | Start in Phase 9 |
| **REQ-012** | Official Website (`verb.sumitjagtap.dev`) | P1 | Planned | Planned | Planned | Web (Cloudflare Pages) | Must wait until real installers exist for download links | `docs/research/ZERO_COST_FEASIBILITY.md` | — | Start in Phase 11 |
| **REQ-013** | Cross-Platform Packaging & Release Pipeline | P1 | Planned | Planned | Planned | Win, macOS, Linux | Apple Developer ID (\$99/yr) & Windows signing certs cost money | `docs/research/ZERO_COST_FEASIBILITY.md` | — | Start in Phase 12 |
