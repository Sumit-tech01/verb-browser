import { dialog, shell, type DownloadItem, type Session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {
  classifyWebsitePermission,
  isBasicTrackerDomain,
  sanitizeUntrustedFilename,
} from '@verb/security';
import type { DownloadItemSnapshot, PermissionPrompt } from '@verb/shared-types';

export const DEFAULT_PERSISTENT_PARTITION = 'persist:verb-default';

export function buildPrivatePartitionId(windowId: number): string {
  return `verb-private-${windowId}-${Date.now()}`;
}

export function isPrivatePartition(partition: string): boolean {
  return partition.startsWith('verb-private-') || !partition.startsWith('persist:');
}

export interface PermissionRequestBridge {
  onPrompt: (prompt: PermissionPrompt) => void;
  resolveTabIdForWebContents: (webContentsId: number) => string | null;
  getPersistedDecision?: (origin: string, permission: string) => 'allow' | 'deny' | null;
  savePersistedDecision?: (origin: string, permission: string, decision: 'allow' | 'deny') => void;
}

export interface DownloadBridge {
  onDownloadUpdate: (item: DownloadItemSnapshot, isPrivate: boolean) => void;
  getDownloadOptions?: () => {
    downloadDirectory: string;
    askBeforeDownload: boolean;
  };
  onRetryUrl?: (url: string) => void;
}

export interface SessionPrivacyHooks {
  isTrackingProtectionEnabled: () => boolean;
}

interface TrackedDownload {
  snapshot: DownloadItemSnapshot;
  electronItem: DownloadItem | null;
  isPrivate: boolean;
  lastBytes: number;
  lastTickAt: number;
}

/**
 * Manages Chromium session partitions, site permissions, downloads, and tracking options.
 */
export class SessionManager {
  private configuredPartitions = new Map<string, Session>();
  private pendingCallbacks = new Map<string, (allowed: boolean) => void>();
  private sessionPermissionCache = new Map<string, boolean>();
  private downloads = new Map<string, TrackedDownload>();
  private promptSeq = 1;
  private downloadSeq = 1;

  configureSession(
    partition: string,
    electronSession: Session,
    permissionBridge: PermissionRequestBridge,
    downloadBridge: DownloadBridge,
    privacyHooks?: SessionPrivacyHooks
  ): void {
    if (this.configuredPartitions.has(partition)) return;
    this.configuredPartitions.set(partition, electronSession);
    const priv = isPrivatePartition(partition);

    // Optional basic tracking-domain blocker (opt-in from Privacy Center).
    if (privacyHooks && electronSession.webRequest) {
      electronSession.webRequest.onBeforeRequest((details, callback) => {
        if (
          privacyHooks.isTrackingProtectionEnabled() &&
          details.resourceType !== 'mainFrame' &&
          isBasicTrackerDomain(details.url)
        ) {
          callback({ cancel: true });
          return;
        }
        callback({});
      });
    }

    electronSession.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
      const origin = safeOrigin(requestingOrigin);
      const key = `${partition}|${origin}|${permission}`;
      const cached = this.sessionPermissionCache.get(key);
      if (cached !== undefined) return cached;
      if (!priv && permissionBridge.getPersistedDecision) {
        const persisted = permissionBridge.getPersistedDecision(origin, permission);
        if (persisted) return persisted === 'allow';
      }
      return false;
    });

    electronSession.setPermissionRequestHandler((wc, permission, callback, details) => {
      const classification = classifyWebsitePermission(permission);
      if (classification === 'deny') {
        callback(false);
        return;
      }

      const origin = details.requestingUrl ? safeOrigin(details.requestingUrl) : 'unknown';
      const key = `${partition}|${origin}|${permission}`;
      const existing = this.sessionPermissionCache.get(key);
      if (existing !== undefined) {
        callback(existing);
        return;
      }

      if (!priv && permissionBridge.getPersistedDecision) {
        const persisted = permissionBridge.getPersistedDecision(origin, permission);
        if (persisted) {
          const allowed = persisted === 'allow';
          this.sessionPermissionCache.set(key, allowed);
          callback(allowed);
          return;
        }
      }

      const tabId = permissionBridge.resolveTabIdForWebContents(wc.id);
      if (!tabId) {
        callback(false);
        return;
      }

      const promptId = `perm-${this.promptSeq++}`;
      this.pendingCallbacks.set(promptId, (allow) => {
        this.sessionPermissionCache.set(key, allow);
        if (!priv && permissionBridge.savePersistedDecision) {
          permissionBridge.savePersistedDecision(origin, permission, allow ? 'allow' : 'deny');
        }
        callback(allow);
      });

      permissionBridge.onPrompt({
        id: promptId,
        tabId,
        origin,
        permission,
        createdAt: Date.now(),
      });
    });

    electronSession.on('will-download', async (_event, item) => {
      const id = `dl-${this.downloadSeq++}`;
      const safeName = sanitizeUntrustedFilename(item.getFilename(), 'download.bin');
      const opts = downloadBridge.getDownloadOptions?.();
      if (opts?.downloadDirectory) {
        try {
          fs.mkdirSync(opts.downloadDirectory, { recursive: true });
          const candidatePath = path.join(opts.downloadDirectory, safeName);
          if (opts.askBeforeDownload && typeof dialog?.showSaveDialogSync === 'function') {
            const chosen = dialog.showSaveDialogSync({
              defaultPath: candidatePath,
            });
            if (!chosen) {
              item.cancel();
              return;
            }
            item.setSavePath(chosen);
          } else {
            item.setSavePath(dedupeFilePath(candidatePath));
          }
        } catch {
          // Keep Electron default download path if directory setup fails.
        }
      }

      const startedAt = Date.now();
      const record: TrackedDownload = {
        electronItem: item,
        isPrivate: priv,
        lastBytes: 0,
        lastTickAt: startedAt,
        snapshot: {
          id,
          filename: safeName,
          url: item.getURL(),
          savePath: item.getSavePath(),
          receivedBytes: item.getReceivedBytes(),
          totalBytes: item.getTotalBytes(),
          speedBytesPerSec: 0,
          etaSeconds: null,
          canResume: item.canResume(),
          isPaused: item.isPaused(),
          state: 'progressing',
          startedAt,
          updatedAt: startedAt,
        },
      };
      this.downloads.set(id, record);
      downloadBridge.onDownloadUpdate({ ...record.snapshot }, priv);

      item.on('updated', (_e, itemState) => {
        const now = Date.now();
        const elapsedSec = Math.max(0.05, (now - record.lastTickAt) / 1000);
        const received = item.getReceivedBytes();
        const total = item.getTotalBytes();
        const deltaBytes = Math.max(0, received - record.lastBytes);
        const speed = Math.round(deltaBytes / elapsedSec);
        const remaining = total > received && speed > 0 ? Math.round((total - received) / speed) : null;

        record.lastBytes = received;
        record.lastTickAt = now;
        record.snapshot = {
          ...record.snapshot,
          savePath: item.getSavePath(),
          receivedBytes: received,
          totalBytes: total,
          speedBytesPerSec: item.isPaused() ? 0 : speed,
          etaSeconds: item.isPaused() ? null : remaining,
          canResume: item.canResume(),
          isPaused: item.isPaused(),
          state: itemState === 'interrupted' ? 'interrupted' : 'progressing',
          updatedAt: now,
        };
        downloadBridge.onDownloadUpdate({ ...record.snapshot }, priv);
      });

      item.once('done', (_e, state) => {
        const mappedState: DownloadItemSnapshot['state'] =
          state === 'completed' ? 'completed' : state === 'cancelled' ? 'cancelled' : 'interrupted';
        record.snapshot = {
          ...record.snapshot,
          savePath: item.getSavePath(),
          receivedBytes: item.getReceivedBytes(),
          totalBytes: item.getTotalBytes(),
          speedBytesPerSec: 0,
          etaSeconds: mappedState === 'completed' ? 0 : null,
          canResume: false,
          isPaused: false,
          state: mappedState,
          updatedAt: Date.now(),
        };
        record.electronItem = null;
        downloadBridge.onDownloadUpdate({ ...record.snapshot }, priv);
      });
    });
  }

  resolvePermissionPrompt(promptId: string, allow: boolean): boolean {
    const cb = this.pendingCallbacks.get(promptId);
    if (!cb) return false;
    this.pendingCallbacks.delete(promptId);
    cb(allow);
    return true;
  }

  invalidatePermissionCache(partition: string, origin?: string, permission?: string): void {
    for (const key of this.sessionPermissionCache.keys()) {
      if (!key.startsWith(`${partition}|`)) continue;
      if (origin && permission && key !== `${partition}|${origin}|${permission}`) continue;
      if (origin && !key.startsWith(`${partition}|${origin}|`)) continue;
      this.sessionPermissionCache.delete(key);
    }
  }

  listDownloads(includePrivate = false): DownloadItemSnapshot[] {
    return Array.from(this.downloads.values())
      .filter((d) => includePrivate || !d.isPrivate)
      .map((d) => ({ ...d.snapshot }))
      .slice(-100)
      .reverse();
  }

  getActiveDownloadOrigins(): Set<string> {
    const origins = new Set<string>();
    for (const d of this.downloads.values()) {
      if (d.snapshot.state === 'progressing') {
        origins.add(safeOrigin(d.snapshot.url));
      }
    }
    return origins;
  }

  performDownloadAction(
    id: string,
    action: 'pause' | 'resume' | 'cancel' | 'retry' | 'open' | 'reveal' | 'remove',
    onRetryUrl?: (url: string) => void
  ): { ok: boolean; reason?: string } {
    const rec = this.downloads.get(id);
    if (!rec) return { ok: false, reason: 'Download item not found in active session.' };

    if (action === 'pause') {
      if (rec.electronItem && !rec.electronItem.isPaused()) {
        rec.electronItem.pause();
        rec.snapshot.isPaused = true;
      }
      return { ok: true };
    }
    if (action === 'resume') {
      if (rec.electronItem && rec.electronItem.canResume()) {
        rec.electronItem.resume();
        rec.snapshot.isPaused = false;
      }
      return { ok: true };
    }
    if (action === 'cancel') {
      rec.electronItem?.cancel();
      return { ok: true };
    }
    if (action === 'retry') {
      if (onRetryUrl && rec.snapshot.url) {
        onRetryUrl(rec.snapshot.url);
        return { ok: true };
      }
      return { ok: false, reason: 'Retry URL unavailable.' };
    }
    if (action === 'open') {
      if (rec.snapshot.state !== 'completed' || !rec.snapshot.savePath || !fs.existsSync(rec.snapshot.savePath)) {
        return { ok: false, reason: 'Completed file is no longer present on disk.' };
      }
      void shell.openPath(rec.snapshot.savePath);
      return { ok: true };
    }
    if (action === 'reveal') {
      if (!rec.snapshot.savePath || !fs.existsSync(rec.snapshot.savePath)) {
        return { ok: false, reason: 'Downloaded file not found on disk.' };
      }
      shell.showItemInFolder(rec.snapshot.savePath);
      return { ok: true };
    }
    if (action === 'remove') {
      // Never deletes the physical file from disk!
      this.downloads.delete(id);
      return { ok: true };
    }
    return { ok: false, reason: 'Unsupported download action.' };
  }

  async getStorageOriginsSummary(electronSession: Session): Promise<Array<{ origin: string; cookieCount: number }>> {
    try {
      const cookies = await electronSession.cookies.get({});
      const counts = new Map<string, number>();
      for (const c of cookies) {
        const domain = (c.domain || 'unknown').replace(/^\./, '');
        counts.set(domain, (counts.get(domain) ?? 0) + 1);
      }
      return Array.from(counts.entries())
        .map(([origin, cookieCount]) => ({ origin, cookieCount }))
        .sort((a, b) => b.cookieCount - a.cookieCount)
        .slice(0, 100);
    } catch {
      return [];
    }
  }

  async clearSiteDataForOrigin(electronSession: Session, originOrDomain: string): Promise<void> {
    const clean = originOrDomain.trim();
    if (!clean) return;
    const originUrl = clean.startsWith('http') ? clean : `https://${clean}`;
    await electronSession.clearStorageData({ origin: originUrl });
    const cookies = await electronSession.cookies.get({});
    for (const c of cookies) {
      const d = (c.domain || '').replace(/^\./, '');
      if (d === clean || d.endsWith(`.${clean}`)) {
        const url = `${c.secure ? 'https' : 'http'}://${d}${c.path || '/'}`;
        await electronSession.cookies.remove(url, c.name);
      }
    }
  }

  async clearPartitionAllData(electronSession: Session, partition: string): Promise<void> {
    this.invalidatePermissionCache(partition);
    await electronSession.clearStorageData();
    await electronSession.clearCache();
  }

  async clearPrivateSession(electronSession: Session, partition: string): Promise<void> {
    if (!isPrivatePartition(partition)) return;
    for (const [id, dl] of this.downloads.entries()) {
      if (dl.isPrivate) this.downloads.delete(id);
    }
    await this.clearPartitionAllData(electronSession, partition);
    this.configuredPartitions.delete(partition);
  }
}

function dedupeFilePath(targetPath: string): string {
  if (!fs.existsSync(targetPath)) return targetPath;
  const dir = path.dirname(targetPath);
  const ext = path.extname(targetPath);
  const base = path.basename(targetPath, ext);
  for (let i = 1; i < 500; i++) {
    const candidate = path.join(dir, `${base} (${i})${ext}`);
    if (!fs.existsSync(candidate)) return candidate;
  }
  return path.join(dir, `${base}-${Date.now()}${ext}`);
}

function safeOrigin(rawUrl: string): string {
  try {
    return new URL(rawUrl).origin;
  } catch {
    return 'unknown';
  }
}
