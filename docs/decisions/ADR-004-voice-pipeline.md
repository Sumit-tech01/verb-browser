# ADR-004: Local Voice Interaction Pipeline

- **Status:** Accepted (Phase 0 Baseline)
- **Date:** 2026-12-16

## Context
Verb requires continuous, interruptible, zero-cost local voice interaction targeting English, Hindi, and Marathi without cloud voice subscriptions.

## Decision
1. **Capture:** Chromium Web Audio `AudioWorklet` with hardware/browser AEC (`echoCancellation: true`).
2. **VAD:** **Silero VAD** (MIT) for speech segmentation and immediate barge-in interruption (<250 ms playback stop target).
3. **STT:** **`whisper.cpp`** (MIT) multilingual models for local English/Hindi/Marathi transcription.
4. **TTS:** **Kokoro-82M** (Apache 2.0) for high-naturalness English + evaluated community Hindi/Marathi packs, with **Piper TTS** (MIT) as a lightweight low-resource fallback.
5. **Deterministic Emergency Controls:** "Stop", "pause", and "mute" bypass the LLM and execute directly from transcript/VAD triggers.

## Consequences
- Multilingual Devanagari/code-switched accuracy and CPU latency must be empirically benchmarked in Phase 7 before claiming parity with cloud voice assistants.
