# Dependency & Supply-Chain Audit (SBOM Posture)

**Audit Date:** 2026-12-17  
**Tools Executed:** `pnpm audit --prod --json`, `pnpm audit --json`, `pnpm licenses list --prod --json` against pinned `pnpm-lock.yaml` (₹0 cost)

---

## 1. Production Runtime Dependencies (`pnpm audit --prod --json`, 190 packages)

| Severity | Count | Affected Modules & Technical Assessment |
| :--- | :---: | :--- |
| **Critical** | **0** | None detected in production dependency graph. |
| **High** | **22** | • `zod@3.25.76` (1 high, `GHSA-mrhx-c7xc-m3w5`, "Zod can exhaust memory while validating oversized constrained collections", CWE-770; advisory lists vulnerable `<4.6.6` and patched `>=4.6.6`; its reference list also carries legacy `CVE-2023-54404`): mitigated in Verb because every `z.array(...)` across IPC and worker schemas enforces explicit `.max(...)` bounds (including the worker `messages` array, max 200); a blind Zod `v4.x` upgrade risks ecosystem peer breakage and is not required for the bounded surfaces Verb exposes.<br>• `tar@7.5.24` (21 high + 1 moderate advisories, transitive via `node-llama-cpp > cmake-js > tar`): `cmake-js` is only needed when building C++ addons from source (`npmRebuild: false` in Verb builds; `node-llama-cpp` uses prebuilt binary packages and never invokes `tar` at Verb runtime). |
| **Moderate** | **1** | • `tar@7.5.24` (1 moderate, `GHSA-p96f-8xj2-g85p`, under `node-llama-cpp > cmake-js > tar`, build-only). |
| **Low / Info** | **0** | None detected. |

---

## 2. Full Dev + Build Graph (`pnpm audit --json`, 639 packages)

- **Critical (`7`), High (`49`), Moderate (`32`), Low (`6`):** Critical advisories reside in dev/test/bundler tooling (`vite@6.3.5` network `--host` advisory, `vitest`, `tinypool`, `tar`). Verb never exposes a Vite `--host` server publicly and does not bundle dev dependencies into `apps/desktop/dist-installers/`.

---

## 3. Production License Audit (Zero GPL/AGPL)

Observed via `pnpm licenses list --prod --json`:
- `MIT`: 93
- `ISC`: 16
- `BSD-2-Clause`: 7
- `BlueOak-1.0.0`: 6
- `Apache-2.0`: 3
- `(BSD-2-Clause OR MIT OR Apache-2.0)`: 1
- `BSD-3-Clause`: 1

No GPL or AGPL runtime dependencies are bundled.
