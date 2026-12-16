import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sanitizeUntrustedFilename } from '@verb/security';
import type { InstalledModelRecord, ModelDownloadState, ModelRegistryEntry } from '@verb/shared-types';
import { isApprovedModelDownloadUrl, validateRegistryManifest } from './registry.js';

const GGUF_MAGIC = Buffer.from('GGUF', 'ascii');
const DISK_HEADROOM_BYTES = 256 * 1024 * 1024; // 256 MB safety buffer

export interface ModelDownloadCallbacks {
  onProgress: (state: ModelDownloadState) => void;
  onInstalled: (model: InstalledModelRecord) => void;
}

interface ActiveDownloadJob {
  state: ModelDownloadState;
  entry: ModelRegistryEntry;
  partPath: string;
  controller: AbortController;
}

function assertNotSymlink(targetPath: string): void {
  if (!fs.existsSync(targetPath)) return;
  const st = fs.lstatSync(targetPath);
  if (st.isSymbolicLink()) {
    throw new Error(`Security error: symbolic link not permitted at ${targetPath}`);
  }
}

function resolveInsideModelsDir(modelsDir: string, filename: string): string {
  const safeName = sanitizeUntrustedFilename(filename);
  if (safeName !== filename || !safeName.endsWith('.gguf')) {
    throw new Error(`Unsafe model filename rejected: "${filename}"`);
  }
  const base = path.resolve(modelsDir);
  const full = path.resolve(base, safeName);
  if (!full.startsWith(base + path.sep)) {
    throw new Error(`Path traversal rejected for "${filename}"`);
  }
  return full;
}

export async function verifyModelFileIntegrity(
  filePath: string,
  expectedBytes: number,
  expectedSha256: string
): Promise<{ ok: boolean; actualBytes: number; actualSha256: string; reason?: string }> {
  assertNotSymlink(filePath);
  const stat = fs.statSync(filePath);
  if (stat.size !== expectedBytes) {
    return {
      ok: false,
      actualBytes: stat.size,
      actualSha256: '',
      reason: `Size mismatch: expected ${expectedBytes} bytes, got ${stat.size} bytes.`,
    };
  }

  // Verify GGUF 4-byte magic header before computing SHA-256 over full payload.
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(4);
    const bytesRead = fs.readSync(fd, header, 0, 4, 0);
    if (bytesRead < 4 || !header.equals(GGUF_MAGIC)) {
      return {
        ok: false,
        actualBytes: stat.size,
        actualSha256: '',
        reason: 'Invalid GGUF file header (expected GGUF magic bytes).',
      };
    }
  } finally {
    fs.closeSync(fd);
  }

  const actualSha256 = await new Promise<string>((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });

  if (actualSha256.toLowerCase() !== expectedSha256.toLowerCase()) {
    return {
      ok: false,
      actualBytes: stat.size,
      actualSha256,
      reason: `SHA-256 mismatch: expected ${expectedSha256}, got ${actualSha256}.`,
    };
  }

  return { ok: true, actualBytes: stat.size, actualSha256 };
}

/**
 * Fetches an approved HTTPS model resource, validating every 30x redirect target explicitly.
 */
async function fetchWithValidatedRedirects(
  initialUrl: string,
  headers: Record<string, string>,
  signal: AbortSignal,
  maxRedirects = 6
): Promise<Response> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const isRedirect = hop > 0;
    if (!isApprovedModelDownloadUrl(currentUrl, isRedirect)) {
      throw new Error(`Blocked unapproved download URL or redirect: ${currentUrl}`);
    }
    const res = await fetch(currentUrl, {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal,
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        throw new Error(`Redirect (${res.status}) missing Location header.`);
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }
    return res;
  }
  throw new Error('Exceeded maximum allowed HTTPS redirects.');
}

export class ModelDownloadManager {
  public readonly modelsDir: string;
  private readonly tmpDir: string;
  private readonly activeJobs = new Map<string, ActiveDownloadJob>();
  private readonly knownEntries = new Map<string, ModelRegistryEntry>();

  constructor(modelsDir: string, private readonly callbacks: ModelDownloadCallbacks) {
    this.modelsDir = path.resolve(modelsDir);
    this.tmpDir = path.join(this.modelsDir, '.tmp');
    fs.mkdirSync(this.modelsDir, { recursive: true });
    fs.mkdirSync(this.tmpDir, { recursive: true });
    assertNotSymlink(this.modelsDir);
    assertNotSymlink(this.tmpDir);
  }

  async startDownload(entry: ModelRegistryEntry): Promise<ModelDownloadState> {
    const valid = validateRegistryManifest(entry);
    if (!valid.ok) {
      throw new Error(`Rejected model manifest: ${valid.error}`);
    }

    const destPath = resolveInsideModelsDir(this.modelsDir, entry.filename);
    assertNotSymlink(destPath);

    // Check available disk space before starting
    const stats = fs.statfsSync(this.modelsDir);
    const freeBytes = Number(stats.bavail) * Number(stats.bsize);
    const existingPartPath = path.join(this.tmpDir, `${entry.filename}.part`);
    const existingPartSize = fs.existsSync(existingPartPath) ? fs.statSync(existingPartPath).size : 0;
    const needed = Math.max(0, entry.downloadSizeBytes - existingPartSize) + DISK_HEADROOM_BYTES;
    if (freeBytes < needed) {
      throw new Error(
        `Insufficient disk space: need ${(needed / 1024 ** 3).toFixed(2)} GB free, found ${(freeBytes / 1024 ** 3).toFixed(2)} GB.`
      );
    }

    const existingActive = [...this.activeJobs.values()].find(
      (j) => j.entry.id === entry.id && (j.state.status === 'downloading' || j.state.status === 'verifying')
    );
    if (existingActive) return { ...existingActive.state };

    this.knownEntries.set(entry.id, entry);
    const id = `mdl-${crypto.randomUUID().slice(0, 8)}`;
    const now = Date.now();
    const state: ModelDownloadState = {
      id,
      modelId: entry.id,
      displayName: entry.displayName,
      sourceUrl: entry.sourceUrl,
      destPath,
      totalBytes: entry.downloadSizeBytes,
      receivedBytes: existingPartSize,
      speedBytesPerSec: 0,
      etaSeconds: null,
      status: 'downloading',
      error: null,
      startedAt: now,
      updatedAt: now,
    };

    const job: ActiveDownloadJob = {
      state,
      entry,
      partPath: existingPartPath,
      controller: new AbortController(),
    };
    this.activeJobs.set(id, job);
    this.callbacks.onProgress({ ...state });
    void this.runJob(job);
    return { ...state };
  }

  pauseDownload(downloadId: string): boolean {
    const job = this.activeJobs.get(downloadId);
    if (!job || job.state.status !== 'downloading') return false;
    job.state.status = 'paused';
    job.state.updatedAt = Date.now();
    job.controller.abort();
    this.callbacks.onProgress({ ...job.state });
    return true;
  }

  resumeDownload(downloadId: string): ModelDownloadState | null {
    const job = this.activeJobs.get(downloadId);
    if (!job || (job.state.status !== 'paused' && job.state.status !== 'failed')) return null;
    assertNotSymlink(job.partPath);
    const existingSize = fs.existsSync(job.partPath) ? fs.statSync(job.partPath).size : 0;
    job.controller = new AbortController();
    job.state.status = 'downloading';
    job.state.receivedBytes = existingSize;
    job.state.error = null;
    job.state.updatedAt = Date.now();
    this.callbacks.onProgress({ ...job.state });
    void this.runJob(job);
    return { ...job.state };
  }

  cancelDownload(downloadId: string): boolean {
    const job = this.activeJobs.get(downloadId);
    if (!job) return false;
    job.state.status = 'cancelled';
    job.state.speedBytesPerSec = 0;
    job.state.etaSeconds = null;
    job.state.updatedAt = Date.now();
    job.controller.abort();
    try {
      if (fs.existsSync(job.partPath)) fs.unlinkSync(job.partPath);
    } catch {
      // Ignore cleanup errors on already-removed file.
    }
    this.callbacks.onProgress({ ...job.state });
    return true;
  }

  deleteModelFile(filePath: string): void {
    const resolved = path.resolve(filePath);
    if (!resolved.startsWith(this.modelsDir + path.sep)) {
      throw new Error(`Refusing to delete file outside models directory: ${filePath}`);
    }
    assertNotSymlink(resolved);
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  }

  getStorageUsedBytes(): number {
    try {
      let total = 0;
      for (const name of fs.readdirSync(this.modelsDir)) {
        if (!name.endsWith('.gguf')) continue;
        const full = path.join(this.modelsDir, name);
        const st = fs.lstatSync(full);
        if (!st.isSymbolicLink() && st.isFile()) {
          total += st.size;
        }
      }
      return total;
    } catch {
      return 0;
    }
  }

  private async runJob(job: ActiveDownloadJob): Promise<void> {
    const { entry, partPath, state } = job;
    try {
      assertNotSymlink(this.tmpDir);
      assertNotSymlink(partPath);
      const startOffset = fs.existsSync(partPath) ? fs.statSync(partPath).size : 0;

      if (startOffset > entry.downloadSizeBytes) {
        fs.unlinkSync(partPath);
        throw new Error('Corrupt partial download exceeded expected size; cleaned up.');
      }

      if (startOffset < entry.downloadSizeBytes) {
        const headers: Record<string, string> = {
          'User-Agent': 'Verb-Browser/0.3',
        };
        if (startOffset > 0) {
          headers.Range = `bytes=${startOffset}-`;
        }

        const res = await fetchWithValidatedRedirects(entry.sourceUrl, headers, job.controller.signal);
        if (!res.ok && res.status !== 206) {
          throw new Error(`HTTP ${res.status} downloading ${entry.filename}`);
        }

        const appendMode = res.status === 206 && startOffset > 0;
        let received = appendMode ? startOffset : 0;
        state.receivedBytes = received;

        const outStream = fs.createWriteStream(partPath, {
          flags: appendMode ? 'a' : 'w',
        });

        try {
          const reader = res.body?.getReader();
          if (!reader) throw new Error('Empty response body from model host.');

          let lastTickAt = Date.now();
          let bytesSinceTick = 0;

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0) {
              received += value.byteLength;
              bytesSinceTick += value.byteLength;
              if (received > entry.downloadSizeBytes) {
                throw new Error('Downloaded bytes exceeded manifest downloadSizeBytes.');
              }
              await new Promise<void>((resolve, reject) => {
                const ok = outStream.write(value, (err) => (err ? reject(err) : resolve()));
                if (!ok) outStream.once('drain', resolve);
              });

              const now = Date.now();
              if (now - lastTickAt >= 400) {
                const elapsedSec = (now - lastTickAt) / 1000;
                const speed = Math.round(bytesSinceTick / elapsedSec);
                const remaining = Math.max(0, entry.downloadSizeBytes - received);
                state.receivedBytes = received;
                state.speedBytesPerSec = speed;
                state.etaSeconds = speed > 0 ? Math.round(remaining / speed) : null;
                state.updatedAt = now;
                this.callbacks.onProgress({ ...state });
                lastTickAt = now;
                bytesSinceTick = 0;
              }
            }
          }
        } finally {
          await new Promise<void>((resolve) => outStream.end(resolve));
        }
      }

      if (job.controller.signal.aborted) return;

      state.status = 'verifying';
      state.receivedBytes = entry.downloadSizeBytes;
      state.speedBytesPerSec = 0;
      state.etaSeconds = null;
      state.updatedAt = Date.now();
      this.callbacks.onProgress({ ...state });

      const integrity = await verifyModelFileIntegrity(
        partPath,
        entry.downloadSizeBytes,
        entry.sha256
      );
      if (!integrity.ok) {
        if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
        throw new Error(integrity.reason || 'Integrity verification failed.');
      }

      assertNotSymlink(state.destPath);
      fs.renameSync(partPath, state.destPath);

      state.status = 'completed';
      state.updatedAt = Date.now();
      this.callbacks.onProgress({ ...state });

      const installed: InstalledModelRecord = {
        id: entry.id,
        registryId: entry.id,
        provider: 'embedded',
        displayName: entry.displayName,
        family: entry.family,
        parameterCount: entry.parameterCount,
        quantization: entry.quantization,
        format: entry.format,
        filePath: state.destPath,
        sizeBytes: entry.downloadSizeBytes,
        sha256: entry.sha256,
        license: entry.license,
        contextLength: entry.contextLength,
        capabilities: entry.capabilities,
        installedAt: Date.now(),
        lastUsedAt: null,
      };
      this.callbacks.onInstalled(installed);
    } catch (err) {
      if (state.status === 'paused' || state.status === 'cancelled') {
        return;
      }
      state.status = 'failed';
      state.speedBytesPerSec = 0;
      state.etaSeconds = null;
      state.error = err instanceof Error ? err.message : String(err);
      state.updatedAt = Date.now();
      // Remove corrupt partial artifacts when checksum or size check fails
      if (state.error.includes('mismatch') || state.error.includes('exceeded') || state.error.includes('GGUF')) {
        try {
          if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
        } catch {
          // Ignore cleanup errors.
        }
      }
      this.callbacks.onProgress({ ...state });
    }
  }
}
