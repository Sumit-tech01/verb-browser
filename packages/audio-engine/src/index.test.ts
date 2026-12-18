import { describe, it, expect } from 'vitest';
import {
  AdaptiveEnergyVad,
  UtteranceBuffer,
  SampleRingBuffer,
  VOICE_SAMPLE_RATE,
  concatInt16,
  decodeWavPcm16,
  encodeWavFromInt16,
  encodeWavPcm16,
  float32ToInt16,
  int16ToFloat32,
  peak,
  resampleLinear,
  rms,
} from './index.js';

function speechLike(ms: number, amplitude = 0.25, freq = 220): Int16Array {
  const n = Math.round((VOICE_SAMPLE_RATE * ms) / 1000);
  const f = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const t = i / VOICE_SAMPLE_RATE;
    // Pseudo-speech: amplitude-modulated harmonic signal.
    f[i] = amplitude * Math.sin(2 * Math.PI * freq * t) * (0.55 + 0.45 * Math.sin(2 * Math.PI * 4 * t));
  }
  return float32ToInt16(f);
}

function silence(ms: number, noise = 0): Int16Array {
  const n = Math.round((VOICE_SAMPLE_RATE * ms) / 1000);
  const f = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    f[i] = noise > 0 ? (Math.random() * 2 - 1) * noise : 0;
  }
  return float32ToInt16(f);
}

describe('PCM + WAV primitives', () => {
  it('converts between float and int16 within tolerance', () => {
    const f = new Float32Array([0, 0.5, -0.5, 1, -1, 0.123]);
    const i = float32ToInt16(f);
    const back = int16ToFloat32(i);
    for (let k = 0; k < f.length; k += 1) {
      expect(Math.abs(back[k]! - f[k]!)).toBeLessThan(0.0001);
    }
  });

  it('encodes and decodes PCM16 WAV with extra chunks tolerated', () => {
    const samples = new Float32Array(1600);
    for (let i = 0; i < samples.length; i += 1) samples[i] = Math.sin((i / 1600) * Math.PI * 2) * 0.4;
    const wav = encodeWavPcm16(samples, 16000);
    const decoded = decodeWavPcm16(wav);
    expect(decoded.sampleRate).toBe(16000);
    expect(decoded.channels).toBe(1);
    expect(decoded.samples.length).toBe(1600);
    expect(decoded.durationMs).toBe(100);
    expect(rms(decoded.samples)).toBeGreaterThan(0.2);
    expect(peak(decoded.samples)).toBeGreaterThan(0.35);
  });

  it('rejects malformed and non-PCM WAV data', () => {
    expect(() => decodeWavPcm16(new Uint8Array(10))).toThrow(/too small/i);
    const wav = encodeWavFromInt16(new Int16Array(160), 16000);
    const bad = new Uint8Array(wav);
    bad[20] = 3; // non-PCM format
    expect(() => decodeWavPcm16(bad)).toThrow(/PCM/);
  });

  it('resamples 48k -> 16k at one third length', () => {
    const input = new Float32Array(4800);
    for (let i = 0; i < input.length; i += 1) input[i] = Math.sin((i / 4800) * Math.PI * 2 * 10);
    const out = resampleLinear(input, 48000, 16000);
    expect(out.length).toBe(1600);
  });

  it('bounded ring and utterance buffers drop oldest audio', () => {
    const ring = new SampleRingBuffer(4);
    ring.push(new Int16Array([1, 2, 3]));
    ring.push(new Int16Array([4, 5, 6]));
    expect(Array.from(ring.toInt16())).toEqual([3, 4, 5, 6]);
    expect(ring.length).toBe(4);
    ring.clear();
    expect(ring.length).toBe(0);

    const buf = new UtteranceBuffer(100, 16000); // 1.6s? actually 100ms = 1600 samples
    buf.append(new Int16Array(1600));
    expect(buf.durationMs()).toBe(100);
    buf.append(new Int16Array(1600)); // exceeds bound
    expect(buf.sampleCount()).toBe(1600);
    expect(buf.durationMs()).toBe(100);
  });

  it('concatenates chunks', () => {
    const joined = concatInt16([new Int16Array([1, 2]), new Int16Array([3])]);
    expect(Array.from(joined)).toEqual([1, 2, 3]);
  });
});

describe('AdaptiveEnergyVad', () => {
  it('ignores silence and short transients', () => {
    const vad = new AdaptiveEnergyVad({ sensitivity: 0.5 });
    const r1 = vad.processChunk(silence(200));
    expect(r1.every((r) => !r.speaking && r.event === 'none')).toBe(true);
    const r2 = vad.processChunk(speechLike(60)); // shorter than minSpeechMs
    expect(r2.some((r) => r.event === 'speech_start')).toBe(false);
    expect(vad.isSpeaking).toBe(false);
  });

  it('detects speech onset, captures frames and emits endpoint after trailing silence', () => {
    const vad = new AdaptiveEnergyVad({ sensitivity: 0.6, endSilenceMs: 300 });
    const pre = vad.processChunk(silence(200));
    expect(pre.some((r) => r.capture)).toBe(false);
    const speech = vad.processChunk(speechLike(500));
    const start = speech.find((r) => r.event === 'speech_start');
    expect(start).toBeDefined();
    expect(start?.speaking).toBe(true);
    expect(speech.some((r) => r.capture)).toBe(true);
    const tail = vad.processChunk(silence(500));
    const end = tail.find((r) => r.event === 'speech_end');
    expect(end).toBeDefined();
    expect(vad.isSpeaking).toBe(false);
  });

  it('raises threshold and emits barge_in during playback', () => {
    const vad = new AdaptiveEnergyVad({ sensitivity: 0.5, bargeInMinSpeechMs: 120 });
    // quiet ambient noise establishes floor
    vad.processChunk(silence(200, 0.002));
    const quietButNonSilent = speechLike(300, 0.035); // above normal threshold (~0.02) but below barge-in
    const res = vad.processChunk(quietButNonSilent, { playbackActive: true });
    expect(res.some((r) => r.event === 'barge_in')).toBe(false);
    const loud = vad.processChunk(speechLike(400, 0.35), { playbackActive: true });
    const barge = loud.find((r) => r.event === 'barge_in');
    expect(barge).toBeDefined();
    expect(barge?.bargeIn).toBe(true);
  });

  it('handles arbitrary chunk splitting and force flush', () => {
    const vad = new AdaptiveEnergyVad({ sensitivity: 0.6, endSilenceMs: 2000 });
    const full = speechLike(400);
    // Feed 123-sample chunks
    let started = false;
    for (let i = 0; i < full.length; i += 123) {
      const res = vad.processChunk(full.subarray(i, i + 123));
      if (res.some((r) => r.event === 'speech_start')) started = true;
    }
    expect(started).toBe(true);
    const flushed = vad.flush();
    expect(flushed.some((r) => r.event === 'speech_end')).toBe(true);
    expect(vad.isSpeaking).toBe(false);
  });

  it('ends very long utterances at maxUtteranceMs', () => {
    const vad = new AdaptiveEnergyVad({
      sensitivity: 0.6,
      maxUtteranceMs: 1000,
      endSilenceMs: 5000,
      minSpeechMs: 100,
    });
    let ended = false;
    for (let i = 0; i < 20 && !ended; i += 1) {
      const res = vad.processChunk(speechLike(200));
      if (res.some((r) => r.event === 'speech_end')) ended = true;
    }
    expect(ended).toBe(true);
  });

  it('clamps misconfigured options safely', () => {
    const vad = new AdaptiveEnergyVad({ sensitivity: 99, minSpeechMs: -5, maxUtteranceMs: 9999999 });
    expect(vad.config.sensitivity).toBe(1);
    expect(vad.config.minSpeechMs).toBeGreaterThan(0);
    expect(vad.config.maxUtteranceMs).toBe(120000);
  });
});
