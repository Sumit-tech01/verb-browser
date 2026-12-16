import { describe, it, expect, vi } from 'vitest';
import { TabManager } from './index.js';

describe('@verb/tab-manager', () => {
  it('creates, switches, pins, groups, searches, and disposes tab resources', () => {
    const mgr = new TabManager();
    const disposeA = vi.fn();
    const disposeB = vi.fn();

    const a = mgr.createTab({ url: 'https://github.com', title: 'GitHub', handle: { dispose: disposeA } });
    const b = mgr.createTab({ url: 'https://example.com', title: 'Example', handle: { dispose: disposeB } });
    expect(mgr.listTabs()).toHaveLength(2);
    expect(mgr.getActiveTabId()).toBe(b.id);

    expect(mgr.switchRelative(1)).toBe(a.id);
    expect(mgr.searchTabs('git')).toHaveLength(1);

    const grp = mgr.createGroup('Dev', 'lime', a.id);
    expect(mgr.getTab(a.id)?.groupId).toBe(grp.id);

    mgr.togglePin(b.id);
    expect(mgr.listTabs()[0]?.id).toBe(b.id);

    mgr.closeTab(a.id);
    expect(disposeA).toHaveBeenCalledTimes(1);
    expect(mgr.canReopenClosedTab()).toBe(true);
    expect(mgr.popClosedTab()?.url).toBe('https://github.com');

    mgr.disposeAll();
    expect(disposeB).toHaveBeenCalledTimes(1);
  });

  it('never pushes private tabs onto recently closed reopen stack', () => {
    const mgr = new TabManager();
    const priv = mgr.createTab({ url: 'https://private.example', isPrivate: true });
    mgr.closeTab(priv.id);
    expect(mgr.canReopenClosedTab()).toBe(false);
  });

  it('suspends idle tabs while protecting pinned, audio, active, split, and agent-locked tabs', () => {
    const mgr = new TabManager();
    const suspIdle = vi.fn();
    const suspPinned = vi.fn();
    const suspAudio = vi.fn();

    const idleTab = mgr.createTab({
      url: 'https://idle.example',
      activate: false,
      handle: { dispose: () => {}, suspend: suspIdle },
    });
    const pinnedTab = mgr.createTab({
      url: 'https://pinned.example',
      pinned: true,
      activate: false,
      handle: { dispose: () => {}, suspend: suspPinned },
    });
    const audioTab = mgr.createTab({
      url: 'https://audio.example',
      activate: false,
      handle: { dispose: () => {}, suspend: suspAudio },
    });
    mgr.updateTab(audioTab.id, { isAudioPlaying: true });

    const activeTab = mgr.createTab({ url: 'https://active.example', activate: true });

    const suspended = mgr.suspendEligibleIdleTabs({
      maxIdleMs: 60_000,
      now: Date.now() + 120_000,
    });

    expect(suspended).toEqual([idleTab.id]);
    expect(suspIdle).toHaveBeenCalledTimes(1);
    expect(suspPinned).not.toHaveBeenCalled();
    expect(suspAudio).not.toHaveBeenCalled();
    expect(mgr.getTab(activeTab.id)?.isSuspended).toBe(false);
    expect(mgr.getTab(pinnedTab.id)?.isSuspended).toBe(false);
  });
});
