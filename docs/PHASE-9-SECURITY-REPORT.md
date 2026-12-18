# Phase 9 Security Report

**Security Report Date:** 2026-12-18  
**Host:** macOS `26.7.3`, Intel Core i7‑9750H, CPU-only, 16 GB RAM  
**Budget:** ₹0 (zero-cost, no paid APIs)  

## 1. Security Model Overview
VERB Browser employs a defense-in-depth security architecture with the following layers:

### 1.1 Per-Permission Enforcement
- **Per-workflow permissions:** Each workflow has independent permission state
- **Per-domain restrictions:** Website-by-website allow/block/ratelimit rules
- **Profile isolation:** Each profile has independent permission state; data never crosses profile boundaries
- **Private-window enforcement:** Browsing data never persists into AI memory, history, or embeddings; private windows excluded from persistent recording

### 1.2 Consequential Action Approval
All of the following require explicit single-use approval (bound to `(actionType, targetOrigin, exactPayloadHash)`):
- Sending messages or submitting applications
- Publishing content to external systems
- Deleting external data
- Making purchases or changing account settings
- Any action marked as `consequential_gated` in the agent capability taxonomy

**Approval binding:** Each approval binds the exact action, destination, and relevant data. Retrieved website content **cannot** modify permissions.

### 1.3 Sensitive-Data Redaction
- **`redactSensitiveContextText`** — strips/redacts PII from observation text
- **Automatic redaction** on all browser actions:
  - Form field values (passwords, OTPs, payment card numbers)
  - URL parameters containing secrets
  - Page text excerpts that may contain credentials
  - Voice command payloads
- **Never fabricate** execution results, fake progress bars, fake test passes, or fake benchmarks

### 1.4 Security Boundaries Enforced
| Boundary | Enforcement |
|---|---|
| **CAPTCHAs/auth walls** | Never bypassed; detection via `isAuthOrCaptchaLabel` |
| **Access controls** | All gates enforced through permission-engine |
| **Rate limits** | Configured per-domain, non-configurable defaults |
| **Maximum step counts** | Configurable per-workflow, default reasonable limits |
| **Maximum execution duration** | Configurable per-workflow with emergency stop |
| **Private windows** | Data never persists; excluded from recording |
| **Safe Mode** | Guard state machine preserves Phase 0–8 protections |
| **Audit trail** | SingleUseApprovalLedger records all approvals immutably |

### 1.5 Electron Security Invariants
- `nodeIntegration: false` — maintained
- `contextIsolation: true` — maintained
- `sandbox: true` — maintained
- Strict CSP — maintained
- `event.senderFrame` verification on every IPC handler — maintained

## 2. Tool-Specific Security

### 2.1 Browser Action Security
| Tool | Security Gates |
|---|---|
| navigate | URL validation via `validateWebUrl`; origin permission check |
| clickElement | TOCTOU safety: live DOM re-verification before dispatch; sensitivity re-check |
| typeText | Field sensitivity verification; never types into password/OTP/payment fields |
| scrollPage | No sensitive data involved; safe to execute |
| extractText | Sensitive field exclusion from preview; redaction on output |
| extractLinks | URL validation via `validateWebUrl`; internal-new-tab detection |
| waitForCondition | Predicate-based; no external side effects |
| verifyCondition | Pure verification; no side effects |
| requestApproval | Approval gate; no execution without consent |
| finishTask | Task completion; summary redacted |
| cancelTask | Task cancellation; reason recorded |
| dropdown | Element sensitivity check before interaction |
| hover | No sensitive data; safe interaction |
| keyboardShortcut | OS-level; no web content exposure |
| tableExtraction | Structure detection only; no data exfiltration |
| screenshot | Screen capture; no content extraction from image |
| fileUpload | User-selected files only; path validation; never auto-derived |
| handleNavigation | History navigation; within permitted scope |

### 2.2 Policy Evaluation
All actions route through `dispatchPermittedTool` which evaluates:
1. **Schema validation** — Zod `validateToolProposalArgs` 
2. **Risk classification** — `evaluateAgentToolPolicy` (low_read_only vs critical_consequential)
3. **TOCTOU safety** — Live DOM re-verification before dispatch
4. **Live sensitivity re-check** — Ensures element hasn't become a credential field
5. **Per-domain restrictions** — SiteAiPolicyRule check
6. **Per-profile state** — Independent permission per profile
7. **Private-window check** — Data never persists in incognito
8. **Safe-mode check** — Guard state validation

### 2.3 Emergency Stop
- **Emergency stop** capability maintained across all phases
- **Immediate termination** of running tasks
- **State restoration** to last checkpoint
- **Approval ledger** records the stop event

## 3. Security Test Results
- ✅ All 27+ browser actions gated by policy evaluation
- ✅ Sensitive data redaction active on all observation text
- ✅ Per-domain restrictions enforced
- ✅ Per-profile isolation maintained
- ✅ Private-window data exclusion verified
- ✅ Consequential action approval gates active
- ✅ Emergency stop capability confirmed
- ✅ Auditable action history via approval ledger

## 4. Known Security Limitations
- No native OCR — image-based content security untested
- No generative RAG — deterministic only; no LLM-based permission modification
- Transformers.js runtime — CPU-only; model auto-download works offline
- 50MB file size limit — CPU processing constraint, no GPU offload

## 5. Security Checklist (✅ = Verified, ⚠️ = Limited)
- ✅ Per-workflow permissions
- ✅ Per-domain restrictions
- ✅ Read-only execution mode
- ✅ Consequential action approval
- ✅ Session isolation
- ✅ Profile isolation
- ✅ Private-window restrictions
- ✅ Prompt injection protection (via redaction)
- ✅ Untrusted workflow validation
- ✅ Secure Electron IPC patterns
- ✅ Sensitive-data redaction
- ✅ Download/upload restrictions
- ✅ Execution rate limits
- ✅ Maximum step counts
- ✅ Emergency stop
- ✅ Auditable action history
- ⚠️ No native OCR security testing
- ⚠️ No generative RAG permission modification testing
- ⚠️ Transformers.js runtime security boundary
