import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { VOICE_SAMPLE_RATE, decodeWavPcm16 } from '@verb/audio-engine';
import type { VoiceLanguage, VoiceResolvedLanguage } from '@verb/shared-types';

export const LOCAL_TTS_PROVIDER_NOTE =
  'Uses macOS built-in /usr/bin/say and /usr/bin/afconvert at runtime. OS voices are not bundled or redistributed by Verb.';

export interface OsVoice {
  name: string;
  locale: string;
  language: string;
  sample: string;
}

export interface SpeechSynthesisProviderStatus {
  available: boolean;
  provider: 'macos_say' | 'unsupported';
  detail: string;
  platform: string;
}

export interface SynthesisInput {
  text: string;
  language: VoiceResolvedLanguage;
  preferredVoice?: string | null;
  rate?: number;
  signal?: AbortSignal;
}

export interface SynthesisChunkResult {
  text: string;
  language: VoiceResolvedLanguage;
  voice: string | null;
  audio: Uint8Array | null;
  mimeType: 'audio/wav' | null;
  sampleRate: number;
  provider: 'macos_say' | 'unsupported';
  synthesisMs: number;
  textOnlyFallbackReason: string | null;
}

export interface SpeechSynthesizer {
  getStatus(): Promise<SpeechSynthesisProviderStatus>;
  listVoices(): Promise<OsVoice[]>;
  resolveVoice(
    language: VoiceResolvedLanguage,
    preferredVoice?: string | null
  ): Promise<{ voice: string | null; fallbackReason: string | null }>;
  synthesize(input: SynthesisInput): Promise<SynthesisChunkResult>;
}

/** Strip markup and non-spoken artifacts before passing text to a local voice. */
export function sanitizeTextForSpeech(raw: string): string {
  let text = raw.replace(/\u0000/g, '');
  // Remove script/style blocks defensively in case raw HTML is ever passed.
  text = text.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  // Preserve link labels, drop hrefs.
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1');
  // Drop fenced code blocks rather than reading punctuation aloud.
  text = text.replace(/```[\s\S]*?```/g, ' code block omitted ');
  text = text.replace(/<[^>]+>/g, ' ');
  // Replace raw URLs with a short spoken phrase.
  text = text.replace(/https?:\/\/[^\s)]+/gi, ' link ');
  // Strip markdown emphasis/heading/blockquote markers and citation brackets.
  text = text.replace(/^[\s>#*-]+/gm, '');
  text = text.replace(/[*_`~]/g, '');
  text = text.replace(/\[\d+(?:[-,]\d+)*\]/g, '');
  text = text.replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>');
  text = text.replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ');
  return text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Split text into sentence-ish chunks suitable for low-latency local TTS.
 * Supports English punctuation and Devanagari danda (। / ॥).
 */
export function splitIntoSpeakableSegments(text: string, maxChars = 220): string[] {
  const clean = sanitizeTextForSpeech(text);
  if (!clean) return [];
  const hardLimit = Math.max(60, Math.min(600, maxChars));
  const rough = clean
    .split(/(?<=[.!?।॥])\s+|\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);
  const segments: string[] = [];
  for (const part of rough) {
    if (part.length <= hardLimit) {
      segments.push(part);
      continue;
    }
    // Break long sentences at clause boundaries, then whitespace.
    let remaining = part;
    while (remaining.length > hardLimit) {
      let cut = -1;
      const window = remaining.slice(0, hardLimit + 1);
      for (const re of [/[,;:]\s+/g, /\s+/g]) {
        let m: RegExpExecArray | null;
        while ((m = re.exec(window)) !== null) {
          if (m.index > hardLimit * 0.45) cut = m.index + m[0].length - 1;
        }
        if (cut > 0) break;
      }
      if (cut <= 0) cut = hardLimit;
      const piece = remaining.slice(0, cut).trim();
      if (piece) segments.push(piece);
      remaining = remaining.slice(cut).trim();
    }
    if (remaining) segments.push(remaining);
  }
  return segments.filter((s) => s.replace(/[^\p{L}\p{N}]/gu, '').length > 0);
}

/** Parse `say -v '?'` output into structured voice entries. */
export function parseSayVoicesOutput(output: string): OsVoice[] {
  const voices: OsVoice[] = [];
  for (const line of output.replace(/\r/g, '').split('\n')) {
    const match = /^(.+?)\s{2,}([a-z]{2,3}[_-][A-Za-z]{2,})\s*(?:#\s*(.*))?$/.exec(line.trimEnd());
    if (!match) continue;
    const name = match[1]!.trim();
    const locale = match[2]!.replace('_', '-');
    const lang = locale.split('-')[0]!.toLowerCase();
    if (!name || name.length > 80) continue;
    voices.push({ name, locale, language: lang, sample: (match[3] ?? '').trim() });
  }
  return voices;
}

export function selectVoiceForLanguage(
  voices: OsVoice[],
  language: VoiceResolvedLanguage,
  preferredVoice?: string | null,
  platform = process.platform
): { voice: string | null; fallbackReason: string | null } {
  if (platform !== 'darwin') {
    return {
      voice: null,
      fallbackReason:
        'Local OS speech synthesis is currently implemented for macOS only; no paid cloud TTS fallback is used.',
    };
  }
  if (language === 'mr') {
    // Never mislabel a Hindi voice as Marathi. Only use an actual Marathi locale voice.
    const mr = voices.find((v) => v.locale.toLowerCase().startsWith('mr'));
    if (!mr) {
      return {
        voice: null,
        fallbackReason:
          'No local Marathi (mr_IN) OS voice is installed on this machine. Showing the text response instead; Verb does not substitute a Hindi voice or cloud TTS.',
      };
    }
    return { voice: mr.name, fallbackReason: null };
  }
  const langVoices = voices.filter((v) => v.language === language || v.locale.toLowerCase().startsWith(`${language}-`));
  if (langVoices.length === 0) {
    const label = language === 'hi' ? 'Hindi (hi_IN)' : 'English';
    return {
      voice: null,
      fallbackReason: `No local ${label} OS voice is installed. Showing the text response instead; no paid cloud TTS is used.`,
    };
  }
  if (preferredVoice) {
    const pref = langVoices.find((v) => v.name === preferredVoice);
    if (pref) return { voice: pref.name, fallbackReason: null };
  }
  if (language === 'en') {
    const preferred = ['Samantha', 'Alex', 'Rishi', 'Daniel', 'Karen'];
    for (const p of preferred) {
      const found = langVoices.find((v) => v.name === p);
      if (found) return { voice: found.name, fallbackReason: null };
    }
    const us = langVoices.find((v) => v.locale === 'en-US');
    return { voice: (us ?? langVoices[0])!.name, fallbackReason: null };
  }
  if (language === 'hi') {
    const lekha = langVoices.find((v) => v.name === 'Lekha');
    return { voice: (lekha ?? langVoices[0])!.name, fallbackReason: null };
  }
  return { voice: langVoices[0]!.name, fallbackReason: null };
}

export interface MacOsSaySynthesizerOptions {
  platform?: NodeJS.Platform;
  sayPath?: string;
  afconvertPath?: string;
  tempRoot?: string;
  timeoutMs?: number;
}

export class MacOsSaySynthesizer implements SpeechSynthesizer {
  private readonly platform: NodeJS.Platform;
  private readonly sayPath: string;
  private readonly afconvertPath: string;
  private readonly tempRoot: string;
  private readonly timeoutMs: number;
  private voiceCache: { at: number; voices: OsVoice[] } | null = null;

  constructor(opts: MacOsSaySynthesizerOptions = {}) {
    this.platform = opts.platform ?? process.platform;
    this.sayPath = opts.sayPath ?? '/usr/bin/say';
    this.afconvertPath = opts.afconvertPath ?? '/usr/bin/afconvert';
    this.tempRoot = opts.tempRoot ?? os.tmpdir();
    this.timeoutMs = Math.max(3000, opts.timeoutMs ?? 20_000);
  }

  async getStatus(): Promise<SpeechSynthesisProviderStatus> {
    if (this.platform !== 'darwin') {
      return {
        available: false,
        provider: 'unsupported',
        detail:
          'Local OS say/afconvert synthesis is supported on macOS only. Verb uses text-only responses here; no paid cloud fallback is used.',
        platform: this.platform,
      };
    }
    const sayOk = isExecutable(this.sayPath);
    const afOk = isExecutable(this.afconvertPath);
    return {
      available: sayOk && afOk,
      provider: sayOk && afOk ? 'macos_say' : 'unsupported',
      detail:
        sayOk && afOk
          ? LOCAL_TTS_PROVIDER_NOTE
          : 'macOS say or afconvert is unavailable; Verb will show text-only responses.',
      platform: this.platform,
    };
  }

  async listVoices(forceRefresh = false): Promise<OsVoice[]> {
    if (this.platform !== 'darwin' || !isExecutable(this.sayPath)) return [];
    if (!forceRefresh && this.voiceCache && Date.now() - this.voiceCache.at < 60_000) {
      return this.voiceCache.voices;
    }
    const stdout = await runCapture(this.sayPath, ['-v', '?'], this.timeoutMs);
    const voices = parseSayVoicesOutput(stdout);
    this.voiceCache = { at: Date.now(), voices };
    return voices;
  }

  async resolveVoice(
    language: VoiceResolvedLanguage,
    preferredVoice?: string | null
  ): Promise<{ voice: string | null; fallbackReason: string | null }> {
    const status = await this.getStatus();
    if (!status.available) return { voice: null, fallbackReason: status.detail };
    const voices = await this.listVoices();
    const result = selectVoiceForLanguage(voices, language, preferredVoice, this.platform);
    if (result.voice && !voices.some((v) => v.name === result.voice)) {
      return { voice: null, fallbackReason: 'Selected local OS voice is not installed.' };
    }
    return result;
  }

  async synthesize(input: SynthesisInput): Promise<SynthesisChunkResult> {
    const started = Date.now();
    const text = sanitizeTextForSpeech(input.text);
    if (!text) throw new Error('No speakable text was provided.');
    if (text.length > 3000) throw new Error('TTS segment exceeds the 3000-character safety limit.');
    const status = await this.getStatus();
    if (!status.available) {
      return {
        text,
        language: input.language,
        voice: null,
        audio: null,
        mimeType: null,
        sampleRate: VOICE_SAMPLE_RATE,
        provider: 'unsupported',
        synthesisMs: 0,
        textOnlyFallbackReason: status.detail,
      };
    }
    const resolved = await this.resolveVoice(input.language, input.preferredVoice);
    if (!resolved.voice) {
      return {
        text,
        language: input.language,
        voice: null,
        audio: null,
        mimeType: null,
        sampleRate: VOICE_SAMPLE_RATE,
        provider: 'macos_say',
        synthesisMs: 0,
        textOnlyFallbackReason:
          resolved.fallbackReason ?? 'No suitable local voice is installed for this language.',
      };
    }
    const rate = Math.max(100, Math.min(320, input.rate ?? 180));
    const tempDir = await fsp.mkdtemp(path.join(this.tempRoot, 'verb-voice-tts-'));
    const aiffPath = path.join(tempDir, 'speech.aiff');
    const wavPath = path.join(tempDir, 'speech.wav');
    try {
      await runCapture(
        this.sayPath,
        ['-v', resolved.voice, '-r', String(rate), '-o', aiffPath, '--', text],
        this.timeoutMs,
        input.signal
      );
      await runCapture(
        this.afconvertPath,
        ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', aiffPath, wavPath],
        this.timeoutMs,
        input.signal
      );
      const audio = new Uint8Array(await fsp.readFile(wavPath));
      // Validate before returning to the renderer audio pipeline.
      const decoded = decodeWavPcm16(audio);
      if (decoded.sampleRate !== VOICE_SAMPLE_RATE || decoded.channels !== 1) {
        throw new Error('Synthesized audio has an unexpected format.');
      }
      if (decoded.samples.length === 0) throw new Error('Synthesized audio is empty.');
      return {
        text,
        language: input.language,
        voice: resolved.voice,
        audio,
        mimeType: 'audio/wav',
        sampleRate: decoded.sampleRate,
        provider: 'macos_say',
        synthesisMs: Date.now() - started,
        textOnlyFallbackReason: null,
      };
    } finally {
      await fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

function isExecutable(filePath: string): boolean {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function runCapture(
  command: string,
  args: string[],
  timeoutMs: number,
  signal?: AbortSignal
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Speech synthesis cancelled.'));
      return;
    }
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGKILL');
      reject(new Error(`Local speech synthesis timed out after ${timeoutMs} ms.`));
    }, timeoutMs);
    const onAbort = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill('SIGKILL');
      reject(new Error('Speech synthesis cancelled.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', (c: Buffer) => {
      stdout += c.toString('utf8');
      if (stdout.length > 100_000) stdout = stdout.slice(-50_000);
    });
    child.stderr.on('data', (c: Buffer) => {
      stderr += c.toString('utf8');
      if (stderr.length > 20_000) stderr = stderr.slice(-5000);
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(new Error(`Local speech synthesis failed to start: ${err.message}`));
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (code !== 0) {
        reject(
          new Error(
            `Local speech synthesis exited with code ${code}: ${stderr.trim().slice(0, 300)}`
          )
        );
        return;
      }
      resolve(stdout);
    });
  });
}

export function supportedTtsLanguages(
  voices: OsVoice[],
  platform = process.platform
): Record<VoiceResolvedLanguage, string | null> {
  const pick = (lang: VoiceResolvedLanguage): string | null =>
    selectVoiceForLanguage(voices, lang, null, platform).voice;
  return { en: pick('en'), hi: pick('hi'), mr: pick('mr') };
}

export type { VoiceLanguage };
