import {
  VERB_NEWTAB_URL,
  type ClosedTabEntry,
  type TabGroup,
  type TabGroupColor,
  type TabSnapshot,
  type WebsiteErrorInfo,
} from '@verb/shared-types';

export interface TabResourceHandle {
  dispose: () => void;
  suspend?: () => void;
}

export interface InternalTabRecord {
  snapshot: TabSnapshot;
  lastActiveAt: number;
  handle?: TabResourceHandle;
}

/**
 * Deterministic tab, group, pin, reorder, search, suspension, and closed-tab history manager.
 */
export class TabManager {
  private tabs: InternalTabRecord[] = [];
  private groups: Map<string, TabGroup> = new Map();
  private closedStack: ClosedTabEntry[] = [];
  private activeTabId: string | null = null;
  private tabSeq = 1;
  private groupSeq = 1;

  createTab(options: {
    url?: string;
    title?: string;
    faviconUrl?: string | null;
    isPrivate?: boolean;
    pinned?: boolean;
    groupId?: string | null;
    zoomFactor?: number;
    suspended?: boolean;
    activate?: boolean;
    handle?: TabResourceHandle;
  } = {}): TabSnapshot {
    const id = `tab-${this.tabSeq++}`;
    const isPinned = Boolean(options.pinned);
    const groupId = options.groupId && this.groups.has(options.groupId) ? options.groupId : null;

    const snapshot: TabSnapshot = {
      id,
      title: options.title || 'New Tab',
      url: options.url || VERB_NEWTAB_URL,
      faviconUrl: options.faviconUrl ?? null,
      isPrivate: Boolean(options.isPrivate),
      isPinned,
      isLoading: false,
      isAudioPlaying: false,
      isMuted: false,
      isSuspended: Boolean(options.suspended),
      isAgentLocked: false,
      groupId,
      zoomFactor: options.zoomFactor ?? 1,
      canGoBack: false,
      canGoForward: false,
      navigationEpoch: 0,
      lastError: null,
    };

    const record: InternalTabRecord = {
      snapshot,
      lastActiveAt: Date.now(),
      handle: options.handle,
    };
    if (isPinned) {
      const insertIndex = this.tabs.filter((t) => t.snapshot.isPinned).length;
      this.tabs.splice(insertIndex, 0, record);
    } else {
      this.tabs.push(record);
    }

    if (options.activate !== false || this.activeTabId === null) {
      this.activeTabId = id;
      record.snapshot.isSuspended = false;
      record.lastActiveAt = Date.now();
    }

    return { ...snapshot };
  }

  attachHandle(tabId: string, handle: TabResourceHandle): void {
    const record = this.tabs.find((t) => t.snapshot.id === tabId);
    if (record) {
      record.handle = handle;
    }
  }

  getActiveTabId(): string | null {
    return this.activeTabId;
  }

  getTab(tabId: string): TabSnapshot | null {
    const found = this.tabs.find((t) => t.snapshot.id === tabId);
    return found ? { ...found.snapshot } : null;
  }

  listTabs(): TabSnapshot[] {
    return this.tabs.map((t) => ({ ...t.snapshot }));
  }

  listGroups(): TabGroup[] {
    return Array.from(this.groups.values()).map((g) => ({ ...g }));
  }

  canReopenClosedTab(): boolean {
    return this.closedStack.length > 0;
  }

  switchTab(tabId: string): boolean {
    const found = this.tabs.find((t) => t.snapshot.id === tabId);
    if (!found) return false;
    this.activeTabId = tabId;
    found.snapshot.isSuspended = false;
    found.lastActiveAt = Date.now();
    return true;
  }

  switchRelative(delta: 1 | -1): string | null {
    if (this.tabs.length <= 1 || !this.activeTabId) return this.activeTabId;
    const idx = this.tabs.findIndex((t) => t.snapshot.id === this.activeTabId);
    if (idx === -1) return null;
    const nextIdx = (idx + delta + this.tabs.length) % this.tabs.length;
    const next = this.tabs[nextIdx];
    if (!next) return null;
    this.activeTabId = next.snapshot.id;
    next.snapshot.isSuspended = false;
    next.lastActiveAt = Date.now();
    return this.activeTabId;
  }

  updateTab(
    tabId: string,
    patch: Partial<Omit<TabSnapshot, 'id' | 'isPrivate'>> & { lastError?: WebsiteErrorInfo | null }
  ): TabSnapshot | null {
    const record = this.tabs.find((t) => t.snapshot.id === tabId);
    if (!record) return null;
    Object.assign(record.snapshot, patch);
    if (tabId === this.activeTabId) {
      record.lastActiveAt = Date.now();
    }
    return { ...record.snapshot };
  }

  closeTab(tabId: string): { closed: boolean; nextActiveTabId: string | null } {
    const idx = this.tabs.findIndex((t) => t.snapshot.id === tabId);
    if (idx === -1) return { closed: false, nextActiveTabId: this.activeTabId };

    const [removed] = this.tabs.splice(idx, 1);
    if (removed) {
      if (!removed.snapshot.isPrivate && removed.snapshot.url !== VERB_NEWTAB_URL) {
        this.closedStack.unshift({
          title: removed.snapshot.title,
          url: removed.snapshot.url,
          isPrivate: false,
          pinned: removed.snapshot.isPinned,
          groupId: removed.snapshot.groupId,
          closedAt: Date.now(),
        });
        if (this.closedStack.length > 20) {
          this.closedStack.length = 20;
        }
      }
      removed.handle?.dispose();
    }

    if (this.activeTabId === tabId) {
      const replacement = this.tabs[idx] ?? this.tabs[idx - 1] ?? null;
      this.activeTabId = replacement ? replacement.snapshot.id : null;
    }

    return { closed: true, nextActiveTabId: this.activeTabId };
  }

  closeOtherTabs(keepTabId: string): number {
    const toClose = this.tabs.filter((t) => t.snapshot.id !== keepTabId && !t.snapshot.isPinned);
    for (const tab of toClose) {
      this.closeTab(tab.snapshot.id);
    }
    this.switchTab(keepTabId);
    return toClose.length;
  }

  popClosedTab(): ClosedTabEntry | null {
    return this.closedStack.shift() ?? null;
  }

  togglePin(tabId: string): boolean {
    const idx = this.tabs.findIndex((t) => t.snapshot.id === tabId);
    if (idx === -1) return false;
    const record = this.tabs[idx];
    if (!record) return false;

    const nextPinned = !record.snapshot.isPinned;
    record.snapshot.isPinned = nextPinned;
    this.tabs.splice(idx, 1);

    const pinnedCount = this.tabs.filter((t) => t.snapshot.isPinned).length;
    this.tabs.splice(pinnedCount, 0, record);
    return true;
  }

  reorderTab(tabId: string, targetIndex: number): boolean {
    const fromIdx = this.tabs.findIndex((t) => t.snapshot.id === tabId);
    if (fromIdx === -1) return false;
    const record = this.tabs[fromIdx];
    if (!record) return false;

    const pinnedCount = this.tabs.filter((t) => t.snapshot.isPinned).length;
    const minIdx = record.snapshot.isPinned ? 0 : pinnedCount;
    const maxIdx = record.snapshot.isPinned ? Math.max(0, pinnedCount - 1) : this.tabs.length - 1;
    const clampedTarget = Math.max(minIdx, Math.min(maxIdx, targetIndex));

    this.tabs.splice(fromIdx, 1);
    this.tabs.splice(clampedTarget, 0, record);
    return true;
  }

  createGroup(
    title: string,
    color: TabGroupColor = 'lime',
    initialTabId?: string,
    explicitId?: string
  ): TabGroup {
    const id = explicitId || `grp-${this.groupSeq++}`;
    const group: TabGroup = { id, title: title.trim() || 'Group', color, collapsed: false };
    this.groups.set(id, group);
    if (initialTabId) {
      this.assignTabToGroup(initialTabId, id);
    }
    return { ...group };
  }

  assignTabToGroup(tabId: string, groupId: string | null): boolean {
    const record = this.tabs.find((t) => t.snapshot.id === tabId);
    if (!record) return false;
    if (groupId !== null && !this.groups.has(groupId)) return false;
    record.snapshot.groupId = groupId;
    return true;
  }

  toggleGroupCollapsed(groupId: string): boolean {
    const grp = this.groups.get(groupId);
    if (!grp) return false;
    grp.collapsed = !grp.collapsed;
    return true;
  }

  searchTabs(query: string): TabSnapshot[] {
    const q = query.trim().toLowerCase();
    if (!q) return this.listTabs();
    return this.tabs
      .filter(
        (t) =>
          t.snapshot.title.toLowerCase().includes(q) || t.snapshot.url.toLowerCase().includes(q)
      )
      .map((t) => ({ ...t.snapshot }));
  }

  /**
   * Identifies idle background tabs eligible for safe suspension.
   * Protects active tabs, split-view panes, pinned tabs, audio-playing tabs,
   * tabs with active downloads, agent-locked tabs, and New Tab pages.
   */
  suspendEligibleIdleTabs(params: {
    maxIdleMs: number;
    protectedTabIds?: Set<string>;
    activeDownloadOrigins?: Set<string>;
    now?: number;
  }): string[] {
    if (params.maxIdleMs <= 0) return [];
    const now = params.now ?? Date.now();
    const suspendedIds: string[] = [];

    for (const record of this.tabs) {
      const s = record.snapshot;
      if (s.isSuspended) continue;
      if (s.id === this.activeTabId) continue;
      if (params.protectedTabIds?.has(s.id)) continue;
      if (s.isPinned || s.isAudioPlaying || s.isLoading || s.isAgentLocked) continue;
      if (s.url === VERB_NEWTAB_URL) continue;

      if (params.activeDownloadOrigins && params.activeDownloadOrigins.size > 0) {
        try {
          const origin = new URL(s.url).origin;
          if (params.activeDownloadOrigins.has(origin)) continue;
        } catch {
          // Ignore malformed URL.
        }
      }

      if (now - record.lastActiveAt >= params.maxIdleMs) {
        s.isSuspended = true;
        record.handle?.suspend?.();
        suspendedIds.push(s.id);
      }
    }

    return suspendedIds;
  }

  clearGroups(): void {
    this.groups.clear();
  }

  disposeAll(): void {
    for (const tab of this.tabs) {
      tab.handle?.dispose();
    }
    this.tabs = [];
    this.groups.clear();
    this.activeTabId = null;
  }
}
