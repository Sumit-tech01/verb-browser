# Browser Tool Registry & CDP Grounding

**Version:** 0.5 (Phase 5)  
**Date:** 2026-12-17  
**Package:** `@verb/agent-tools` (`packages/agent-tools/src/{schemas.ts,cdp-observer.ts,driver.ts}`)

---

## 1. Registered Typed Tools (17)

Every tool is validated by strict Zod schemas (`AGENT_TOOL_REGISTRY`) with explicit `capabilityId`, `riskClass`, and execution timeout:

| Tool | Risk Class | Purpose |
| :--- | :--- | :--- |
| `observePage` | `read_only` | Capture AX tree + DOM labels + opaque element refs (`e1`, `e2`, ...). |
| `listTabs` | `read_only` | List active profile non-private tabs. |
| `extractText` | `read_only` | Bounded sanitized visible text extraction (`maxChars`). |
| `extractLinks` | `read_only` | Bounded visible anchor href + label list. |
| `waitForCondition` | `read_only` | Bounded short wait (`timeoutMs`) with abort support. |
| `verifyCondition` | `read_only` | Check URL/title/text presence against current observation. |
| `navigate` | `navigation` | Navigate within permitted task origins (`http:`/`https:` validated). |
| `search` | `navigation` | Search via configured engine. |
| `openTab` / `closeTab` / `switchTab` | `tab_management` | Bounded profile-local non-private tab lifecycle. |
| `scrollPage` | `interaction_non_consequential` | Bounded pixel scroll (`up`/`down`). |
| `clickElement` | `interaction_non_consequential` or escalated | Click opaque `refId`; consequential controls pause for single-use approval. |
| `typeText` | `interaction_non_consequential` | Type non-sensitive text only; hard-blocked on password/OTP/card inputs. |
| `requestApproval` | `consequential` | Explicit pause for human decision. |
| `finishTask` / `cancelTask` | `control` | Propose task finish (subject to `Verb Verify`) or stop execution. |

---

## 2. Opaque Element Reference & CDP Isolation

- **No LLM `Runtime.evaluate`:** Neither `@verb/agent-tools` nor `@verb/agent-engine` exposes arbitrary JavaScript execution to language models.
- **Internal CDP Observation (`observePageViaCdp`):** Uses `Accessibility.getFullAXTree` paired with `DOM.getDocument`, `DOM.describeNode`, and `DOM.getBoxModel` inside Electron Main (`webContents.debugger`).
- **Private `backendDOMNodeId`:** Numeric CDP `backendDOMNodeId` values never cross into prompts; models receive only opaque `refId` tokens (`e1`, `e2`, ...) bound to `(profileId, tabId, origin, frameId, navigationEpoch, observationGen)`.
- **TOCTOU Re-verification:** Immediately before clicking or typing, `verifyLiveElementSensitivity` inspects live element attributes (`type`, `name`, `id`, `autocomplete`, ARIA label) to prevent mid-step DOM attribute-swap attacks.
