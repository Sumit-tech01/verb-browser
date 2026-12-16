import { describe, it, expect, vi } from 'vitest';
import {
  DEFAULT_PERSISTENT_PARTITION,
  buildPrivatePartitionId,
  isPrivatePartition,
  SessionManager,
} from './index.js';

describe('@verb/session-manager', () => {
  it('distinguishes persistent and private partitions cleanly', () => {
    expect(isPrivatePartition(DEFAULT_PERSISTENT_PARTITION)).toBe(false);
    const priv = buildPrivatePartitionId(1);
    expect(isPrivatePartition(priv)).toBe(true);
  });

  it('denies dangerous permissions automatically and resolves promptable permissions', async () => {
    const mgr = new SessionManager();
    let reqHandler: ((wc: any, perm: string, cb: (ok: boolean) => void, details: any) => void) | null = null;
    const mockSession: any = {
      setPermissionCheckHandler: vi.fn(),
      setPermissionRequestHandler: vi.fn((fn) => {
        reqHandler = fn;
      }),
      on: vi.fn(),
      clearStorageData: vi.fn(async () => {}),
      clearCache: vi.fn(async () => {}),
    };

    const prompts: any[] = [];
    mgr.configureSession(
      DEFAULT_PERSISTENT_PARTITION,
      mockSession,
      {
        onPrompt: (p) => prompts.push(p),
        resolveTabIdForWebContents: () => 'tab-1',
      },
      { onDownloadUpdate: () => {} }
    );

    const usbCb = vi.fn();
    reqHandler!({ id: 10 }, 'usb', usbCb, { requestingUrl: 'https://example.com' });
    expect(usbCb).toHaveBeenCalledWith(false);
    expect(prompts).toHaveLength(0);

    const mediaCb = vi.fn();
    reqHandler!({ id: 10 }, 'media', mediaCb, { requestingUrl: 'https://meet.example' });
    expect(prompts).toHaveLength(1);
    expect(mgr.resolvePermissionPrompt(prompts[0].id, true)).toBe(true);
    expect(mediaCb).toHaveBeenCalledWith(true);
  });
});
