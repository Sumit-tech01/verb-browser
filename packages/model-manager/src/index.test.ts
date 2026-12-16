import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  CURATED_MODEL_REGISTRY,
  ModelDownloadManager,
  detectVerbPulseHardware,
  getCuratedRegistry,
  isApprovedModelDownloadUrl,
  recommendModelForHardware,
  validateRegistryManifest,
  verifyModelFileIntegrity,
} from './index.js';

describe('@verb/model-manager', () => {
  it('validates every curated Apache-2.0 registry manifest and blocks unsafe sources/filenames', () => {
    const validEntries = getCuratedRegistry();
    expect(validEntries.length).toBe(CURATED_MODEL_REGISTRY.length);
    for (const entry of validEntries) {
      expect(entry.license).toBe('Apache-2.0');
      expect(validateRegistryManifest(entry).ok).toBe(true);
    }

    const base = validEntries[0]!;
    expect(validateRegistryManifest({ ...base, filename: '../evil.gguf' }).ok).toBe(false);
    expect(
      validateRegistryManifest({ ...base, sourceUrl: 'http://evil.example/model.gguf' }).ok
    ).toBe(false);
    expect(
      validateRegistryManifest({ ...base, sourceUrl: 'https://untrusted.example/model.gguf' }).ok
    ).toBe(false);
    expect(validateRegistryManifest({ ...base, sha256: 'not-a-sha' }).ok).toBe(false);

    expect(isApprovedModelDownloadUrl('https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf', false)).toBe(true);
    expect(isApprovedModelDownloadUrl('https://cas-bridge.xethub.hf.co/blob/123', false)).toBe(false);
    expect(isApprovedModelDownloadUrl('https://cas-bridge.xethub.hf.co/blob/123', true)).toBe(true);
    expect(isApprovedModelDownloadUrl('https://evil.attacker.example/model.gguf', true)).toBe(false);
  });

  it('detects hardware honestly without assuming GPU offloading from RAM or display hardware alone', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'verb-hw-test-'));
    try {
      const report = await detectVerbPulseHardware({
        modelsDir: tmpDir,
        extraGpus: [{ name: 'AMD Radeon Pro 5300M', vendor: 'AMD', vramMB: 4096, metalSupported: true }],
        probeEmbeddedBackend: async () => ({
          available: true,
          runtime: 'node-llama-cpp',
          gpuBackend: false,
          supportsGpuOffloading: false,
          vramTotalBytes: 0,
          vramFreeBytes: 0,
          accelerationSummary: 'CPU only (AVX2)',
          blockerReason: null,
        }),
        probeOllamaBackend: async () => ({
          available: false,
          endpoint: 'http://127.0.0.1:11434',
          models: [],
          error: 'Connection refused',
        }),
      });

      expect(report.gpus[0]?.name).toContain('Radeon Pro 5300M');
      expect(report.embeddedBackend.supportsGpuOffloading).toBe(false);
      expect(report.recommendedModelId).toBe('qwen2.5-0.5b-instruct-q4_k_m');

      const lowRamReport = {
        ...report,
        totalMemoryBytes: 4 * 1024 ** 3,
      };
      const lowRec = recommendModelForHardware(lowRamReport);
      expect(lowRec.compatibleIds).not.toContain('qwen3-4b-q4_k_m');
      expect(lowRec.compatibleIds).toContain('qwen2.5-0.5b-instruct-q4_k_m');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('verifies GGUF magic bytes + exact SHA-256 and rejects corrupt files, executables, and symlinks', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'verb-verify-'));
    try {
      const goodFile = path.join(tmpDir, 'good.gguf');
      const goodBuf = Buffer.concat([Buffer.from('GGUF', 'ascii'), Buffer.from('test-weights-v1')]);
      fs.writeFileSync(goodFile, goodBuf);
      const goodSha = crypto.createHash('sha256').update(goodBuf).digest('hex');

      const okRes = await verifyModelFileIntegrity(goodFile, goodBuf.length, goodSha);
      expect(okRes.ok).toBe(true);

      const badShaRes = await verifyModelFileIntegrity(goodFile, goodBuf.length, '0'.repeat(64));
      expect(badShaRes.ok).toBe(false);
      expect(badShaRes.reason).toContain('SHA-256 mismatch');

      const fakeExeFile = path.join(tmpDir, 'fake.gguf');
      const fakeBuf = Buffer.from('#!/bin/sh\necho pwned\n', 'utf8');
      fs.writeFileSync(fakeExeFile, fakeBuf);
      const fakeSha = crypto.createHash('sha256').update(fakeBuf).digest('hex');
      const fakeRes = await verifyModelFileIntegrity(fakeExeFile, fakeBuf.length, fakeSha);
      expect(fakeRes.ok).toBe(false);
      expect(fakeRes.reason).toContain('GGUF');

      const linkPath = path.join(tmpDir, 'symlink.gguf');
      fs.symlinkSync(goodFile, linkPath);
      await expect(verifyModelFileIntegrity(linkPath, goodBuf.length, goodSha)).rejects.toThrow(
        'symbolic link'
      );

      const mgr = new ModelDownloadManager(path.join(tmpDir, 'models'), {
        onProgress: () => {},
        onInstalled: () => {},
      });
      expect(() => mgr.deleteModelFile('/etc/passwd')).toThrow('outside models directory');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
