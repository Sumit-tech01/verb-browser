# ADR-007: Reader Mode Extraction & Sanitization Pipeline

- **Status:** Accepted (Phase 2)
- **Date:** 2026-12-16

## Context
Verb Reader must extract distraction-free article content from compatible webpages without executing untrusted webpage scripts inside trusted React UI and without bypassing paywalls.

## Decision
1. **Extraction:** **`@mozilla/readability`** (`0.6.0`, Apache-2.0) paired with **`linkedom`** (`0.18.15`, ISC) running in the Main process on an explicit user-triggered HTML snapshot of the active tab.
2. **Sanitization:** **`sanitize-html`** (`2.19.0`, MIT) enforcing a strict semantic tag allowlist (`h1`–`h6`, `p`, `blockquote`, `pre`, `code`, `ul`, `ol`, `li`, `figure`, `figcaption`, `img`, `a`, `em`, `strong`, `table`, `thead`, `tbody`, `tr`, `th`, `td`, `hr`, `br`), stripping all `<script>`, `<style>`, `<iframe>`, `<form>`, event handlers (`on*`), and non-`http:`/`https:` links/images.
3. **Paywall & Failure Integrity:** Extraction operates solely on what the user already loaded in their tab; if Readability returns `null` or short non-article content, Verb reports Reader Mode unavailable and preserves access to the original page.
