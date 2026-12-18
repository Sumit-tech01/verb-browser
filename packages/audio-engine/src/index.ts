export const VOICE_SAMPLE_RATE = 16_000;
export const VOICE_FRAME_MS = 20;
export const VOICE_FRAME_SAMPLES = (VOICE_SAMPLE_RATE * VOICE_FRAME_MS) / 1000;

export function float32ToInt16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

export function int16ToFloat32(samples: Int16Array): Float32Array {
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i] ?? 0;
    out[i] = s < 0 ? s / 0x8000 : s / 0x7fff;
  }
  return out;
}

export function rms(samples: Float32Array | Int16Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const v = samples instanceof Float32Array ? (samples[i] ?? 0) : (samples[i] ?? 0) / 0x8000;
    sum += v * v;
  }
  return Math.sqrt(sum / samples.length);
}

export function peak(samples: Float32Array | Int16Array): number {
  let max = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const v =
      samples instanceof Float32Array ? Math.abs(samples[i] ?? 0) : Math.abs((samples[i] ?? 0) / 0x8000);
    if (v > max) max = v;
  }
  return max;
}

export function concatInt16(chunks: Int16Array[]): Int16Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Int16Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

export function concatFloat32(chunks: Float32Array[]): Float32Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/**
 * Linear interpolating resampler. The AudioWorklet performs the same operation
 * off the renderer UI thread; this implementation is used for tests and for
 * re-encoding imported fixtures.
 */
export function resampleLinear(
  input: Float32Array,
  inputRate: number,
  outputRate: number
): Float32Array {
  if (inputRate <= 0 || outputRate <= 0) throw new Error('Sample rates must be positive');
  if (input.length === 0) return new Float32Array(0);
  if (inputRate === outputRate) return new Float32Array(input);
  const ratio = inputRate / outputRate;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = input[Math.min(idx, input.length - 1)] ?? 0;
    const b = input[Math.min(idx + 1, input.length - 1)] ?? a;
    out[i] = a + (b - a) * frac;
  }
  return out;
}

/** Encode mono 16-bit PCM WAV from normalized float samples. */
export function encodeWavPcm16(samples: Float32Array, sampleRate = VOICE_SAMPLE_RATE): Uint8Array {
  const pcm = float32ToInt16(samples);
  return encodeWavFromInt16(pcm, sampleRate);
}

export function encodeWavFromInt16(pcm: Int16Array, sampleRate = VOICE_SAMPLE_RATE): Uint8Array {
  const dataBytes = pcm.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < pcm.length; i += 1) {
    view.setInt16(44 + i * 2, pcm[i] ?? 0, true);
  }
  return new Uint8Array(buffer);
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
}

function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) out += String.fromCharCode(view.getUint8(offset + i));
  return out;
}

export interface DecodedWav {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  samples: Float32Array;
  durationMs: number;
}

/** Parse a PCM16 WAV file, tolerating extra chunks (LIST/fact) before `data`. */
export function decodeWavPcm16(wav: Uint8Array): DecodedWav {
  if (wav.byteLength < 44) throw new Error('WAV file is too small');
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  if (readAscii(view, 0, 4) !== 'RIFF' || readAscii(view, 8, 4) !== 'WAVE') {
    throw new Error('Invalid WAV header');
  }
  let offset = 12;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataLength = 0;

  while (offset + 8 <= wav.byteLength) {
    const id = readAscii(view, offset, 4);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === 'fmt ') {
      if (body + 16 > wav.byteLength) throw new Error('Truncated WAV fmt chunk');
      audioFormat = view.getUint16(body, true);
      channels = view.getUint16(body + 2, true);
      sampleRate = view.getUint32(body + 4, true);
      bitsPerSample = view.getUint16(body + 14, true);
    } else if (id === 'data') {
      dataOffset = body;
      dataLength = Math.min(size, wav.byteLength - body);
      break;
    }
    offset = body + size + (size % 2);
  }

  if (audioFormat !== 1 || bitsPerSample !== 16) {
    throw new Error('Only 16-bit PCM WAV is supported');
  }
  if (channels !== 1) throw new Error('Only mono WAV is supported');
  if (sampleRate < 8000 || sampleRate > 192000) throw new Error('Unsupported WAV sample rate');
  if (dataOffset < 0 || dataLength <= 0) throw new Error('WAV contains no audio data');

  const sampleCount = Math.floor(dataLength / 2);
  const samples = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i += 1) {
    const s = view.getInt16(dataOffset + i * 2, true);
    samples[i] = s < 0 ? s / 0x8000 : s / 0x7fff;
  }
  return {
    sampleRate,
    channels,
    bitsPerSample,
    samples,
    durationMs: Math.round((sampleCount / sampleRate) * 1000),
  };
}

/** Bounded sample ring buffer. Drops the oldest audio when full. */
export class SampleRingBuffer {
  private readonly data: Int16Array;
  private writePos = 0;
  private filled = 0;

  constructor(readonly capacitySamples: number) {
    if (!Number.isInteger(capacitySamples) || capacitySamples <= 0) {
      throw new Error('Ring buffer capacity must be a positive integer');
    }
    this.data = new Int16Array(capacitySamples);
  }

  get length(): number {
    return this.filled;
  }

  clear(): void {
    this.writePos = 0;
    this.filled = 0;
  }

  push(samples: Int16Array): void {
    if (samples.length === 0) return;
    const input = samples.length > this.data.length ? samples.subarray(samples.length - this.data.length) : samples;
    for (let i = 0; i < input.length; i += 1) {
      this.data[this.writePos] = input[i] ?? 0;
      this.writePos = (this.writePos + 1) % this.data.length;
      if (this.filled < this.data.length) this.filled += 1;
    }
  }

  toInt16(): Int16Array {
    if (this.filled === 0) return new Int16Array(0);
    const out = new Int16Array(this.filled);
    const start = (this.writePos - this.filled + this.data.length) % this.data.length;
    for (let i = 0; i < this.filled; i += 1) {
      out[i] = this.data[(start + i) % this.data.length] ?? 0;
    }
    return out;
  }
}

/** Bounded utterance buffer with duration tracking; used for pre-roll + speech. */
export class UtteranceBuffer {
  private readonly ring: SampleRingBuffer;
  private sampleRate: number;

  constructor(maxDurationMs = 30_000, sampleRate = VOICE_SAMPLE_RATE) {
    this.sampleRate = sampleRate;
    this.ring = new SampleRingBuffer(Math.round((maxDurationMs / 1000) * sampleRate));
  }

  append(samples: Int16Array): void {
    this.ring.push(samples);
  }

  durationMs(): number {
    return Math.round((this.ring.length / this.sampleRate) * 1000);
  }

  sampleCount(): number {
    return this.ring.length;
  }

  read(): Int16Array {
    return this.ring.toInt16();
  }

  clear(): void {
    this.ring.clear();
  }
}

export interface VadConfig {
  sampleRate: number;
  frameMs: number;
  sensitivity: number; // 0..1 (0 = conservative, 1 = sensitive)
  minSpeechMs: number;
  endSilenceMs: number;
  preRollMs: number;
  maxUtteranceMs: number;
  bargeInThresholdMultiplier: number;
  bargeInMinSpeechMs: number;
}

export type VadEvent = 'none' | 'speech_start' | 'barge_in' | 'speech_end';

export interface VadFrameResult {
  event: VadEvent;
  speaking: boolean;
  capture: boolean;
  rms: number;
  noiseFloor: number;
  threshold: number;
  speechMs: number;
  silenceMs: number;
  bargeIn: boolean;
}

export const DEFAULT_VAD_CONFIG: VadConfig = {
  sampleRate: VOICE_SAMPLE_RATE,
  frameMs: VOICE_FRAME_MS,
  sensitivity: 0.55,
  minSpeechMs: 180,
  endSilenceMs: 700,
  preRollMs: 240,
  maxUtteranceMs: 30_000,
  bargeInThresholdMultiplier: 2.2,
  bargeInMinSpeechMs: 190,
};

export function clampVadConfig(partial?: Partial<VadConfig>): VadConfig {
  const cfg = { ...DEFAULT_VAD_CONFIG, ...partial };
  const sensitivity = Math.max(0, Math.min(1, cfg.sensitivity));
  const frameSamples = Math.round((cfg.sampleRate * cfg.frameMs) / 1000);
  return {
    ...cfg,
    sensitivity,
    frameMs: Math.max(10, Math.min(60, cfg.frameMs)),
    minSpeechMs: Math.max(frameSamples > 0 ? cfg.frameMs : 20, Math.min(1500, cfg.minSpeechMs)),
    endSilenceMs: Math.max(200, Math.min(3000, cfg.endSilenceMs)),
    preRollMs: Math.max(0, Math.min(1000, cfg.preRollMs)),
    maxUtteranceMs: Math.max(1000, Math.min(120_000, cfg.maxUtteranceMs)),
    bargeInThresholdMultiplier: Math.max(1.1, Math.min(6, cfg.bargeInThresholdMultiplier)),
    bargeInMinSpeechMs: Math.max(60, Math.min(1200, cfg.bargeInMinSpeechMs)),
  };
}

/**
 * Adaptive-energy VAD. Pure deterministic DSP with no ML runtime dependency.
 * It adapts to ambient noise while idle, requires sustained speech before
 * onset, and optionally raises its threshold during TTS playback to reduce
 * echo-triggered barge-in. (Echo cancellation is additionally provided by
 * Chromium's getUserMedia constraints.)
 */
export class AdaptiveEnergyVad {
  private readonly cfg: VadConfig;
  private readonly frameSamples: number;
  private leftover: Int16Array = new Int16Array(0);
  private noiseFloor = 0.004;
  private noiseInitialized = false;
  private active = false;
  private bargeInFired = false;
  private speechMs = 0;
  private silenceMs = 0;
  private candidateMs = 0;
  private utteranceMs = 0;

  constructor(partial?: Partial<VadConfig>) {
    this.cfg = clampVadConfig(partial);
    this.frameSamples = Math.round((this.cfg.sampleRate * this.cfg.frameMs) / 1000);
  }

  get config(): VadConfig {
    return this.cfg;
  }

  get isSpeaking(): boolean {
    return this.active;
  }

  get currentNoiseFloor(): number {
    return this.noiseFloor;
  }

  get preRollSamples(): number {
    return Math.round((this.cfg.preRollMs / 1000) * this.cfg.sampleRate);
  }

  reset(): void {
    this.leftover = new Int16Array(0);
    this.active = false;
    this.bargeInFired = false;
    this.speechMs = 0;
    this.silenceMs = 0;
    this.candidateMs = 0;
    this.utteranceMs = 0;
  }

  resetNoiseFloor(): void {
    this.noiseFloor = 0.004;
    this.noiseInitialized = false;
  }

  /** Process a full frame (frameSamples long, or shorter only when flushing). */
  processFrame(frame: Int16Array, opts?: { playbackActive?: boolean }): VadFrameResult {
    const float = int16ToFloat32(frame);
    const level = rms(float);
    if (!this.noiseInitialized) {
      this.noiseFloor = Math.max(0.002, Math.min(0.008, level));
      this.noiseInitialized = true;
    }

    const baseMultiplier = 2.5 - this.cfg.sensitivity * 1.0; // sensitivity 0.55 => ~1.95
    const baseThreshold = Math.max(0.011, this.noiseFloor * baseMultiplier + 0.004);
    const playback = Boolean(opts?.playbackActive);
    const threshold = playback ? baseThreshold * this.cfg.bargeInThresholdMultiplier : baseThreshold;
    const above = level >= threshold;

    if (!this.active) {
      // Track ambient noise only while idle, and descend quickly after loud transients.
      if (level < this.noiseFloor) {
        this.noiseFloor = this.noiseFloor * 0.7 + level * 0.3;
      } else {
        this.noiseFloor = this.noiseFloor * 0.96 + Math.min(level, baseThreshold) * 0.04;
      }
      if (above) {
        this.candidateMs += this.cfg.frameMs;
        const required = playback ? this.cfg.bargeInMinSpeechMs : this.cfg.minSpeechMs;
        if (this.candidateMs >= required) {
          this.active = true;
          this.bargeInFired = playback;
          this.speechMs = this.candidateMs;
          this.utteranceMs = this.candidateMs;
          this.silenceMs = 0;
          this.candidateMs = 0;
          return {
            event: playback ? 'barge_in' : 'speech_start',
            speaking: true,
            capture: true,
            rms: level,
            noiseFloor: this.noiseFloor,
            threshold,
            speechMs: this.speechMs,
            silenceMs: 0,
            bargeIn: playback,
          };
        }
      } else {
        this.candidateMs = Math.max(0, this.candidateMs - this.cfg.frameMs * 1.5);
      }
      return {
        event: 'none',
        speaking: false,
        capture: false,
        rms: level,
        noiseFloor: this.noiseFloor,
        threshold,
        speechMs: 0,
        silenceMs: 0,
        bargeIn: false,
      };
    }

    // Active utterance: use a slightly relaxed threshold so trailing consonants stay captured.
    const activeThreshold = threshold * 0.72;
    if (level >= activeThreshold) {
      this.speechMs += this.cfg.frameMs;
      this.silenceMs = 0;
    } else {
      this.silenceMs += this.cfg.frameMs;
    }
    this.utteranceMs += this.cfg.frameMs;
    const hitMax = this.utteranceMs >= this.cfg.maxUtteranceMs;
    const endedBySilence = this.silenceMs >= this.cfg.endSilenceMs;
    if (hitMax || endedBySilence) {
      this.active = false;
      const wasBargeIn = this.bargeInFired;
      this.bargeInFired = false;
      this.speechMs = 0;
      this.silenceMs = 0;
      this.candidateMs = 0;
      this.utteranceMs = 0;
      // Retain a fraction of trailing silence in noise tracking.
      this.noiseFloor = this.noiseFloor * 0.9 + Math.min(level, threshold) * 0.1;
      return {
        event: hitMax ? 'speech_end' : 'speech_end',
        speaking: false,
        capture: false,
        rms: level,
        noiseFloor: this.noiseFloor,
        threshold,
        speechMs: 0,
        silenceMs: 0,
        bargeIn: wasBargeIn,
      };
    }

    return {
      event: 'none',
      speaking: true,
      capture: true,
      rms: level,
      noiseFloor: this.noiseFloor,
      threshold,
      speechMs: this.speechMs,
      silenceMs: this.silenceMs,
      bargeIn: this.bargeInFired,
    };
  }

  /**
   * Process an arbitrary PCM16 chunk, splitting into fixed frames. Returns one
   * result per complete frame in order. Remainder is retained until next call.
   */
  processChunk(pcm: Int16Array, opts?: { playbackActive?: boolean }): VadFrameResult[] {
    const results: VadFrameResult[] = [];
    const combined = new Int16Array(this.leftover.length + pcm.length);
    combined.set(this.leftover, 0);
    combined.set(pcm, this.leftover.length);
    let offset = 0;
    while (combined.length - offset >= this.frameSamples) {
      results.push(this.processFrame(combined.subarray(offset, offset + this.frameSamples), opts));
      offset += this.frameSamples;
    }
    this.leftover = combined.slice(offset);
    return results;
  }

  /** Flush any buffered frame and force-close an active utterance. */
  flush(): VadFrameResult[] {
    const results: VadFrameResult[] = [];
    if (this.leftover.length > 0) {
      results.push(this.processFrame(this.leftover));
      this.leftover = new Int16Array(0);
    }
    if (this.active) {
      this.active = false;
      this.bargeInFired = false;
      this.speechMs = 0;
      this.silenceMs = 0;
      this.candidateMs = 0;
      this.utteranceMs = 0;
      results.push({
        event: 'speech_end',
        speaking: false,
        capture: false,
        rms: 0,
        noiseFloor: this.noiseFloor,
        threshold: 0,
        speechMs: 0,
        silenceMs: 0,
        bargeIn: false,
      });
    }
    return results;
  }
}
