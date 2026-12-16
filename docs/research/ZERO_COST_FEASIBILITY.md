# Zero-Cost Feasibility Analysis — Verb. Browser

**Research Date:** 2026-12-16  
**Author:** Verb Engineering Team (Phase 0)  
**Budget Constraint:** ₹0 development & recurring infrastructure budget  

---

## 1. Platform Quotas & Cost Breakdown (Verified Findings)

| Infrastructure Need | Selected Service | Free Tier Quotas (Verified 2026-12-16) | Recurring Cost | Key Constraints & Risks |
| :--- | :--- | :--- | :--- | :--- |
| **Private Source Repo** | GitHub Private Repo (`verb-browser`) | Unlimited private repos; **\$12/mo free Actions compute** = ~2,000 Linux min, ~1,200 Windows min, or **~190 macOS min/mo**; **500 MB** artifact/cache storage | ₹0 / \$0 | **190 macOS CI minutes/mo is tight** for Electron builds (~10–15 min/build → ~12–18 macOS builds/month). Local macOS builds + tag-only CI releases preserve CI quota. |
| **Public Installer Distribution** | GitHub Public Repo Releases (`verb-releases`) | **2 GiB max per release asset**; up to 1,000 assets/release; unlimited bandwidth; **unmetered CI on public repos** (note: source remains private, so release binaries are uploaded from private repo or local release flow) | ₹0 / \$0 | Electron installers (~100–250 MB) fit comfortably under the 2 GiB per-file cap. AI models (1–5 GB) **must NOT** be bundled inside installers; download directly from Hugging Face / verified mirrors. |
| **Official Website Hosting** | Cloudflare Pages (`verb.sumitjagtap.dev`) | **Unlimited bandwidth & static requests**; **500 builds/month**; **20,000 files/deploy**; Workers Functions (if any): 100k req/day | ₹0 / \$0 | Domain `sumitjagtap.dev` already owned by founder; static Astro site uses 0 backend servers and stays 100% free. |
| **AI & Voice Inference** | Local (`node-llama-cpp` / Ollama / `whisper.cpp` / Silero / Kokoro/Piper) | Runs 100% on user hardware | ₹0 / \$0 | Performance bounded by user RAM/CPU/GPU; no cloud fallback cost borne by founder. |
| **Database & Vector Memory** | Local SQLite + `sqlite-vec` | Runs 100% on user disk | ₹0 / \$0 | Zero cloud database fees. |

**Sources (Accessed 2026-12-16):** GitHub Docs (Releases 2 GiB asset limit), RunsOn / GitHub Actions billing docs (\$12 free compute / 500 MB storage), Cloudflare Pages pricing & limits docs.

---

## 2. Hard Financial Blockers Under ₹0 Budget (Code Signing & Notarization)

This is the single biggest non-zero-cost gap in desktop distribution:

1. **macOS Gatekeeper Notarization — NOT FREE (\$99/year):**
   - Apple issues `Developer ID Application` certificates exclusively to paid **Apple Developer Program (\$99 USD/year)** members.
   - Without signing + notarization, macOS displays *"cannot be opened because Apple cannot check it for malicious software"* or *"damaged"* warnings for downloaded `.dmg` files.
   - **Rule Compliance:** Verb will **never** instruct users to permanently disable Gatekeeper (`spctl --master-disable`). Unsigned macOS builds during alpha/beta must be clearly labeled as unsigned developer builds with transparent macOS Privacy & Security ("Open Anyway") guidance or local build instructions.

2. **Windows SmartScreen Code Signing — NOT FREE for Direct `.exe`:**
   - Standard OV/EV certs cost \$100–\$1,200+/year; Azure Artifact Signing starts around \$9.99/month; both trigger initial SmartScreen warnings until reputation builds.
   - **Zero-Cost Alternative Evaluated:** **Microsoft Store MSIX packaging** provides **\$0 Microsoft signing** if published to the Microsoft Store (though a one-time Microsoft Partner Center individual registration fee may apply in some regions, or has recently been waived in select markets—verify at Phase 12 before promising). For direct GitHub `.exe` downloads, unsigned builds show SmartScreen *"More info → Run anyway"*, which must be documented honestly on `verb.sumitjagtap.dev/download`.

3. **Linux Distribution — 100% FREE (\$0):**
   - AppImage and `.deb` packages require no paid central authority certificate; releases can be signed with a free **GPG / Minisign / Cosign** key maintained by the founder for cryptographic integrity verification (`SHA256SUMS` + detached signature).

---

## 3. Verdict: Is Verb Feasible at ₹0?

**Yes — with two explicit operational boundaries:**
1. **Core Product, Website, CI/CD, and Local AI:** 100% feasible at ₹0 using Electron + `node-llama-cpp`/Ollama + Cloudflare Pages + GitHub Releases (with models downloaded separately from Hugging Face).
2. **OS Trust Warnings on macOS/Windows:** Cannot be eliminated cleanly at ₹0 without an Apple Developer ID (\$99/yr) and Windows code-signing cert. Verb will mitigate trust risk via **SHA-256 checksums + cryptographic signatures (Minisign/PGP)**, honest unsigned-installer documentation, and optional future sponsorship/founder budget only if/when public beta requires notarization.
