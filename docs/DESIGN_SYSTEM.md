# Design System Specification — Verb.

**Version:** 0.1 (Phase 0 Baseline)  
**Date:** 2026-12-16  
**Wordmark:** `verb.`  

---

## 1. Brand Identity & Color Tokens

Verb embodies a **minimal, developer-inspired, high-precision** aesthetic—free of generic AI gradients, glowing blobs, or decorative card clutter.

### Core Palette
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--verb-carbon` | `#111111` | Primary dark surface, primary wordmark ink (light mode), deep browser chrome |
| `--verb-action-lime` | `#A3E635` | Primary action indicator, active agent state, focus accent, approval highlight (paired with `#111111` text for ≥4.5:1 WCAG contrast) |
| `--verb-paper` | `#F5F5F5` | Light mode primary background, dark mode primary text ink |
| `--verb-neutral` | `#737373` | Secondary text, muted icons, hairline borders, inactive tab labels |

### Semantic Status Tokens (Contrast-Checked)
- **Success / Verified:** `#22C55E` (dark text on bright badge or `#16A34A` on light surfaces)
- **Warning / Approval Pending:** `#F59E0B`
- **Danger / Blocked / Emergency Stop:** `#EF4444`
- **Private Browsing Surface:** Deep slate/charcoal tint (`#18181B`) with clear private badge.

---

## 2. Typography Evaluation (Phase 0)

| Candidate | Assessment | Recommendation |
| :--- | :--- | :--- |
| **Geist** (`Geist Sans` + `Geist Mono`, OFL-1.1) | Crisp geometric proportions, tabular numbers for URLs/metrics/receipts, matches `verb.` precision aesthetic | **Primary UI & Monospace font** (bundled locally for offline rendering) |
| **Inter** (OFL-1.1) | High legibility at small browser-tab sizes (12–13 px) | **Fallback / Reader-mode body option** |
| **System Fonts** (`-apple-system`, `Segoe UI`, `Ubuntu`) | Zero load cost, native OS feel | **System fallback stack** |

---

## 3. Layout Architecture

1. **Top Browser Chrome (Compact, ~76–84 px total):**
   - **Tab Bar (36 px):** Horizontal tabs (or collapsible vertical rail toggle), pinned tabs, new tab button, workspace pill, window controls.
   - **Navigation & Intent Bar (44 px):** Back, Forward, Reload/Stop, **Unified Verb Intent Bar** (URL / Search / `@command` / Natural Language indicator badge showing deterministic vs. AI mode), Shield/Guard status, Voice toggle, Sidebar toggle, Profile/Pulse status.
2. **Primary Viewport:** Full-bleed `WebContentsView` rendering area (or split-screen dual views).
3. **Collapsible AI & Agent Sidebar (360–420 px):** Tabs for *Intelligence*, *Autopilot / Proof*, *Notes*, *Approvals*.
4. **Global Command Palette (`Cmd/Ctrl + K`):** Instant deterministic navigation, tab switching, workspace switching, and workflow launch.

---

## 4. Motion & Accessibility Rules

- **Purposeful Motion Only:** Listening waveform, streaming token cursor, active agent step indicator, download progress, approval pulse.
- **Reduced Motion:** Honor `prefers-reduced-motion: reduce` and an in-app setting to disable transitions instantly.
- **Accessibility:** Full keyboard navigation, visible `#A3E635` / high-contrast focus rings, ARIA labels on all custom chrome controls, and minimum 4.5:1 text contrast (never place white text on `#A3E635`; always use `#111111` ink on `#A3E635`).
