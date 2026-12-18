import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { VerbDatabase } from '@verb/database';
import type {
  VoiceModelDownloadState,
  VoiceModelManifestEntry,
} from '@verb/shared-types';
import {
  VoiceModelManager,
  type VoiceModelFetch,
  type VoiceModelManagerOptions,
} from './voice-model-manager';

const tempDirs: string[] = [];
const databases: VerbDatabase[] = [];

function tempDir(prefix = 'verb-voice-models-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeDb(): VerbDatabase {
  const db = new VerbDatabase(':memory:');
  db.init();
  databases.push(db);
  return db;
}

function makeProfile(db: VerbDatabase, name: string): string {
  return db.createProfile({ name, color: '#A3E635', icon: 'user' }).id;
}

function sha256(data: Uint8Array): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function manifestFor(
  data: Uint8Array,
  overrides: Partial<VoiceModelManifestEntry> = {}
): VoiceModelManifestEntry {
  return {
    id: 'test-tiny-q5_1',
    name: 'Verb Test Tiny',
    fileName: 'ggml-verb-test-tiny-q5_1.bin',
    url: 'https://huggingface.co/example/verb-test/resolve/main/ggml-verb-test-tiny-q5_1.bin',
    sizeBytes: data.byteLength,
    sha256: sha256(data),
    languages: ['en'],
    description: 'Synthetic unit-test model bytes.',
    license: 'MIT',
    licenseUrl: 'https://huggingface.co/example/verb-test',
    runtime: 'whisper.cpp',
    quantization: 'q5_1',
    recommendedRamMb: 128,
    speedClass: 'fastest',
    qualityClass: 'basic',
    sourceAttribution: 'Synthetic test manifest',
    ...overrides,
  };
}

function makeManager(
  db: VerbDatabase,
  catalog: VoiceModelManifestEntry[],
  opts: Partial<VoiceModelManagerOptions> = {}
): { manager: VoiceModelManager; modelsRoot: string } {
  const modelsRoot = opts.modelsRoot ?? tempDir();
  const manager = new VoiceModelManager({
    modelsRoot,
    db,
    catalog,
    env: { VERB_VOICE_DISABLE_LOCAL_CACHE: '1' },
    ...opts,
  });
  return { manager, modelsRoot };
}

async function waitFor(cond: () => boolean, label: string, timeoutMs = 4000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (cond()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function listFilesRecursive(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFilesRecursive(full));
    else out.push(full);
  }
  return out;
}

afterEach(() => {
  for (const db of databases.splice(0)) {
    try {
      db.close();
    } catch {
      // Ignore cleanup errors in tests.
    }
  }
  for (const dir of tempDirs.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors in tests.
    }
  }
});

describe('VoiceModelManager', () => {
  it('downloads only allowlisted catalog models, verifies size + SHA-256, stores 0600 files and deletes them', async () => {
    const db = makeDb();
    const profileId = makeProfile(db, 'Downloader');
    const data = crypto.randomBytes(8192);
    const manifest = manifestFor(data);
    const events: VoiceModelDownloadState[] = [];
    const fetchCalls: string[] = [];
    const fetchImpl: VoiceModelFetch = async (url) => {
      fetchCalls.push(url);
      return {
        ok: true,
        status: 200,
        body: (async function* () {
          yield data.subarray(0, 2000);
          yield data.subarray(2000, 7000);
          yield data.subarray(7000);
        })(),
      };
    };
    const { manager, modelsRoot } = makeManager(db, [manifest], {
      fetchImpl,
      onProgress: (_profileId, state) => events.push(state),
      now: () => 1_800_000_000_000,
    });

    const initial = manager.startDownload(profileId, manifest.id);
    expect(initial.status).toBe('queued');
    expect(initial.totalBytes).toBe(data.byteLength);

    await waitFor(
      () => manager.getDownloadState(profileId, manifest.id)?.status === 'installed',
      'model install'
    );
    expect(fetchCalls).toEqual([manifest.url]);
    expect(events.some((e) => e.status === 'downloading' && e.bytesDownloaded > 0)).toBe(true);
    expect(events.at(-1)?.status).toBe('installed');
    expect(events.at(-1)?.bytesDownloaded).toBe(data.byteLength);

    const installed = db.listInstalledVoiceModels(profileId);
    expect(installed).toHaveLength(1);
    expect(installed[0]).toMatchObject({
      id: `${profileId}:${manifest.id}`,
      profileId,
      modelId: manifest.id,
      sizeBytes: data.byteLength,
      sha256: manifest.sha256,
    });
    const expectedPath = path.join(modelsRoot, profileId, manifest.fileName);
    expect(installed[0]!.filePath).toBe(expectedPath);
    expect(fs.readFileSync(expectedPath).equals(data)).toBe(true);
    expect(fs.statSync(expectedPath).mode & 0o777).toBe(0o600);
    expect(fs.statSync(path.dirname(expectedPath)).mode & 0o777).toBe(0o700);
    expect(listFilesRecursive(path.join(modelsRoot, profileId))).toEqual([expectedPath]);
    expect(manager.getDownloadStates(profileId).some((s) => s.status === 'installed')).toBe(true);
    expect(manager.getDownloadState('prof-other', manifest.id)).toBeNull();

    expect(await manager.resolveModelPath(profileId, manifest.id)).toBe(expectedPath);

    expect(await manager.deleteModel(profileId, manifest.id)).toBe(true);
    expect(fs.existsSync(expectedPath)).toBe(false);
    expect(db.listInstalledVoiceModels(profileId)).toEqual([]);
    expect(await manager.resolveModelPath(profileId, manifest.id)).toBeNull();
    expect(await manager.deleteModel(profileId, manifest.id)).toBe(false);
  });

  it('discards bad digests, oversized or malformed downloads and validates catalog/profile boundaries', async () => {
    const db = makeDb();
    const profileId = makeProfile(db, 'Bad digest');
    const data = crypto.randomBytes(4096);
    const manifest = manifestFor(data);
    const badData = Buffer.from(data);
    badData.writeUInt8((badData[100] ?? 0) ^ 0xff, 100);
    const events: VoiceModelDownloadState[] = [];
    const { manager, modelsRoot } = makeManager(db, [manifest], {
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        body: (async function* () {
          yield badData.subarray(0, 1000);
          yield badData.subarray(1000);
        })(),
      }),
      onProgress: (_profileId, state) => events.push(state),
    });

    manager.startDownload(profileId, manifest.id);
    await waitFor(
      () => manager.getDownloadState(profileId, manifest.id)?.status === 'error',
      'bad hash rejection'
    );
    expect(manager.getDownloadState(profileId, manifest.id)?.error).toMatch(/SHA-256/i);
    expect(events.at(-1)?.status).toBe('error');
    expect(db.listInstalledVoiceModels(profileId)).toEqual([]);
    expect(listFilesRecursive(path.join(modelsRoot, profileId))).toEqual([]);

    expect(() => manager.startDownload(profileId, 'unknown-model')).toThrow(/Unknown voice model/);
    expect(() => manager.startDownload('../escape', manifest.id)).toThrow(/Invalid profile/);
    expect(await manager.resolveModelPath('../escape', manifest.id)).toBeNull();
    expect(await manager.resolveModelPath(profileId, 'unknown-model')).toBeNull();

    const wrongHost = manifestFor(data, {
      id: 'wrong-host',
      url: 'https://example.com/model.bin',
    });
    const insecure = manifestFor(data, {
      id: 'insecure-url',
      url: 'http://huggingface.co/example/verb-test/resolve/main/model.bin',
    });
    const traversal = manifestFor(data, {
      id: 'bad-file',
      fileName: '../escape.bin',
    });
    const invalid = makeManager(db, [wrongHost, insecure, traversal], {
      modelsRoot: tempDir(),
    }).manager;
    expect(() => invalid.startDownload('prof-x', 'wrong-host')).toThrow(/allowlisted HTTPS/);
    expect(() => invalid.startDownload('prof-x', 'insecure-url')).toThrow(/allowlisted HTTPS/);
    expect(() => invalid.startDownload('prof-x', 'bad-file')).toThrow(/not allowlisted/);
    expect(fs.existsSync(path.join(path.dirname(modelsRoot), 'escape.bin'))).toBe(false);
  });

  it('cancels an in-flight download, removes the private .part file and never installs it', async () => {
    const db = makeDb();
    const profileId = makeProfile(db, 'Cancel');
    const data = crypto.randomBytes(4096);
    const manifest = manifestFor(data);
    let firstBytesSeen: (() => void) | null = null;
    const firstChunk = new Promise<void>((resolve) => {
      firstBytesSeen = resolve;
    });
    const fetchImpl: VoiceModelFetch = async (_url, init) => ({
      ok: true,
      status: 200,
      body: (async function* () {
        yield data.subarray(0, 512);
        await new Promise<void>((_resolve, reject) => {
          const signal = init?.signal;
          if (signal?.aborted) {
            reject(new Error('aborted'));
            return;
          }
          signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        });
        yield data.subarray(512);
      })(),
    });
    const { manager, modelsRoot } = makeManager(db, [manifest], {
      fetchImpl,
      onProgress: (_profileId, state) => {
        if (state.status === 'downloading' && state.bytesDownloaded > 0) firstBytesSeen?.();
      },
    });

    manager.startDownload(profileId, manifest.id);
    await firstChunk;
    const cancelling = manager.cancelDownload(profileId, manifest.id);
    expect(cancelling.status).toBe('cancelling');
    await waitFor(
      () => manager.getDownloadState(profileId, manifest.id)?.status === 'cancelled',
      'cancelled download'
    );
    expect(manager.getDownloadState(profileId, manifest.id)?.error).toBeNull();
    expect(db.listInstalledVoiceModels(profileId)).toEqual([]);
    expect(listFilesRecursive(path.join(modelsRoot, profileId))).toEqual([]);
    expect(
      listFilesRecursive(modelsRoot).some((file) => file.includes('.part-'))
    ).toBe(false);
  });

  it('adopts a verified local cache offline and rejects symlinked cache/profile/final paths', async () => {
    const db = makeDb();
    const cacheProfileId = makeProfile(db, 'Cache adopter');
    const optOutProfileId = makeProfile(db, 'Cache opt out');
    const linkCacheProfileId = makeProfile(db, 'Link cache');
    const linkFinalProfileId = makeProfile(db, 'Link final');
    const linkDirProfileId = makeProfile(db, 'Link dir');
    const data = crypto.randomBytes(2048);
    const manifest = manifestFor(data);
    const cacheDir = tempDir('verb-voice-cache-');
    fs.writeFileSync(path.join(cacheDir, manifest.fileName), data, { mode: 0o600 });
    let fetchCalls = 0;
    const fetchImpl: VoiceModelFetch = async () => {
      fetchCalls += 1;
      throw new Error('Network should not be used when adopting a verified local cache.');
    };
    const { manager } = makeManager(db, [manifest], {
      fetchImpl,
      env: { VERB_VOICE_MODEL_CACHE_DIR: cacheDir },
    });

    const adoptedPath = await manager.resolveModelPath(cacheProfileId, manifest.id);
    expect(adoptedPath).toBeTruthy();
    expect(fetchCalls).toBe(0);
    expect(fs.readFileSync(adoptedPath!).equals(data)).toBe(true);
    expect(fs.statSync(adoptedPath!).mode & 0o777).toBe(0o600);
    expect(db.listInstalledVoiceModels(cacheProfileId).map((r) => r.id)).toEqual([
      `${cacheProfileId}:${manifest.id}`,
    ]);

    // Opt-out leaves a fresh profile uninstalled even with a valid cache present.
    const optOut = makeManager(db, [manifest], {
      fetchImpl,
      env: {
        VERB_VOICE_MODEL_CACHE_DIR: cacheDir,
        VERB_VOICE_DISABLE_LOCAL_CACHE: '1',
      },
    }).manager;
    expect(await optOut.resolveModelPath(optOutProfileId, manifest.id)).toBeNull();

    // Symlink in the cache is rejected without reading the target.
    const symlinkCache = tempDir('verb-voice-cache-link-');
    const decoy = path.join(tempDir('verb-decoy-'), 'decoy.bin');
    fs.writeFileSync(decoy, data);
    fs.symlinkSync(decoy, path.join(symlinkCache, manifest.fileName));
    const linkedCacheManager = makeManager(db, [manifest], {
      fetchImpl,
      env: { VERB_VOICE_MODEL_CACHE_DIR: symlinkCache },
    }).manager;
    expect(await linkedCacheManager.resolveModelPath(linkCacheProfileId, manifest.id)).toBeNull();
    expect(fs.existsSync(decoy)).toBe(true);

    // A symlink at the final profile model path is rejected and not followed or deleted.
    const symlinkModelsRoot = tempDir();
    const profileDir = path.join(symlinkModelsRoot, linkFinalProfileId);
    fs.mkdirSync(profileDir, { recursive: true, mode: 0o700 });
    const finalPath = path.join(profileDir, manifest.fileName);
    const finalDecoy = path.join(tempDir('verb-final-decoy-'), 'model.bin');
    fs.writeFileSync(finalDecoy, data);
    fs.symlinkSync(finalDecoy, finalPath);
    db.upsertInstalledVoiceModel({
      id: `${linkFinalProfileId}:${manifest.id}`,
      profileId: linkFinalProfileId,
      modelId: manifest.id,
      filePath: finalPath,
      sizeBytes: data.byteLength,
      sha256: manifest.sha256,
      installedAt: 1,
      verifiedAt: 1,
    });
    const linkFinal = makeManager(db, [manifest], { modelsRoot: symlinkModelsRoot }).manager;
    expect(await linkFinal.resolveModelPath(linkFinalProfileId, manifest.id)).toBeNull();
    expect(fs.lstatSync(finalPath).isSymbolicLink()).toBe(true);
    expect(fs.existsSync(finalDecoy)).toBe(true);
    expect(db.listInstalledVoiceModels(linkFinalProfileId)).toEqual([]);

    // A symlinked profile directory cannot be used for downloads.
    const escapeRoot = tempDir();
    const escapeTarget = tempDir();
    fs.symlinkSync(escapeTarget, path.join(escapeRoot, linkDirProfileId));
    const symlinkDownload = makeManager(db, [manifest], {
      modelsRoot: escapeRoot,
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        body: (async function* () {
          yield data;
        })(),
      }),
    }).manager;
    symlinkDownload.startDownload(linkDirProfileId, manifest.id);
    await waitFor(
      () => symlinkDownload.getDownloadState(linkDirProfileId, manifest.id)?.status === 'error',
      'symlinked profile directory rejection'
    );
    expect(
      listFilesRecursive(escapeTarget).filter((file) => !file.includes('decoy'))
    ).toEqual([]);
  });
});
