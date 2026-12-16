import type { Session } from 'electron';
import { classifyWebsitePermission } from '@verb/security';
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
}

export interface DownloadBridge {
  onDownloadUpdate: (item: DownloadItemSnapshot) => void;
}

/**
 * Configures security-hardened permission & download handlers on an Electron Session.
 */
export class SessionManager {
  private configuredPartitions = new Set<string>();
  private pendingCallbacks = new Map<string, (allowed: boolean) => void>();
  private grantedPermissions = new Map<string, boolean>();
  private downloads = new Map<string, DownloadItemSnapshot>();
  private promptSeq = 1;
  private downloadSeq = 1;

  configureSession(
    partition: string,
    electronSession: Session,
    permissionBridge: PermissionRequestBridge,
    downloadBridge: DownloadBridge
  ): void {
    if (this.configuredPartitions.has(partition)) return;
    this.configuredPartitions.add(partition);

    // Check permission synchronously against user grants (never persist private grants across restarts).
    electronSession.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
      const key = `${partition}|${requestingOrigin}|${permission}`;
      return this.grantedPermissions.get(key) === true;
    });

    electronSession.setPermissionRequestHandler((wc, permission, callback, details) => {
      const classification = classifyWebsitePermission(permission);
      if (classification === 'deny') {
        callback(false);
        return;
      }

      const origin = details.requestingUrl ? safeOrigin(details.requestingUrl) : 'unknown';
      const key = `${partition}|${origin}|${permission}`;
      const existing = this.grantedPermissions.get(key);
      if (existing !== undefined) {
        callback(existing);
        return;
      }

      const tabId = permissionBridge.resolveTabIdForWebContents(wc.id);
      if (!tabId) {
        callback(false);
        return;
      }

      const promptId = `perm-${this.promptSeq++}`;
      this.pendingCallbacks.set(promptId, (allow) => {
        if (!isPrivatePartition(partition) || allow) {
          this.grantedPermissions.set(key, allow);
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

    electronSession.on('will-download', (_event, item) => {
      const id = `dl-${this.downloadSeq++}`;
      const updateSnapshot = (state: DownloadItemSnapshot['state']): DownloadItemSnapshot => {
        const snap: DownloadItemSnapshot = {
          id,
          filename: item.getFilename(),
          url: item.getURL(),
          savePath: item.getSavePath(),
          receivedBytes: item.getReceivedBytes(),
          totalBytes: item.getTotalBytes(),
          state,
        };
        this.downloads.set(id, snap);
        downloadBridge.onDownloadUpdate(snap);
        return snap;
      };

      updateSnapshot('progressing');
      item.on('updated', () => updateSnapshot('progressing'));
      item.once('done', (_e, state) => {
        if (state === 'completed') updateSnapshot('completed');
        else if (state === 'cancelled') updateSnapshot('cancelled');
        else updateSnapshot('interrupted');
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

  listDownloads(): DownloadItemSnapshot[] {
    return Array.from(this.downloads.values()).slice(-25).reverse();
  }

  async clearPrivateSession(electronSession: Session, partition: string): Promise<void> {
    if (!isPrivatePartition(partition)) return;
    for (const key of this.grantedPermissions.keys()) {
      if (key.startsWith(`${partition}|`)) {
        this.grantedPermissions.delete(key);
      }
    }
    await electronSession.clearStorageData();
    await electronSession.clearCache();
  }
}

function safeOrigin(rawUrl: string): string {
  try {
    return new URL(rawUrl).origin;
  } catch {
    return 'unknown';
  }
}
