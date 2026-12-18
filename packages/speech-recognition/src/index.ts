import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  VOICE_SAMPLE_RATE,
  encodeWavFromInt16,
  int16ToFloat32,
  float32ToInt16,
} from '@verb/audio-engine';
import type {
  VoiceLanguage,
  VoiceModelManifestEntry,
  VoiceResolvedLanguage,
} from '@verb/shared-types';

export const WHISPER_CPP_LICENSE = 'MIT';
export const WHISPER_CPP_ATTRIBUTION = 'whisper.cpp by Georgi Gerganov and contributors (MIT License)';
export const WHISPER_MODEL_SOURCE_ATTRIBUTION =
  'OpenAI Whisper multilingual weights converted to GGML by ggerganov/whisper.cpp (MIT License; weights derived from OpenAI Whisper MIT release)';

function modelUrl(fileName: string): string {
  return `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${fileName}`;
}

/**
 * Verified local model catalog. Sizes and SHA-256 digests were computed on the
 * reference darwin-x64 host from Hugging Face-hosted GGML files.
 */
export const VOICE_MODEL_MANIFEST: VoiceModelManifestEntry[] = [
  {
    id: 'whisper-tiny-q5_1',
    name: 'Whisper Tiny (q5_1)',
    fileName: 'ggml-tiny-q5_1.bin',
    url: modelUrl('ggml-tiny-q5_1.bin'),
    sizeBytes: 32_152_673,
    sha256: '818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7',
    languages: ['en', 'hi', 'mr'],
    description:
      'Fastest multilingual model. Best for quick commands and low-power CPUs; weaker on Hindi/Marathi and accents.',
    license: 'MIT',
    licenseUrl: 'https://github.com/ggerganov/whisper.cpp/blob/master/LICENSE',
    runtime: 'whisper.cpp',
    quantization: 'q5_1',
    recommendedRamMb: 400,
    speedClass: 'fastest',
    qualityClass: 'basic',
    sourceAttribution: WHISPER_MODEL_SOURCE_ATTRIBUTION,
  },
  {
    id: 'whisper-base-q5_1',
    name: 'Whisper Base (q5_1)',
    fileName: 'ggml-base-q5_1.bin',
    url: modelUrl('ggml-base-q5_1.bin'),
    sizeBytes: 59_707_625,
    sha256: '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898',
    languages: ['en', 'hi', 'mr'],
    description:
      'Balanced local accuracy and latency for English and Devanagari commands on CPU-only hardware.',
    license: 'MIT',
    licenseUrl: 'https://github.com/ggerganov/whisper.cpp/blob/master/LICENSE',
    runtime: 'whisper.cpp',
    quantization: 'q5_1',
    recommendedRamMb: 600,
    speedClass: 'balanced',
    qualityClass: 'good',
    sourceAttribution: WHISPER_MODEL_SOURCE_ATTRIBUTION,
  },
  {
    id: 'whisper-small-q5_1',
    name: 'Whisper Small (q5_1)',
    fileName: 'ggml-small-q5_1.bin',
    url: modelUrl('ggml-small-q5_1.bin'),
    sizeBytes: 190_085_487,
    sha256: 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb',
    languages: ['en', 'hi', 'mr'],
    description:
      'Highest local accuracy in this catalog, including Hindi/Devanagari. Slower on CPU; full utterances are transcribed after endpointing.',
    license: 'MIT',
    licenseUrl: 'https://github.com/ggerganov/whisper.cpp/blob/master/LICENSE',
    runtime: 'whisper.cpp',
    quantization: 'q5_1',
    recommendedRamMb: 1400,
    speedClass: 'highest_local_accuracy',
    qualityClass: 'best_local',
    sourceAttribution: WHISPER_MODEL_SOURCE_ATTRIBUTION,
  },
];

export function listVoiceModels(): VoiceModelManifestEntry[] {
  return VOICE_MODEL_MANIFEST.map((entry) => ({ ...entry }));
}

export function getVoiceModel(modelId: string): VoiceModelManifestEntry | null {
  const found = VOICE_MODEL_MANIFEST.find((m) => m.id === modelId);
  return found ? { ...found } : null;
}

export interface ModelVerificationResult {
  ok: boolean;
  sizeBytes: number;
  actualSha256: string | null;
  reason: string | null;
}

export async function computeFileSha256(filePath: string): Promise<string> {
  return await new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

export async function verifyModelFile(
  filePath: string,
  manifest: VoiceModelManifestEntry
): Promise<ModelVerificationResult> {
  let stat: fs.Stats;
  try {
    stat = await fsp.lstat(filePath);
  } catch {
    return { ok: false, sizeBytes: 0, actualSha256: null, reason: 'Model file does not exist.' };
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    return {
      ok: false,
      sizeBytes: stat.size,
      actualSha256: null,
      reason: 'Model path must be a regular file (symlinks are rejected).',
    };
  }
  if (stat.size !== manifest.sizeBytes) {
    return {
      ok: false,
      sizeBytes: stat.size,
      actualSha256: null,
      reason: `Model size mismatch: expected ${manifest.sizeBytes} bytes, found ${stat.size}.`,
    };
  }
  const sha = await computeFileSha256(filePath);
  if (sha !== manifest.sha256) {
    return {
      ok: false,
      sizeBytes: stat.size,
      actualSha256: sha,
      reason: 'Model SHA-256 verification failed; file is corrupt or was modified.',
    };
  }
  return { ok: true, sizeBytes: stat.size, actualSha256: sha, reason: null };
}

export function findWhisperBinary(
  env: NodeJS.ProcessEnv = process.env,
  opts: { includeSystemPaths?: boolean } = {}
): string | null {
  const candidates: string[] = [];
  if (env.VERB_WHISPER_BINARY) candidates.push(env.VERB_WHISPER_BINARY);
  if (opts.includeSystemPaths !== false) {
    candidates.push('/usr/local/bin/whisper-cli', '/opt/homebrew/bin/whisper-cli', '/usr/bin/whisper-cli');
  }
  const pathVar = env.PATH ?? '';
  for (const dir of pathVar.split(path.delimiter)) {
    if (!dir) continue;
    candidates.push(path.join(dir, 'whisper-cli'));
  }
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    if (!path.isAbsolute(candidate)) continue;
    try {
      const stat = fs.statSync(candidate);
      if (!stat.isFile()) continue;
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // Try next candidate.
    }
  }
  return null;
}

export interface TranscriptionInput {
  pcm: Int16Array;
  sampleRate?: number;
  language: VoiceLanguage;
  modelId: string;
  profileId?: string;
  prompt?: string;
  signal?: AbortSignal;
}

export interface TranscriptionResult {
  text: string;
  language: VoiceResolvedLanguage;
  requestedLanguage: VoiceLanguage;
  modelId: string;
  durationMs: number;
  inferenceMs: number;
  provider: 'whisper.cpp';
  empty: boolean;
}

export interface RecognitionCapability {
  available: boolean;
  binaryPath: string | null;
  binaryAvailable: boolean;
  modelInstalled: boolean;
  modelVerified: boolean;
  detail: string;
}

export interface SpeechRecognizer {
  readonly provider: 'whisper.cpp';
  getCapability(modelId: string, profileId?: string): Promise<RecognitionCapability>;
  transcribe(input: TranscriptionInput): Promise<TranscriptionResult>;
}

export interface WhisperCppRecognizerOptions {
  binaryPath?: string | null;
  resolveModelPath: (modelId: string, profileId?: string) => Promise<string | null> | string | null;
  modelCatalog?: VoiceModelManifestEntry[];
  threads?: number;
  timeoutMs?: number;
  tempRoot?: string;
  env?: NodeJS.ProcessEnv;
}

export function resolveDetectedLanguage(
  requested: VoiceLanguage,
  text: string
): VoiceResolvedLanguage {
  if (requested === 'en' || requested === 'hi' || requested === 'mr') return requested;
  if (/[\u0900-\u097F]/.test(text)) {
    // Whisper does not return a language tag through the CLI output; use
    // Marathi-specific markers when present, otherwise default Devanagari to Hindi.
    const marathiMarkers = /(आहे|आहेत|करा|करतो|करते|मला|माझ|तुम्ह|आम्ह|उघडा|बंद|पान|शोधा|सांगा|थांब)/;
    return marathiMarkers.test(text) ? 'mr' : 'hi';
  }
  const devanagari = /[\u0900-\u097F]/.test(text);
  if (devanagari) return 'hi';
  return 'en';
}

/** Parse whisper-cli stdout, accepting both timestamped and plain segments. */
export function parseWhisperOutput(stdout: string): string {
  const lines = stdout.replace(/\r/g, '').split('\n');
  const parts: string[] = [];
  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line) continue;
    // Ignore stderr-style diagnostics if merged into stdout.
    if (
      /^(whisper_|system_info|ggml_|read_audio_data|main:|output_|error:|warning:)/i.test(line)
    ) {
      continue;
    }
    line = line.replace(/^\[[\d:.\s]+-->[\d:.\s]+\]\s*/, '');
    line = line.replace(/^\[\d{2}:\d{2}:\d{2}[.,]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[.,]\d{3}\]\s*/, '');
    line = line.replace(/\[(BLANK_AUDIO|MUSIC|SILENCE|NOISE)\]/gi, '').trim();
    if (!line) continue;
    if (/^\(.*\)$/.test(line)) continue; // (music), (laughter) style annotations
    parts.push(line);
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export class WhisperCppRecognizer implements SpeechRecognizer {
  readonly provider = 'whisper.cpp' as const;
  private readonly binaryPath: string | null;
  private readonly catalog: VoiceModelManifestEntry[];
  private readonly verifiedCache = new Map<string, { size: number; mtimeMs: number; modelId: string }>();
  private readonly threads: number;
  private readonly timeoutMs: number;
  private readonly tempRoot: string;
  private readonly modelPaths = new Map<string, string>();

  constructor(private readonly opts: WhisperCppRecognizerOptions) {
    this.binaryPath =
      opts.binaryPath === undefined ? findWhisperBinary(opts.env ?? process.env) : opts.binaryPath;
    this.catalog = opts.modelCatalog ?? VOICE_MODEL_MANIFEST;
    const cpuCount = typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length;
    this.threads = Math.max(1, Math.min(8, opts.threads ?? Math.min(4, cpuCount)));
    this.timeoutMs = Math.max(5000, opts.timeoutMs ?? 45_000);
    this.tempRoot = opts.tempRoot ?? os.tmpdir();
  }

  private getManifest(modelId: string): VoiceModelManifestEntry | null {
    return this.catalog.find((m) => m.id === modelId) ?? null;
  }

  private async resolveModel(modelId: string, profileId?: string): Promise<string | null> {
    const key = `${profileId ?? ''}:${modelId}`;
    const cached = this.modelPaths.get(key);
    if (cached) return cached;
    const resolved = await this.opts.resolveModelPath(modelId, profileId);
    if (!resolved) return null;
    this.modelPaths.set(key, resolved);
    return resolved;
  }

  async getCapability(modelId: string, profileId?: string): Promise<RecognitionCapability> {
    const manifest = this.getManifest(modelId);
    if (!manifest) {
      return {
        available: false,
        binaryPath: this.binaryPath,
        binaryAvailable: Boolean(this.binaryPath),
        modelInstalled: false,
        modelVerified: false,
        detail: `Unknown voice recognition model "${modelId}".`,
      };
    }
    if (!this.binaryPath) {
      return {
        available: false,
        binaryPath: null,
        binaryAvailable: false,
        modelInstalled: false,
        modelVerified: false,
        detail:
          'Local whisper-cli binary was not found. Install whisper.cpp (MIT) or set VERB_WHISPER_BINARY. No binary is bundled with Verb.',
      };
    }
    const modelPath = await this.resolveModel(modelId, profileId);
    if (!modelPath) {
      return {
        available: false,
        binaryPath: this.binaryPath,
        binaryAvailable: true,
        modelInstalled: false,
        modelVerified: false,
        detail: 'Selected recognition model is not installed for this profile.',
      };
    }
    let stat: fs.Stats;
    try {
      stat = await fsp.lstat(modelPath);
    } catch {
      return {
        available: false,
        binaryPath: this.binaryPath,
        binaryAvailable: true,
        modelInstalled: false,
        modelVerified: false,
        detail: 'Selected recognition model file is missing.',
      };
    }
    const cached = this.verifiedCache.get(modelPath);
    if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs && cached.modelId === modelId) {
      return {
        available: true,
        binaryPath: this.binaryPath,
        binaryAvailable: true,
        modelInstalled: true,
        modelVerified: true,
        detail: 'Local whisper.cpp and verified model are ready (CPU-only, -ng).',
      };
    }
    const verification = await verifyModelFile(modelPath, manifest);
    if (!verification.ok) {
      return {
        available: false,
        binaryPath: this.binaryPath,
        binaryAvailable: true,
        modelInstalled: true,
        modelVerified: false,
        detail: verification.reason ?? 'Model verification failed.',
      };
    }
    this.verifiedCache.set(modelPath, { size: stat.size, mtimeMs: stat.mtimeMs, modelId });
    return {
      available: true,
      binaryPath: this.binaryPath,
      binaryAvailable: true,
      modelInstalled: true,
      modelVerified: true,
      detail: 'Local whisper.cpp and verified model are ready (CPU-only, -ng).',
    };
  }

  async transcribe(input: TranscriptionInput): Promise<TranscriptionResult> {
    const manifest = this.getManifest(input.modelId);
    if (!manifest) throw new Error(`Unknown voice recognition model "${input.modelId}".`);
    const capability = await this.getCapability(input.modelId, input.profileId);
    if (!capability.available || !this.binaryPath) throw new Error(capability.detail);
    const modelPath = await this.resolveModel(input.modelId, input.profileId);
    if (!modelPath) throw new Error('Selected recognition model path is unavailable.');
    if (input.signal?.aborted) throw new Error('Transcription cancelled.');

    const sampleRate = input.sampleRate ?? VOICE_SAMPLE_RATE;
    if (sampleRate !== VOICE_SAMPLE_RATE) {
      throw new Error('WhisperCppRecognizer expects 16 kHz mono PCM.');
    }
    const started = Date.now();
    const pcmDurationMs = Math.round((input.pcm.length / sampleRate) * 1000);
    if (input.pcm.length === 0) {
      return {
        text: '',
        language: resolveDetectedLanguage(input.language, ''),
        requestedLanguage: input.language,
        modelId: input.modelId,
        durationMs: 0,
        inferenceMs: 0,
        provider: 'whisper.cpp',
        empty: true,
      };
    }

    const tempDir = await fsp.mkdtemp(path.join(this.tempRoot, 'verb-voice-stt-'));
    const wavPath = path.join(tempDir, 'utterance.wav');
    try {
      await fsp.writeFile(wavPath, encodeWavFromInt16(input.pcm, sampleRate), { mode: 0o600 });
      const args = [
        '-ng',
        '-m',
        modelPath,
        '-f',
        wavPath,
        '-l',
        input.language === 'auto' ? 'auto' : input.language,
        '-t',
        String(this.threads),
      ];
      if (input.prompt && input.prompt.trim()) {
        args.push('--prompt', input.prompt.trim().slice(0, 500));
      }
      const stdout = await runCommand(this.binaryPath, args, this.timeoutMs, input.signal);
      const text = parseWhisperOutput(stdout);
      const language = resolveDetectedLanguage(input.language, text);
      return {
        text,
        language,
        requestedLanguage: input.language,
        modelId: input.modelId,
        durationMs: pcmDurationMs,
        inferenceMs: Date.now() - started,
        provider: 'whisper.cpp',
        empty: text.length === 0,
      };
    } finally {
      await fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

function runCommand(
  command: string,
  args: string[],
  timeoutMs: number,
  signal?: AbortSignal
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGKILL');
      reject(new Error(`Speech recognition timed out after ${timeoutMs} ms.`));
    }, timeoutMs);

    const onAbort = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill('SIGKILL');
      reject(new Error('Transcription cancelled.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      if (stdout.length > 200_000) stdout = stdout.slice(-100_000);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 20_000) stderr = stderr.slice(-10_000);
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(new Error(`Failed to launch local speech recognizer: ${err.message}`));
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (code !== 0) {
        const detail = stderr.trim().split('\n').slice(-3).join(' ').slice(0, 300);
        reject(new Error(`Local speech recognizer exited with code ${code}: ${detail}`));
        return;
      }
      // whisper-cli writes transcript to stdout; fall back to stderr if a build changes stream routing.
      const parsedStdout = parseWhisperOutput(stdout);
      resolve(parsedStdout || parseWhisperOutput(stderr));
    });
  });
}

export interface PartialTranscriptionSnapshot {
  text: string;
  sequence: number;
  inferenceMs: number;
  empty: boolean;
}

export interface ChunkedSessionOptions {
  recognizer: SpeechRecognizer;
  modelId: string;
  profileId?: string;
  language: VoiceLanguage;
  minCharsForPartial?: number;
  maxPartialCalls?: number;
}

/**
 * Bounded sliding-window helper for interim transcripts. Full-utterance
 * transcription remains authoritative; partials are strictly advisory and
 * never execute actions. Only one partial inference may be in flight, and
 * partial snapshots are capped to the trailing window.
 */
export class ChunkedTranscriptionSession {
  private readonly samples: Int16Array[] = [];
  private totalSamples = 0;
  private inFlight = false;
  private sequence = 0;
  private calls = 0;
  private readonly maxPartialSamples: number;
  private readonly maxCalls: number;

  constructor(private readonly opts: ChunkedSessionOptions) {
    const sr = VOICE_SAMPLE_RATE;
    this.maxPartialSamples = sr * 14; // trailing 14 seconds
    this.maxCalls = Math.max(1, opts.maxPartialCalls ?? 12);
  }

  append(pcm: Int16Array): void {
    if (pcm.length === 0) return;
    let incoming = pcm;
    if (incoming.length > this.maxPartialSamples) {
      incoming = incoming.slice(incoming.length - this.maxPartialSamples);
    }
    this.samples.push(incoming);
    this.totalSamples += incoming.length;
    while (this.totalSamples > this.maxPartialSamples && this.samples.length > 0) {
      const excess = this.totalSamples - this.maxPartialSamples;
      const first = this.samples[0]!;
      if (first.length <= excess) {
        this.samples.shift();
        this.totalSamples -= first.length;
      } else {
        this.samples[0] = first.slice(excess);
        this.totalSamples -= excess;
      }
    }
  }

  clear(): void {
    this.samples.length = 0;
    this.totalSamples = 0;
  }

  get durationMs(): number {
    return Math.round((this.totalSamples / VOICE_SAMPLE_RATE) * 1000);
  }

  get busy(): boolean {
    return this.inFlight;
  }

  canRequestPartial(): boolean {
    return (
      !this.inFlight &&
      this.calls < this.maxCalls &&
      this.durationMs >= 900 &&
      this.totalSamples > VOICE_SAMPLE_RATE * 0.8
    );
  }

  snapshotPcm(): Int16Array {
    let total = 0;
    for (const c of this.samples) total += c.length;
    const out = new Int16Array(total);
    let offset = 0;
    for (const c of this.samples) {
      out.set(c, offset);
      offset += c.length;
    }
    return out;
  }

  async requestPartial(signal?: AbortSignal): Promise<PartialTranscriptionSnapshot | null> {
    if (!this.canRequestPartial()) return null;
    this.inFlight = true;
    const seq = this.sequence;
    this.sequence += 1;
    this.calls += 1;
    try {
      const pcm = this.snapshotPcm();
      const result = await this.opts.recognizer.transcribe({
        pcm,
        language: this.opts.language,
        modelId: this.opts.modelId,
        profileId: this.opts.profileId,
        signal,
      });
      if (seq < this.sequence - 1) return null; // a newer partial was queued; keep only latest
      return {
        text: result.text,
        sequence: seq,
        inferenceMs: result.inferenceMs,
        empty: result.empty,
      };
    } finally {
      this.inFlight = false;
    }
  }
}

export function floatPcmToInt16(samples: Float32Array): Int16Array {
  return float32ToInt16(samples);
}

export function int16PcmToFloat(samples: Int16Array): Float32Array {
  return int16ToFloat32(samples);
}

export { VOICE_SAMPLE_RATE };
