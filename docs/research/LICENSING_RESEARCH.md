# Software & Model Licensing Research — Verb. Browser

**Research Date:** 2026-12-16  
**Author:** Verb Engineering Team (Phase 0)  

---

## 1. Objective

Verb is **freeware with private, proprietary source code**. Therefore, every framework, library, binary, and AI model bundled or downloaded must permit proprietary closed-source distribution without forcing source-code disclosure (e.g., avoid GPL/AGPL runtime dependencies) and without incurring compulsory licensing fees.

---

## 2. Core Stack License Audit (Verified Findings)

| Component | License | Proprietary Closed-Source Compatible? | Required Obligations |
| :--- | :--- | :--- | :--- |
| **Electron** | **MIT** | **Yes** | Bundle MIT copyright/license notice + Chromium `LICENSES.chromium.html` third-party notices in app & `verb-releases` |
| **Chromium** (inside Electron) | **BSD-3-Clause** + mixed permissive + **LGPL 2.1** (some WebKit/FFmpeg parts) | **Yes** (when using stock Electron prebuilt binaries) | Include Chromium third-party license file (`LICENSES.chromium.html`); note stock Electron excludes proprietary H.264/AAC/Widevine codecs unless licensed |
| **React / TypeScript / Vite / Tailwind / Zustand / Zod** | **MIT** | **Yes** | Standard MIT attribution in `THIRD_PARTY_NOTICES` |
| **`node-llama-cpp` / `llama.cpp`** | **MIT** | **Yes** | Standard MIT attribution |
| **Ollama** (optional external adapter) | **MIT** | **Yes** | No bundled code needed if accessed via local HTTP API; attribute if docs reference |
| **`whisper.cpp`** | **MIT** | **Yes** | Standard MIT attribution |
| **Silero VAD** | **MIT** | **Yes** | Standard MIT attribution |
| **Kokoro TTS (`Kokoro-82M`)** | **Apache 2.0** | **Yes** | Include Apache 2.0 license + NOTICE file + state any modifications |
| **Piper TTS** | **MIT** | **Yes** | Standard MIT attribution |
| **SQLite / `better-sqlite3` / `sqlite-vec`** | **Public Domain** (SQLite) / **MIT** (`better-sqlite3`) / **MIT / Apache-2.0** (`sqlite-vec`) | **Yes** | Standard MIT/Apache attribution for bindings/extensions |
| **Rejected: Qt WebEngine** | **LGPLv3 / GPLv3 / Commercial** | **Complex** | Requires dynamic linking + object files/relinking instructions + no device locking |
| **Rejected: BrowserOS codebase** | **AGPL-3.0** | **No** (for proprietary Verb) | Network/derivative copyleft forces source disclosure; Verb must not copy AGPL code |

**Sources (Accessed 2026-12-16):** Official repository licenses (`electron`, `llama.cpp`, `node-llama-cpp`, `whisper.cpp`, `kokoro`, `piper`, `qt.io`, `browseros.com`).

---

## 3. Model Weights License Audit

1. **Apache 2.0 / MIT Models (Preferred Default):** Small dense Qwen models (where tagged Apache 2.0), Gemma 4 (Apache 2.0), `all-MiniLM-L6-v2` (Apache 2.0), `Whisper` weights (MIT).
2. **Conditional Community Licenses:** Llama 3.x (Llama Community License — permits freeware/commercial under 700M MAU, requires "Built with Llama" attribution and prohibits training competing LLMs); some Qwen flagship/MoE checkpoints use custom Qwen licenses.
3. **Mandatory Manifest Policy:** `resources/model-manifests/` must store for every model:
   - Exact Hugging Face / upstream URL
   - Exact SPDX or custom license identifier
   - Link to upstream `LICENSE` text
   - SHA-256 checksum
   - Redistribution rule (Verb downloads models directly from verified upstream CDNs to the user's machine rather than re-hosting restricted weights unless permitted).

---

## 4. Codec & DRM Limitation (Honest Disclosure)
- Prebuilt stock Electron binaries bundle open codecs (VP8, VP9, AV1, Opus, Vorbis) and **exclude proprietary patent-encumbered codecs (H.264/AAC) and Google Widevine DRM**.
- **Impact:** Sites relying solely on H.264 video streams (some social/video portals) or Widevine DRM (Netflix, Prime Video, Spotify web DRM) will not play DRM/H.264 video in stock Electron without licensing/Castlabs ECS. This must be documented transparently in `SECURITY.md`, `ROADMAP.md`, and website compatibility docs.
