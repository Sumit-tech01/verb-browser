# ADR-005: Zero-Cost Infrastructure & Dual-Repository Distribution

- **Status:** Accepted (Phase 0 Baseline)
- **Date:** 2026-12-16

## Context
Verb has a ₹0 infrastructure budget and private proprietary source code while offering free public installers at `verb.sumitjagtap.dev`.

## Decision
1. **Two Repositories:** Private `verb-browser` (source, docs, tests) + Public `verb-releases` (compiled installers, `SHA256SUMS`, release notes, third-party notices, public issue tracker).
2. **Website:** Static Astro + Tailwind site hosted on **Cloudflare Pages** free tier (`verb.sumitjagtap.dev`).
3. **CI Quota Discipline:** Reserve GitHub Free private macOS runner minutes (~190 min/mo) strictly for tagged releases rather than every commit.
4. **Signing Transparency:** Document unsigned macOS Gatekeeper / Windows SmartScreen warnings honestly until developer signing certificates are funded; never instruct users to disable OS protections globally.

## Consequences
- Zero recurring hosting or API expenses; installers stay under GitHub's 2 GiB per-file limit by downloading AI/voice models separately.
