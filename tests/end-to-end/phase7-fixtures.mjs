/**
 * Phase 7 local voice E2E fixture generator.
 *
 * Synthesizes short spoken WAV fixtures at test time with the OS-provided
 * macOS `say` voice, normalizes them with `sox` to 16 kHz mono signed 16-bit
 * PCM, and returns the raw samples for deterministic injection into Verb's
 * voice IPC boundary. No generated audio, OS voice, or model is committed.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const PHASE7_FIXTURE_SPECS = [
  {
    id: 'en-open-bookmarks',
    voice: 'Samantha',
    language: 'en',
    text: 'Open bookmarks',
  },
  {
    id: 'en-show-history',
    voice: 'Samantha',
    language: 'en',
    text: 'Show history',
  },
  {
    id: 'en-approve',
    voice: 'Samantha',
    language: 'en',
    text: 'Approve it',
  },
  {
    id: 'hi-safe-question',
    voice: 'Lekha',
    language: 'hi',
    text: 'क्या यह पेज सुरक्षित है',
  },
];

function requireExecutable(bin, label) {
  if (!fs.existsSync(bin)) {
    throw new Error(
      `Phase 7 voice fixture generation needs ${label} at ${bin}; none was found on this host.`
    );
  }
}

export function decodeWavPcm16(wavBuffer) {
  if (
    wavBuffer.length < 44 ||
    wavBuffer.toString('ascii', 0, 4) !== 'RIFF' ||
    wavBuffer.toString('ascii', 8, 12) !== 'WAVE'
  ) {
    throw new Error('Fixture is not a RIFF/WAVE file.');
  }
  let offset = 12;
  let fmt = null;
  let data = null;
  while (offset + 8 <= wavBuffer.length) {
    const id = wavBuffer.toString('ascii', offset, offset + 4);
    const size = wavBuffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = Math.min(start + size, wavBuffer.length);
    if (id === 'fmt ') {
      fmt = {
        audioFormat: wavBuffer.readUInt16LE(start),
        channels: wavBuffer.readUInt16LE(start + 2),
        sampleRate: wavBuffer.readUInt32LE(start + 4),
        byteRate: wavBuffer.readUInt32LE(start + 8),
        blockAlign: wavBuffer.readUInt16LE(start + 12),
        bitsPerSample: wavBuffer.readUInt16LE(start + 14),
      };
    } else if (id === 'data') {
      data = wavBuffer.subarray(start, end);
    }
    offset = start + size + (size % 2);
  }
  if (!fmt || !data) throw new Error('WAV fixture is missing fmt/data chunks.');
  if (
    fmt.audioFormat !== 1 ||
    fmt.channels !== 1 ||
    fmt.sampleRate !== 16000 ||
    fmt.bitsPerSample !== 16
  ) {
    throw new Error(
      `Expected 16 kHz mono PCM16 WAV, got ${JSON.stringify({ ...fmt, byteRate: undefined })}`
    );
  }
  return { pcm: Buffer.from(data), fmt };
}

export function generateVoiceFixtures(outDir) {
  requireExecutable('/usr/bin/say', 'macOS say');
  requireExecutable('/usr/local/bin/sox', 'sox');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });

  const fixtures = {};
  for (const spec of PHASE7_FIXTURE_SPECS) {
    const aiffPath = path.join(outDir, `${spec.id}.aiff`);
    const wavPath = path.join(outDir, `${spec.id}.wav`);
    execFileSync('/usr/bin/say', ['-v', spec.voice, '-o', aiffPath, spec.text], {
      stdio: 'pipe',
      timeout: 20_000,
    });
    execFileSync(
      '/usr/local/bin/sox',
      [aiffPath, '-r', '16000', '-c', '1', '-b', '16', wavPath, 'gain', '-n', '-1'],
      { stdio: 'pipe', timeout: 20_000 }
    );
    fs.rmSync(aiffPath, { force: true });
    const wav = fs.readFileSync(wavPath);
    const { pcm, fmt } = decodeWavPcm16(wav);
    let sumSquares = 0;
    for (let i = 0; i + 1 < pcm.length; i += 2) {
      const sample = pcm.readInt16LE(i) / 32768;
      sumSquares += sample * sample;
    }
    const rms = Math.sqrt(sumSquares / Math.max(1, pcm.length / 2));
    fixtures[spec.id] = {
      ...spec,
      wavPath,
      wavBytes: wav.length,
      pcm,
      sampleRate: fmt.sampleRate,
      channels: fmt.channels,
      bitsPerSample: fmt.bitsPerSample,
      durationMs: Math.round(((pcm.length / 2) / fmt.sampleRate) * 1000),
      rms,
    };
  }
  return fixtures;
}

/**
 * Build 100 ms PCM16 chunks with configurable leading/trailing zero silence
 * so the app's real adaptive-energy VAD sees an endpoint.
 */
export function buildChunkPayloads(
  pcm,
  { samplesPerChunk = 1600, preSilenceChunks = 4, postSilenceChunks = 20 } = {}
) {
  if (samplesPerChunk % 2 !== 0) throw new Error('samplesPerChunk must be even');
  const silence = Buffer.alloc(samplesPerChunk * 2);
  const chunks = [];
  for (let i = 0; i < preSilenceChunks; i += 1) {
    chunks.push(silence.toString('base64'));
  }
  for (let offset = 0; offset < pcm.length; offset += samplesPerChunk * 2) {
    const slice = Buffer.alloc(samplesPerChunk * 2);
    pcm.copy(slice, 0, offset, Math.min(offset + samplesPerChunk * 2, pcm.length));
    chunks.push(slice.toString('base64'));
  }
  for (let i = 0; i < postSilenceChunks; i += 1) {
    chunks.push(silence.toString('base64'));
  }
  return chunks;
}
