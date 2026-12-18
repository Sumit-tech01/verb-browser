import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { VerbDatabase } from '@verb/database';
import {
  VOICE_MODEL_MANIFEST,
  verifyModelFile,
} from '@verb/speech-recognition';
import type {
  InstalledVoiceModelRecord,
  VoiceModelDownloadState,
  VoiceModelManifestEntry,
} from '@verb/shared-types';

export interface VoiceModelFetchResponse {
  ok: boolean;
  status: number;
  body: AsyncIterable<Uint8Array> | null;
}

export type VoiceModelFetch = (
  url: string,
  init?: { signal?: AbortSignal; redirect?: 'follow' }
) => Promise<VoiceModelFetchResponse>;

export interface VoiceModelManagerOptions {
  modelsRoot: string;
  db: VerbDatabase;
  catalog?: VoiceModelManifestEntry[];
  fetchImpl?: VoiceModelFetch;
  env?: NodeJS.ProcessEnv;
  now?: () => number;
  onProgress?: (profileId: string, state: VoiceModelDownloadState) => void;
}

interface ActiveDownload {
  controller: AbortController;
  partPath: string | null;
  promise: Promise<void>;
}

const SAFE_PROFILE_RE = /^[A-Za-z0-9._-]{1,128}$/;
const SAFE_FILE_RE = /^[A-Za-z0-9._-]{1,160}$/;
const MAX_MODEL_BYTES = 512 * 1024 * 1024;

function defaultFetch(): VoiceModelFetch {
  return (url, init) =>
    globalThis.fetch(url, init) as unknown as Promise<VoiceModelFetchResponse>;
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message.slice(0, 400);
  return String(err).slice(0, 400);
}

function isMissing(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'ENOENT');
}

/**
 * Profile-scoped local voice model manager. Downloads are allowlisted to the
 * verified manifest catalog, streamed to a private temp file, checked against
 * the catalog size and SHA-256 before installation, and cancellable at any
 * point. A verified model already present in the user's local whisper cache
 * can be adopted offline (copied after verification) so zero paid services are
 * required.
 */
export class VoiceModelManager {
  private readonly modelsRoot: string;
  private readonly catalog: VoiceModelManifestEntry[];
  private readonly fetchImpl: VoiceModelFetch;
  private readonly env: NodeJS.ProcessEnv;
  private readonly now: () => number;
  private readonly downloads = new Map<string, VoiceModelDownloadState>();
  private readonly active = new Map<string, ActiveDownload>();
  private readonly verifiedFiles = new Map<string, { size: number; mtimeMs: number; modelId: string }>();
  private readonly verifiedSources = new Map<string, { size: number; mtimeMs: number; path: string }>();

  constructor(private readonly opts: VoiceModelManagerOptions) {
    if (!opts.modelsRoot || !path.isAbsolute(opts.modelsRoot)) {
      throw new Error('Voice models root must be an absolute path.');
    }
    this.modelsRoot = path.resolve(opts.modelsRoot);
    this.catalog = (opts.catalog ?? VOICE_MODEL_MANIFEST).map((entry) => ({ ...entry }));
    this.fetchImpl = opts.fetchImpl ?? defaultFetch();
    this.env = opts.env ?? process.env;
    this.now = opts.now ?? (() => Date.now());
  }

  getCatalog(): VoiceModelManifestEntry[] {
    return this.catalog.map((entry) => ({ ...entry }));
  }

  getManifest(modelId: string): VoiceModelManifestEntry | null {
    const found = this.catalog.find((entry) => entry.id === modelId);
    return found ? { ...found } : null;
  }

  private key(profileId: string, modelId: string): string {
    return `${this.normalizeProfileId(profileId)}:${modelId}`;
  }

  private normalizeProfileId(profileId: string): string {
    if (!SAFE_PROFILE_RE.test(profileId)) throw new Error('Invalid profile identifier for voice models.');
    return profileId;
  }

  private validateManifest(modelId: string): VoiceModelManifestEntry {
    const manifest = this.catalog.find((entry) => entry.id === modelId);
    if (!manifest) throw new Error(`Unknown voice model "${modelId}".`);
    if (!SAFE_FILE_RE.test(manifest.fileName)) throw new Error('Model file name is not allowlisted.');
    if (!/^[a-f0-9]{64}$/i.test(manifest.sha256)) throw new Error('Model manifest digest is invalid.');
    if (manifest.sizeBytes <= 0 || manifest.sizeBytes > MAX_MODEL_BYTES) {
      throw new Error('Model manifest size is outside allowed limits.');
    }
    let url: URL;
    try {
      url = new URL(manifest.url);
    } catch {
      throw new Error('Model download URL is invalid.');
    }
    if (url.protocol !== 'https:' || url.hostname !== 'huggingface.co') {
      throw new Error('Model download URL is not in the allowlisted HTTPS source.');
    }
    return manifest;
  }

  private profileDir(profileId: string): string {
    return path.join(this.modelsRoot, this.normalizeProfileId(profileId));
  }

  private finalPath(profileId: string, manifest: VoiceModelManifestEntry): string {
    const dir = this.profileDir(profileId);
    const resolved = path.resolve(dir, manifest.fileName);
    if (!resolved.startsWith(`${dir}${path.sep}`)) throw new Error('Resolved model path escapes profile directory.');
    return resolved;
  }

  private isInsideProfileDir(profileId: string, filePath: string): boolean {
    const dir = path.resolve(this.profileDir(profileId));
    const resolved = path.resolve(filePath);
    return resolved === dir || resolved.startsWith(`${dir}${path.sep}`);
  }

  private updateState(
    profileId: string,
    modelId: string,
    patch: Partial<Omit<VoiceModelDownloadState, 'modelId' | 'updatedAt'>>,
    emit = true
  ): VoiceModelDownloadState {
    const k = this.key(profileId, modelId);
    const prev = this.downloads.get(k);
    const next: VoiceModelDownloadState = {
      modelId,
      status: patch.status ?? prev?.status ?? 'idle',
      bytesDownloaded: patch.bytesDownloaded ?? prev?.bytesDownloaded ?? 0,
      totalBytes: patch.totalBytes ?? prev?.totalBytes ?? 0,
      speedBps: patch.speedBps ?? prev?.speedBps ?? 0,
      etaSeconds: patch.etaSeconds !== undefined ? patch.etaSeconds : prev?.etaSeconds ?? null,
      error: patch.error !== undefined ? patch.error : prev?.error ?? null,
      updatedAt: this.now(),
    };
    this.downloads.set(k, next);
    if (emit) {
      try {
        this.opts.onProgress?.(profileId, { ...next });
      } catch {
        // Progress reporting must never break an in-flight model transfer.
      }
    }
    return next;
  }

  getDownloadState(profileId: string, modelId: string): VoiceModelDownloadState | null {
    const state = this.downloads.get(this.key(profileId, modelId));
    return state ? { ...state } : null;
  }

  getDownloadStates(profileId: string): VoiceModelDownloadState[] {
    const installed = new Map(
      this.opts.db.listInstalledVoiceModels(profileId).map((record) => [record.modelId, record])
    );
    const out: VoiceModelDownloadState[] = [];
    for (const manifest of this.catalog) {
      const k = this.key(profileId, manifest.id);
      const state = this.downloads.get(k);
      if (state) {
        out.push({ ...state });
        continue;
      }
      const record = installed.get(manifest.id);
      if (record) {
        out.push({
          modelId: manifest.id,
          status: 'installed',
          bytesDownloaded: record.sizeBytes,
          totalBytes: manifest.sizeBytes,
          speedBps: 0,
          etaSeconds: 0,
          error: null,
          updatedAt: record.verifiedAt,
        });
      }
    }
    return out;
  }

  startDownload(profileId: string, modelId: string): VoiceModelDownloadState {
    const manifest = this.validateManifest(modelId);
    const normalizedProfile = this.normalizeProfileId(profileId);
    const k = this.key(normalizedProfile, modelId);
    const existingActive = this.active.get(k);
    if (existingActive) return this.getDownloadState(normalizedProfile, modelId)!;
    const existingState = this.downloads.get(k);
    if (existingState && ['queued', 'downloading', 'verifying'].includes(existingState.status)) {
      return { ...existingState };
    }
    if (existingState?.status === 'cancelling') {
      throw new Error('A previous model download is still cancelling. Try again in a moment.');
    }

    const controller = new AbortController();
    const entry: ActiveDownload = {
      controller,
      partPath: null,
      promise: Promise.resolve(),
    };
    this.active.set(k, entry);
    this.updateState(normalizedProfile, modelId, {
      status: 'queued',
      bytesDownloaded: 0,
      totalBytes: manifest.sizeBytes,
      speedBps: 0,
      etaSeconds: null,
      error: null,
    });
    entry.promise = this.runDownload(normalizedProfile, manifest, entry).finally(() => {
      const current = this.active.get(k);
      if (current === entry) this.active.delete(k);
    });
    return this.getDownloadState(normalizedProfile, modelId)!;
  }

  private async runDownload(
    profileId: string,
    manifest: VoiceModelManifestEntry,
    entry: ActiveDownload
  ): Promise<void> {
    const modelId = manifest.id;
    const dir = this.profileDir(profileId);
    const finalPath = this.finalPath(profileId, manifest);
    const partPath = path.join(
      dir,
      `.${manifest.fileName}.part-${crypto.randomBytes(6).toString('hex')}`
    );
    let handle: fsp.FileHandle | null = null;
    let renamed = false;
    try {
      await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
      const dirStat = await fsp.lstat(dir);
      if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
        throw new Error('Voice model directory is not a regular directory.');
      }
      if (entry.controller.signal.aborted) {
        this.updateState(profileId, modelId, { status: 'cancelled', error: null });
        return;
      }
      this.updateState(profileId, modelId, {
        status: 'downloading',
        bytesDownloaded: 0,
        totalBytes: manifest.sizeBytes,
        speedBps: 0,
        etaSeconds: null,
        error: null,
      });
      const startedAt = this.now();
      const response = await this.fetchImpl(manifest.url, {
        signal: entry.controller.signal,
        redirect: 'follow',
      });
      if (!response.ok) {
        throw new Error(`Model download failed with HTTP ${response.status}.`);
      }
      if (!response.body) throw new Error('Model download response had no body.');
      entry.partPath = partPath;
      handle = await fsp.open(partPath, 'wx', 0o600);
      const hash = crypto.createHash('sha256');
      let downloaded = 0;
      let lastEmit = 0;
      for await (const chunk of response.body) {
        if (entry.controller.signal.aborted) throw new Error('Voice model download cancelled.');
        if (!(chunk instanceof Uint8Array)) throw new Error('Model download produced a non-byte chunk.');
        downloaded += chunk.byteLength;
        if (downloaded > manifest.sizeBytes) {
          throw new Error('Model download exceeded the manifest size limit.');
        }
        hash.update(chunk);
        await handle.write(chunk);
        const now = this.now();
        if (now - lastEmit >= 150 || downloaded === manifest.sizeBytes) {
          lastEmit = now;
          const elapsedSec = Math.max(0.001, (now - startedAt) / 1000);
          const speedBps = Math.round(downloaded / elapsedSec);
          const remaining = Math.max(0, manifest.sizeBytes - downloaded);
          this.updateState(profileId, modelId, {
            status: 'downloading',
            bytesDownloaded: downloaded,
            totalBytes: manifest.sizeBytes,
            speedBps,
            etaSeconds: speedBps > 0 ? Math.ceil(remaining / speedBps) : null,
          });
        }
      }
      await handle.close();
      handle = null;
      if (entry.controller.signal.aborted) throw new Error('Voice model download cancelled.');
      const streamedSha = hash.digest('hex');
      if (downloaded !== manifest.sizeBytes) {
        throw new Error(
          `Model download incomplete: expected ${manifest.sizeBytes} bytes, received ${downloaded}.`
        );
      }
      if (streamedSha !== manifest.sha256) {
        throw new Error('Model SHA-256 verification failed; the downloaded file was discarded.');
      }
      this.updateState(profileId, modelId, {
        status: 'verifying',
        bytesDownloaded: downloaded,
        totalBytes: manifest.sizeBytes,
        speedBps: 0,
        etaSeconds: 0,
      });
      const verification = await verifyModelFile(partPath, manifest);
      if (!verification.ok) {
        throw new Error(verification.reason ?? 'Downloaded voice model failed integrity verification.');
      }
      try {
        const existingFinal = await fsp.lstat(finalPath);
        if (existingFinal.isSymbolicLink() || !existingFinal.isFile()) {
          throw new Error('Refusing to overwrite a non-regular file at the model path.');
        }
        await fsp.unlink(finalPath);
      } catch (err) {
        if (!isMissing(err)) throw err;
      }
      await fsp.rename(partPath, finalPath);
      renamed = true;
      entry.partPath = null;
      const now = this.now();
      const previousRecord = this.opts.db
        .listInstalledVoiceModels(profileId)
        .find((record) => record.modelId === modelId);
      const stat = await fsp.lstat(finalPath);
      const record: InstalledVoiceModelRecord = {
        id: `${profileId}:${modelId}`,
        profileId,
        modelId,
        filePath: finalPath,
        sizeBytes: stat.size,
        sha256: manifest.sha256,
        installedAt: previousRecord?.installedAt ?? now,
        verifiedAt: now,
      };
      this.opts.db.upsertInstalledVoiceModel(record);
      this.verifiedFiles.set(finalPath, { size: stat.size, mtimeMs: stat.mtimeMs, modelId });
      this.updateState(profileId, modelId, {
        status: 'installed',
        bytesDownloaded: stat.size,
        totalBytes: manifest.sizeBytes,
        speedBps: 0,
        etaSeconds: 0,
        error: null,
      });
    } catch (err) {
      if (handle) await handle.close().catch(() => {});
      if (renamed) return;
      const cancelled =
        entry.controller.signal.aborted ||
        this.downloads.get(this.key(profileId, modelId))?.status === 'cancelling';
      this.updateState(profileId, modelId, {
        status: cancelled ? 'cancelled' : 'error',
        speedBps: 0,
        etaSeconds: null,
        error: cancelled ? null : errorMessage(err),
      });
    } finally {
      if (handle) await handle.close().catch(() => {});
      const toRemove = entry.partPath;
      if (toRemove) {
        await fsp.unlink(toRemove).catch(() => {});
      }
    }
  }

  cancelDownload(profileId: string, modelId: string): VoiceModelDownloadState {
    this.validateManifest(modelId);
    const normalized = this.normalizeProfileId(profileId);
    const k = this.key(normalized, modelId);
    const active = this.active.get(k);
    const state = this.downloads.get(k);
    if (!active && !state) {
      return this.updateState(normalized, modelId, {
        status: 'idle',
        bytesDownloaded: 0,
        totalBytes: this.getManifest(modelId)?.sizeBytes ?? 0,
        speedBps: 0,
        etaSeconds: null,
        error: null,
      });
    }
    if (state && ['installed', 'cancelled', 'error', 'idle'].includes(state.status) && !active) {
      return { ...state };
    }
    this.updateState(normalized, modelId, {
      status: 'cancelling',
      speedBps: 0,
      etaSeconds: null,
      error: null,
    });
    active?.controller.abort();
    return this.getDownloadState(normalized, modelId)!;
  }

  async deleteModel(profileId: string, modelId: string): Promise<boolean> {
    const manifest = this.getManifest(modelId);
    if (!manifest) throw new Error(`Unknown voice model "${modelId}".`);
    this.validateManifest(modelId);
    const normalized = this.normalizeProfileId(profileId);
    const k = this.key(normalized, modelId);
    const active = this.active.get(k);
    if (active) {
      active.controller.abort();
      await active.promise.catch(() => {});
    }
    const dbDeleted = this.opts.db.deleteInstalledVoiceModel(normalized, modelId);
    const expectedPath = this.finalPath(normalized, manifest);
    let fileDeleted = false;
    try {
      const records = this.opts.db.listInstalledVoiceModels(normalized);
      const stray = records.find((r) => r.modelId === modelId);
      if (stray && this.isInsideProfileDir(normalized, stray.filePath)) {
        await fsp.unlink(stray.filePath).catch(() => {});
      }
    } catch {
      // Record was already removed; the deterministic expected path is handled below.
    }
    try {
      const stat = await fsp.lstat(expectedPath);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        // Never follow or delete an unexpected symlink/non-regular file.
      } else {
        await fsp.unlink(expectedPath);
        fileDeleted = true;
      }
    } catch (err) {
      if (!isMissing(err)) throw err;
    }
    this.verifiedFiles.delete(expectedPath);
    this.downloads.delete(k);
    return dbDeleted || fileDeleted;
  }

  private localCacheDirs(): string[] {
    const dirs: string[] = [];
    const envDir = this.env.VERB_VOICE_MODEL_CACHE_DIR;
    if (envDir && path.isAbsolute(envDir)) dirs.push(envDir);
    const home = os.homedir();
    dirs.push(
      path.join(home, '.cache', 'whisper-cpp'),
      path.join(home, '.cache', 'whisper.cpp'),
      path.join(home, 'Library', 'Caches', 'whisper.cpp'),
      path.join(home, 'Library', 'Caches', 'whisper-cpp')
    );
    const unique: string[] = [];
    for (const dir of dirs) {
      const resolved = path.resolve(dir);
      if (!unique.includes(resolved)) unique.push(resolved);
    }
    return unique;
  }

  private async verifyRegularFile(
    filePath: string,
    manifest: VoiceModelManifestEntry
  ): Promise<boolean> {
    let stat: fs.Stats;
    try {
      stat = await fsp.lstat(filePath);
    } catch {
      return false;
    }
    if (stat.isSymbolicLink() || !stat.isFile()) return false;
    const cached = this.verifiedFiles.get(filePath);
    if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs && cached.modelId === manifest.id) {
      return true;
    }
    const result = await verifyModelFile(filePath, manifest);
    if (!result.ok) return false;
    this.verifiedFiles.set(filePath, { size: stat.size, mtimeMs: stat.mtimeMs, modelId: manifest.id });
    return true;
  }

  private async findVerifiedCacheFile(
    manifest: VoiceModelManifestEntry
  ): Promise<string | null> {
    for (const dir of this.localCacheDirs()) {
      const candidate = path.join(dir, manifest.fileName);
      let stat: fs.Stats;
      try {
        stat = await fsp.lstat(candidate);
      } catch {
        continue;
      }
      if (stat.isSymbolicLink() || !stat.isFile()) continue;
      if (stat.size !== manifest.sizeBytes) continue;
      const cached = this.verifiedSources.get(candidate);
      if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) {
        return candidate;
      }
      const verification = await verifyModelFile(candidate, manifest);
      if (!verification.ok) continue;
      this.verifiedSources.set(candidate, { size: stat.size, mtimeMs: stat.mtimeMs, path: candidate });
      return candidate;
    }
    return null;
  }

  private async adoptLocalCache(
    profileId: string,
    manifest: VoiceModelManifestEntry,
    finalPath: string
  ): Promise<boolean> {
    const source = await this.findVerifiedCacheFile(manifest);
    if (!source) return false;
    const dir = this.profileDir(profileId);
    await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
    const dirStat = await fsp.lstat(dir);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) return false;
    const tempPath = path.join(
      dir,
      `.${manifest.fileName}.adopt-${crypto.randomBytes(6).toString('hex')}`
    );
    let adopted = false;
    try {
      await fsp.copyFile(source, tempPath, fs.constants.COPYFILE_EXCL);
      await fsp.chmod(tempPath, 0o600);
      const verification = await verifyModelFile(tempPath, manifest);
      if (!verification.ok) return false;
      try {
        const existing = await fsp.lstat(finalPath);
        if (existing.isSymbolicLink() || !existing.isFile()) return false;
        await fsp.unlink(finalPath);
      } catch (err) {
        if (!isMissing(err)) return false;
      }
      await fsp.rename(tempPath, finalPath);
      adopted = true;
      const stat = await fsp.lstat(finalPath);
      const now = this.now();
      this.opts.db.upsertInstalledVoiceModel({
        id: `${profileId}:${manifest.id}`,
        profileId,
        modelId: manifest.id,
        filePath: finalPath,
        sizeBytes: stat.size,
        sha256: manifest.sha256,
        installedAt: now,
        verifiedAt: now,
      });
      this.verifiedFiles.set(finalPath, { size: stat.size, mtimeMs: stat.mtimeMs, modelId: manifest.id });
      this.updateState(profileId, manifest.id, {
        status: 'installed',
        bytesDownloaded: stat.size,
        totalBytes: manifest.sizeBytes,
        speedBps: 0,
        etaSeconds: 0,
        error: null,
      });
      return true;
    } catch {
      return false;
    } finally {
      if (!adopted) await fsp.unlink(tempPath).catch(() => {});
    }
  }

  /**
   * Resolve a verified per-profile model file. Never trusts a database path or
   * symlink; always verifies size + SHA-256 before use. When the user already
   * has a verified model in a local whisper cache, it is copied into the
   * profile directory after verification (opt-out via VERB_VOICE_DISABLE_LOCAL_CACHE=1).
   */
  async resolveModelPath(
    profileId: string,
    modelId: string,
    opts: { adoptLocalCache?: boolean } = {}
  ): Promise<string | null> {
    const manifest = this.getManifest(modelId);
    if (!manifest) return null;
    if (!SAFE_PROFILE_RE.test(profileId)) return null;
    const finalPath = this.finalPath(profileId, manifest);
    const records = this.opts.db.listInstalledVoiceModels(profileId);
    const record = records.find((r) => r.modelId === modelId);
    if (record) {
      if (record.sha256 !== manifest.sha256 || !this.isInsideProfileDir(profileId, record.filePath)) {
        this.opts.db.deleteInstalledVoiceModel(profileId, modelId);
      } else {
        const ok = await this.verifyRegularFile(finalPath, manifest);
        if (ok) return finalPath;
        // Corrupt/missing installed file: never use it; clean up the stale record.
        this.opts.db.deleteInstalledVoiceModel(profileId, modelId);
        this.verifiedFiles.delete(finalPath);
        try {
          const stat = await fsp.lstat(finalPath);
          if (!stat.isSymbolicLink() && stat.isFile()) await fsp.unlink(finalPath);
        } catch {
          // Ignore cleanup failures; verification already failed safely.
        }
      }
    }
    const adopt = opts.adoptLocalCache !== false && this.env.VERB_VOICE_DISABLE_LOCAL_CACHE !== '1';
    if (!adopt) return null;
    const adopted = await this.adoptLocalCache(profileId, manifest, finalPath);
    if (!adopted) return null;
    return finalPath;
  }

  async getSelectedModelStatus(
    profileId: string,
    modelId: string
  ): Promise<{ installed: boolean; verified: boolean; path: string | null }> {
    const manifest = this.getManifest(modelId);
    if (!manifest) return { installed: false, verified: false, path: null };
    const pathResolved = await this.resolveModelPath(profileId, modelId);
    if (!pathResolved) return { installed: false, verified: false, path: null };
    return { installed: true, verified: true, path: pathResolved };
  }

  dispose(): void {
    for (const entry of this.active.values()) {
      entry.controller.abort();
    }
    this.active.clear();
  }
}
