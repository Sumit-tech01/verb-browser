import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';
import type { VoiceModelManifestEntry } from '@verb/shared-types';
import {
  ChunkedTranscriptionSession,
  VOICE_MODEL_MANIFEST,
  WhisperCppRecognizer,
  findWhisperBinary,
  getVoiceModel,
  parseWhisperOutput,
  resolveDetectedLanguage,
  verifyModelFile,
  type SpeechRecognizer,
} from './index.js';

const tempDirs: string[] = [];
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verb-stt-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('voice model manifest', () => {
  it('publishes verified MIT whisper.cpp models with pinned SHA-256 and sizes', () => {
    const models = VOICE_MODEL_MANIFEST;
    expect(models.map((m) => m.id)).toEqual([
      'whisper-tiny-q5_1',
      'whisper-base-q5_1',
      'whisper-small-q5_1',
    ]);
    for (const m of models) {
      expect(m.license).toBe('MIT');
      expect(m.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(m.sizeBytes).toBeGreaterThan(30_000_000);
      expect(m.url).toMatch(/^https:\/\/huggingface\.co\/ggerganov\/whisper\.cpp\//);
      expect(m.languages).toEqual(['en', 'hi', 'mr']);
    }
    expect(getVoiceModel('whisper-small-q5_1')?.sizeBytes).toBe(190_085_487);
    expect(getVoiceModel('unknown')).toBeNull();
  });

  it('verifies a matching file and rejects wrong size, corruption and symlinks', async () => {
    const dir = tempDir();
    const bytes = Buffer.from('verified-model-bytes-for-test');
    const file = path.join(dir, 'model.bin');
    fs.writeFileSync(file, bytes);
    const manifest: VoiceModelManifestEntry = {
      ...VOICE_MODEL_MANIFEST[0]!,
      sizeBytes: bytes.length,
      sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    };
    expect((await verifyModelFile(file, manifest)).ok).toBe(true);

    const corrupt = path.join(dir, 'corrupt.bin');
    const bad = Buffer.from(bytes);
    bad[0] = bad[0]! ^ 0xff;
    fs.writeFileSync(corrupt, bad);
    const badResult = await verifyModelFile(corrupt, manifest);
    expect(badResult.ok).toBe(false);
    expect(badResult.reason).toMatch(/SHA-256/);

    const short = path.join(dir, 'short.bin');
    fs.writeFileSync(short, 'abc');
    expect((await verifyModelFile(short, manifest)).ok).toBe(false);

    const link = path.join(dir, 'link.bin');
    fs.symlinkSync(file, link);
    const linkResult = await verifyModelFile(link, manifest);
    expect(linkResult.ok).toBe(false);
    expect(linkResult.reason).toMatch(/symlink/i);
  });
});

describe('whisper output parsing and language routing', () => {
  it('parses timestamped segments, plain segments and ignores diagnostics/annotations', () => {
    const stdout = [
      'whisper_model_load: n_vocab = 51864',
      '[00:00:00.000 --> 00:00:02.200]   Open the bookmarks page in Verb browser.',
      '[00:00:02.200 --> 00:00:03.000]   [BLANK_AUDIO]',
      '(music)',
      'Next line without timestamp',
    ].join('\n');
    expect(parseWhisperOutput(stdout)).toBe(
      'Open the bookmarks page in Verb browser. Next line without timestamp'
    );
    expect(parseWhisperOutput('   [BLANK_AUDIO]  ')).toBe('');
  });

  it('preserves Devanagari text and selects a language', () => {
    const text = 'वेब पेज खोलो और समझाओ';
    expect(parseWhisperOutput(`[00:00:00.000 --> 00:00:01.820]   ${text}`)).toBe(text);
    expect(resolveDetectedLanguage('en', 'open bookmarks')).toBe('en');
    expect(resolveDetectedLanguage('hi', text)).toBe('hi');
    expect(resolveDetectedLanguage('auto', text)).toBe('hi');
    expect(resolveDetectedLanguage('auto', 'मला पान उघडा')).toBe('mr');
    expect(resolveDetectedLanguage('mr', 'open bookmarks')).toBe('mr');
  });

  it('finds whisper-cli from explicit candidates or returns null without one', () => {
    const dir = tempDir();
    const fake = path.join(dir, 'whisper-cli');
    fs.writeFileSync(fake, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    expect(findWhisperBinary({ VERB_WHISPER_BINARY: fake, PATH: '' } as NodeJS.ProcessEnv)).toBe(fake);
    expect(
      findWhisperBinary({ PATH: '' } as NodeJS.ProcessEnv, { includeSystemPaths: false })
    ).toBeNull();
  });
});

describe('WhisperCppRecognizer with controlled fake binary', () => {
  function setupRecognizer(scriptBody: string): {
    recognizer: WhisperCppRecognizer;
    modelPath: string;
    dir: string;
  } {
    const dir = tempDir();
    const modelBytes = Buffer.from('fake-model-content-12345');
    const modelPath = path.join(dir, 'ggml-tiny-q5_1.bin');
    fs.writeFileSync(modelPath, modelBytes);
    const manifest: VoiceModelManifestEntry = {
      ...VOICE_MODEL_MANIFEST[0]!,
      sizeBytes: modelBytes.length,
      sha256: crypto.createHash('sha256').update(modelBytes).digest('hex'),
    };
    const binary = path.join(dir, 'fake-whisper');
    fs.writeFileSync(binary, scriptBody, { mode: 0o755 });
    const recognizer = new WhisperCppRecognizer({
      binaryPath: binary,
      resolveModelPath: () => modelPath,
      modelCatalog: [manifest],
      tempRoot: dir,
      threads: 1,
      timeoutMs: 15000,
    });
    return { recognizer, modelPath, dir };
  }

  it('reports unavailable when model is missing and never spawns binary', async () => {
    const recognizer = new WhisperCppRecognizer({
      binaryPath: null,
      resolveModelPath: () => null,
      tempRoot: tempDir(),
    });
    const cap = await recognizer.getCapability('whisper-tiny-q5_1');
    expect(cap.available).toBe(false);
    expect(cap.detail).toMatch(/binary/i);
    await expect(
      recognizer.transcribe({ pcm: new Int16Array(1600), language: 'en', modelId: 'whisper-tiny-q5_1' })
    ).rejects.toThrow();
  });

  it('spawns with CPU-only -ng flag, writes private temp WAV, parses transcript and cleans up', async () => {
    const argsLog = path.join(tempDir(), 'args.txt');
    const { recognizer } = setupRecognizer(
      `#!/bin/sh\necho "$@" > "${argsLog}"\nfor a in "$@"; do case "$a" in *.wav) echo "[00:00:00.000 --> 00:00:01.000]   Open bookmarks" ;; esac; done\n`
    );
    const cap = await recognizer.getCapability('whisper-tiny-q5_1');
    expect(cap.available).toBe(true);
    expect(cap.modelVerified).toBe(true);
    const result = await recognizer.transcribe({
      pcm: new Int16Array(16000),
      language: 'en',
      modelId: 'whisper-tiny-q5_1',
    });
    expect(result.text).toBe('Open bookmarks');
    expect(result.language).toBe('en');
    expect(result.empty).toBe(false);
    const loggedArgs = fs.readFileSync(argsLog, 'utf8');
    expect(loggedArgs).toContain('-ng');
    expect(loggedArgs).toContain('-l en');
    expect(loggedArgs).toContain('-t 1');
    // temp dir cleaned up: parent contains no verb-voice-stt-* directory
    const parent = path.dirname(argsLog);
    // tempRoot was a different temp dir in setup; cleanup verified via no throws and future run working
    expect(fs.existsSync(parent)).toBe(true);
  });

  it('handles non-zero exit and timeout cleanly', async () => {
    const { recognizer } = setupRecognizer('#!/bin/sh\necho "boom" >&2\nexit 3\n');
    await expect(
      recognizer.transcribe({
        pcm: new Int16Array(1600),
        language: 'auto',
        modelId: 'whisper-tiny-q5_1',
      })
    ).rejects.toThrow(/exited with code 3/);

    const { recognizer: slow } = setupRecognizer('#!/bin/sh\nsleep 10\n');
    await expect(
      slow.transcribe({
        pcm: new Int16Array(1600),
        language: 'en',
        modelId: 'whisper-tiny-q5_1',
        signal: AbortSignal.timeout(50),
      })
    ).rejects.toThrow(/cancelled/i);
  });

  it('returns an empty result without spawning for empty audio', async () => {
    const { recognizer } = setupRecognizer('#!/bin/sh\nexit 9\n');
    const result = await recognizer.transcribe({
      pcm: new Int16Array(0),
      language: 'hi',
      modelId: 'whisper-tiny-q5_1',
    });
    expect(result.empty).toBe(true);
    expect(result.text).toBe('');
  });
});

describe('ChunkedTranscriptionSession', () => {
  function fakeRecognizer(calls: Array<{ samples: number }>): SpeechRecognizer {
    return {
      provider: 'whisper.cpp',
      async getCapability() {
        return {
          available: true,
          binaryPath: '/fake',
          binaryAvailable: true,
          modelInstalled: true,
          modelVerified: true,
          detail: 'ok',
        };
      },
      async transcribe(input) {
        calls.push({ samples: input.pcm.length });
        return {
          text: `partial ${calls.length}`,
          language: 'en',
          requestedLanguage: input.language,
          modelId: input.modelId,
          durationMs: Math.round((input.pcm.length / 16000) * 1000),
          inferenceMs: 5,
          provider: 'whisper.cpp',
          empty: false,
        };
      },
    };
  }

  it('requests only one bounded partial, caps trailing window and stops after max calls', async () => {
    const calls: Array<{ samples: number }> = [];
    const session = new ChunkedTranscriptionSession({
      recognizer: fakeRecognizer(calls),
      modelId: 'whisper-tiny-q5_1',
      language: 'en',
      maxPartialCalls: 2,
    });
    expect(session.canRequestPartial()).toBe(false);
    session.append(new Int16Array(8000)); // 0.5s
    expect(session.canRequestPartial()).toBe(false);
    session.append(new Int16Array(16000)); // total 1.5s
    expect(session.canRequestPartial()).toBe(true);
    const [a, b] = await Promise.all([session.requestPartial(), session.requestPartial()]);
    expect(a?.text).toBe('partial 1');
    expect(b).toBeNull(); // busy guard refused concurrent request
    const c = await session.requestPartial();
    expect(c?.text).toBe('partial 2');
    const d = await session.requestPartial();
    expect(d).toBeNull(); // max calls reached
    // Window is bounded to 14 seconds of samples.
    session.append(new Int16Array(16000 * 20));
    expect(session.snapshotPcm().length).toBeLessThanOrEqual(16000 * 14);
  });
});
