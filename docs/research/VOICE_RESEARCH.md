# Voice Pipeline Research — Verb. Browser

**Research Date:** 2026-12-16  
**Author:** Verb Engineering Team (Phase 0)  

---

## 1. Local Voice Stack Requirements

Verb targets a continuous, interruptible, privacy-first conversational voice experience supporting **English**, **Hindi**, and **Marathi** where supported by verified local models—without paid cloud voice APIs.

---

## 2. Component Evaluation (Verified Findings)

### A. Audio Capture & Echo Cancellation
- **Approach:** Web Audio API (`AudioWorklet`) / `navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })` in the trusted Renderer/audio worker, paired with OS audio routing.
- **Limitation:** WebRTC AEC (Acoustic Echo Cancellation) in Chromium handles browser-emitted audio cleanly when playback occurs through the same Chromium audio graph; however, hardware/speaker acoustics on external speakers still require explicit barge-in threshold tuning and empirical testing in Phase 7.

### B. Voice Activity Detection (VAD)
- **Candidate:** **Silero VAD** (v5)
- **License:** MIT License (commercial & proprietary compatible).
- **Strengths:** Tiny footprint, runs on CPU with sub-millisecond per-frame inference (~30 ms audio chunks), accurately separates speech from silence/ambient noise.
- **Role in Verb:** Triggers STT buffering only during speech and immediately fires **barge-in interruption** when the user speaks while TTS is playing.

### C. Streaming Speech-to-Text (STT)
- **Candidate:** **`whisper.cpp`** (GGML/C++ port of OpenAI Whisper)
- **License:** MIT License.
- **Language Support (Verified):** Whisper multilingual models (`base`, `small`, `medium`) include native trained support for **English, Hindi, and Marathi**.
- **Limitations (Honest Engineering Assessment):**
  - `whisper.cpp` is fundamentally chunked/windowed rather than natively frame-streaming; low-latency "streaming" requires VAD-gated sliding windows or Whisper-Streaming chunking.
  - On CPU-only or 16 GB Intel laptops, `small` multilingual models have higher latency and lower Devanagari/Marathi accuracy on code-switched speech (Hinglish / Minglish) than cloud APIs; `tiny`/`base` is fast but noticeably weaker on Hindi/Marathi accents. Benchmarks must be measured on reference hardware in Phase 7 before claiming quality parity.

### D. Local Text-to-Speech (TTS)

| Engine | License | Footprint & Latency | English | Hindi | Marathi | Verdict |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Kokoro TTS (`Kokoro-82M`)** | **Apache 2.0** | ~82M params; very natural StyleTTS2-derived prosody; runs locally on CPU/GPU | Native, high quality | Supported via community fine-tunes / Devanagari pipelines | Community fine-tunes exist (e.g., `bol-tts-marathi` with transliteration preprocessor on Hugging Face) | **Primary candidate for natural English + evaluated community Hindi/Marathi packs** |
| **Piper TTS** | **MIT** | Ultra-fast, lightweight ONNX models; runs even on low-power CPUs | High-speed multi-speaker voices | Community/official multi-speaker Hindi checkpoints (PiperHub) | Community Marathi voice datasets/checkpoints (PiperHub) | **Primary low-resource / fallback TTS candidate** |

**Sources (Accessed 2026-12-16):** `whisper.cpp` GitHub (MIT), Silero VAD docs (MIT), Kokoro-82M (`kokorottsai.com`, Apache 2.0), Hugging Face (`bol-tts-marathi`), PiperHub (`piperhub.org`, MIT).

---

## 3. Latency & Interruption Architecture

1. **Deterministic Safety Bypass:** Critical commands (`stop`, `cancel`, `pause`, `mute`) must be matched by a fast keyword/phrase detector directly on STT partial transcripts **before** invoking an LLM, guaranteeing deterministic emergency stop even if the LLM is busy or slow.
2. **Barge-In Target (<250 ms):** When Silero VAD detects user speech energy above threshold while TTS audio is playing, the `AudioBufferSourceNode` / playback ring buffer halts immediately without waiting for network or LLM round-trips.
3. **Fallback Interface:** A text input bar and live transcript drawer are always active if microphone permission is denied, hardware is too slow, or the user is in a noisy environment.
4. **Benchmarking Policy:** Verb will NOT claim parity with commercial cloud voice systems (such as ChatGPT Voice Mode) unless backed by reproducible latency and WER/MOS benchmarks on documented hardware.
