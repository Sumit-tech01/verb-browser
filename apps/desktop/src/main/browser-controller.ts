import { BrowserWindow, clipboard, safeStorage, session } from 'electron';
import path from 'node:path';
import { BrowserViewHost, type OverlayLayoutInsets } from '@verb/browser-core';
import type { VerbDatabase } from '@verb/database';
import { classifyIntent, resolveNamedEntity } from '@verb/intent-engine';
import { extractAndSanitizeReaderArticle } from '@verb/reader-engine';
import { evaluateSecureStorageBackend, validateWebUrl } from '@verb/security';
import {
  SessionManager,
  buildPrivatePartitionId,
} from '@verb/session-manager';
import { TabManager } from '@verb/tab-manager';
import {
  VERB_NEWTAB_URL,
  type ActivePanelId,
  type AssistantLanguage,
  type BrowserWindowState,
  type DeterministicCommandType,
  type IntentResult,
  type PermissionPrompt,
  type ProfileRecord,
  type ReaderArticle,
  type SecureStorageReport,
  type SplitViewState,
  type TabGroupColor,
  type TabSnapshot,
  type VerbLensAction,
  type WorkspaceRecord,
} from '@verb/shared-types';
import type { SettingsStore } from './settings-store.js';

export interface WindowControllerOptions {
  isPrivateWindow: boolean;
  initialProfileId?: string;
  initialUrl?: string;
  preloadPath: string;
  rendererHtmlPath: string;
  rendererDevUrl?: string;
  db: VerbDatabase;
  settingsStore: SettingsStore;
  sessionManager: SessionManager;
  onOpenPrivateWindow: () => void;
  onOpenProfileWindow: (profileId: string) => void;
  onClosed: (windowId: number) => void;
  onAskIntent?: (
    ctrl: BrowserWindowController,
    intent: Extract<IntentResult, { kind: 'ask' }>,
    activeTabId: string | null
  ) => Promise<void>;
  onLensInvoke?: (
    ctrl: BrowserWindowController,
    tabId: string | null,
    action: Exclude<VerbLensAction, 'copy'>,
    selectedText: string,
    targetLanguage?: AssistantLanguage
  ) => Promise<void>;
  onPrivateWindowDisposed?: (profileId: string) => void;
  onActIntent?: (
    ctrl: BrowserWindowController,
    intent: Extract<IntentResult, { kind: 'act' }>
  ) => Promise<void>;
  onTabNavigated?: (ctrl: BrowserWindowController, tabId: string, url: string) => void;
  onProfileChanged?: (nextProfileId: string, ctrl: BrowserWindowController) => void;
  onTabClosed?: (profileId: string, tabId: string) => void;
  onGetGuardState?: () => { safeMode: boolean; lockdownActive: boolean };
}

export class BrowserWindowController {
  public readonly win: BrowserWindow;
  public readonly windowId: number;
  public readonly isPrivateWindow: boolean;
  private activeProfile: ProfileRecord;
  private activeWorkspace: WorkspaceRecord;
  private readonly tabManager = new TabManager();
  private readonly viewHost: BrowserViewHost;
  private readonly privatePartition: string;
  private splitView: SplitViewState = {
    enabled: false,
    leftTabId: null,
    rightTabId: null,
    ratio: 0.5,
    focusedPane: 'left',
  };
  private readerArticle: ReaderArticle | null = null;
  private crashRecoveryAvailable = false;
  private pendingPermission: PermissionPrompt | null = null;
  private findState = { isOpen: false, query: '', activeMatchOrdinal: 0, matches: 0 };
  private isHtmlFullscreen = false;
  private ollamaStatus = { checked: false, available: false, models: [] as string[] };
  private persistTimer: NodeJS.Timeout | null = null;
  private sleepTimer: NodeJS.Timeout | null = null;
  private disposed = false;

  constructor(private readonly opts: WindowControllerOptions) {
    this.isPrivateWindow = opts.isPrivateWindow;
    const profiles = opts.db.listProfiles();
    this.activeProfile =
      (opts.initialProfileId && profiles.find((p) => p.id === opts.initialProfileId)) ||
      profiles.find((p) => p.isDefault) ||
      profiles[0]!;

    const workspaces = opts.db.listWorkspaces(this.activeProfile.id);
    const prevSession = !this.isPrivateWindow
      ? opts.db.loadBrowserSession(this.activeProfile.id)
      : null;

    this.activeWorkspace =
      (prevSession?.activeWorkspaceId &&
        workspaces.find((w) => w.id === prevSession.activeWorkspaceId)) ||
      workspaces[0]!;

    const initialSettings = opts.settingsStore.getForProfile(this.activeProfile.id);
    if (!this.isPrivateWindow && initialSettings.privacy.historyRetentionDays > 0) {
      opts.db.purgeOldHistory(
        this.activeProfile.id,
        initialSettings.privacy.historyRetentionDays
      );
    }

    const bounds = prevSession?.windowBounds;
    this.win = new BrowserWindow({
      width: bounds?.width || 1360,
      height: bounds?.height || 860,
      ...(typeof bounds?.x === 'number' && typeof bounds?.y === 'number'
        ? { x: bounds.x, y: bounds.y }
        : {}),
      minWidth: 840,
      minHeight: 560,
      show: false,
      backgroundColor: initialSettings.theme === 'light' ? '#f5f5f5' : '#111111',
      title: opts.isPrivateWindow ? 'verb. — Private' : `verb. — ${this.activeProfile.name}`,
      titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
      trafficLightPosition: process.platform === 'darwin' ? { x: 14, y: 12 } : undefined,
      webPreferences: {
        preload: opts.preloadPath,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
      },
    });

    this.windowId = this.win.id;
    this.privatePartition = buildPrivatePartitionId(this.windowId);

    this.viewHost = new BrowserViewHost(this.win, this.tabManager, opts.sessionManager, {
      onStateChanged: () => {
        this.schedulePersistSession();
        this.broadcastState();
      },
      onPopupUrl: (url, isPrivate) => {
        this.createTab({ url, isPrivate: isPrivate || this.isPrivateWindow, activate: true });
      },
      onVisitedUrl: (url, title, isPrivate) => {
        if (isPrivate || this.isPrivateWindow) return;
        const s = opts.settingsStore.getForProfile(this.activeProfile.id);
        opts.db.recordHistoryVisit(
          this.activeProfile.id,
          url,
          title,
          s.privacy.excludedDomains
        );
        opts.settingsStore.recordVisitForProfile(this.activeProfile.id, url, title, false);
        this.broadcastState();
      },
      onFindResult: (res) => {
        this.findState.activeMatchOrdinal = res.activeMatchOrdinal;
        this.findState.matches = res.matches;
        this.broadcastState();
      },
      onShortcutFromWebContents: (shortcut) => this.handleShortcutAction(shortcut),
      onPermissionPrompt: (prompt) => {
        this.pendingPermission = prompt;
        this.broadcastState();
      },
      onDownloadUpdate: (item, isPriv) => {
        if (!isPriv && !this.isPrivateWindow) {
          opts.db.upsertDownload(this.activeProfile.id, item);
        }
        this.broadcastState();
      },
      onFullscreenChanged: (isFullscreen) => {
        this.isHtmlFullscreen = isFullscreen;
        this.broadcastState();
      },
      onPaneFocused: (pane, tabId) => {
        if (this.splitView.enabled) {
          this.splitView.focusedPane = pane;
          this.tabManager.switchTab(tabId);
          this.broadcastState();
        }
      },
      getPersistedPermission: (origin, permission) => {
        if (this.isPrivateWindow) return null;
        const found = opts.db
          .listSitePermissions(this.activeProfile.id)
          .find((p) => p.origin === origin && p.permission === permission);
        return found?.decision ?? null;
      },
      savePersistedPermission: (origin, permission, decision) => {
        if (this.isPrivateWindow) return;
        opts.db.setSitePermission(this.activeProfile.id, origin, permission, decision);
      },
      getDownloadOptions: () => {
        const s = opts.settingsStore.getForProfile(this.activeProfile.id);
        return {
          downloadDirectory: s.privacy.downloadDirectory,
          askBeforeDownload: s.privacy.askBeforeDownload,
        };
      },
      isTrackingProtectionEnabled: () => {
        return opts.settingsStore.getForProfile(this.activeProfile.id).privacy
          .trackingProtectionEnabled;
      },
      onRetryDownloadUrl: (url) => {
        this.createTab({ url, isPrivate: this.isPrivateWindow, activate: true });
      },
      onLensAction: (tabId, action, selectedText, targetLanguage) => {
        if (action === 'copy') {
          clipboard.writeText(selectedText);
          return;
        }
        void this.opts.onLensInvoke?.(this, tabId, action, selectedText, targetLanguage);
      },
      onTabNavigated: (tabId, url) => {
        this.opts.onTabNavigated?.(this, tabId, url);
      },
    });

    this.win.on('page-title-updated', (event) => {
      event.preventDefault();
      this.syncWindowTitle();
    });

    this.win.on('move', () => this.schedulePersistSession());
    this.win.on('resize', () => this.schedulePersistSession());
    this.win.on('enter-full-screen', () => this.broadcastState());
    this.win.on('leave-full-screen', () => {
      this.isHtmlFullscreen = false;
      this.broadcastState();
    });

    this.win.on('close', () => {
      if (!this.isPrivateWindow) {
        this.persistSessionNow(true);
      }
    });

    this.win.on('closed', () => {
      this.dispose();
      opts.onClosed(this.windowId);
    });

    this.win.once('ready-to-show', () => {
      this.win.show();
    });

    this.win.webContents.once('did-finish-load', () => {
      this.initializeStartupTabs(prevSession?.shutdownClean ?? true);
      void this.probeLocalOllamaAsync();
    });

    this.sleepTimer = setInterval(() => this.runTabSleepPass(), 60_000);

    if (opts.rendererDevUrl) {
      void this.win.loadURL(opts.rendererDevUrl);
    } else {
      void this.win.loadFile(opts.rendererHtmlPath);
    }
  }

  private syncWindowTitle(): void {
    if (this.win.isDestroyed()) return;
    this.win.setTitle(
      this.isPrivateWindow ? 'verb. — Private' : `verb. — ${this.activeProfile.name}`
    );
  }

  private initializeStartupTabs(wasCleanShutdown: boolean): void {
    const settings = this.opts.settingsStore.getForProfile(this.activeProfile.id);
    if (this.opts.initialUrl) {
      this.createTab({ url: this.opts.initialUrl, isPrivate: this.isPrivateWindow });
      return;
    }

    if (this.isPrivateWindow) {
      this.createTab({ url: VERB_NEWTAB_URL, isPrivate: true });
      return;
    }

    const savedWs = this.opts.db.loadWorkspaceState(
      this.activeProfile.id,
      this.activeWorkspace.id
    );
    const hasSavedTabs = savedWs.tabs.length > 0;

    if (!wasCleanShutdown && hasSavedTabs) {
      // Unclean shutdown detected: surface explicit crash recovery banner on New Tab rather than blindly executing POSTs.
      this.crashRecoveryAvailable = true;
      this.createTab({ url: VERB_NEWTAB_URL, isPrivate: false });
      this.opts.db.saveBrowserSession({
        profileId: this.activeProfile.id,
        windowBounds: this.win.getBounds(),
        activeWorkspaceId: this.activeWorkspace.id,
        splitState: null,
        shutdownClean: false,
      });
      this.broadcastState();
      return;
    }

    if (settings.privacy.startupBehavior === 'restore' && hasSavedTabs) {
      this.restoreWorkspaceFromDb(this.activeWorkspace.id, true);
    } else if (
      settings.privacy.startupBehavior === 'urls' &&
      settings.privacy.startupUrls.length > 0
    ) {
      for (const u of settings.privacy.startupUrls) {
        this.createTab({ url: u, isPrivate: false });
      }
    } else {
      this.createTab({ url: VERB_NEWTAB_URL, isPrivate: false });
    }

    // Mark session active (unclean until graceful close).
    this.persistSessionNow(false);
  }

  private restoreWorkspaceFromDb(workspaceId: string, lazyBackgroundTabs: boolean): void {
    const saved = this.opts.db.loadWorkspaceState(this.activeProfile.id, workspaceId);
    if (saved.tabs.length === 0) {
      this.createTab({ url: VERB_NEWTAB_URL, isPrivate: false });
      return;
    }

    const groupIdMap = new Map<string, string>();
    for (const g of saved.groups) {
      const created = this.tabManager.createGroup(g.title, g.color, undefined, g.id);
      if (g.collapsed) this.tabManager.toggleGroupCollapsed(created.id);
      groupIdMap.set(g.id, created.id);
    }

    let activeCreatedId: string | null = null;
    for (const st of saved.tabs) {
      const activate = st.isActive;
      const shouldLazySuspend = lazyBackgroundTabs && !activate && !st.pinned && st.url !== VERB_NEWTAB_URL;
      const snap = this.tabManager.createTab({
        url: st.url,
        title: st.title,
        faviconUrl: st.faviconUrl,
        pinned: st.pinned,
        groupId: st.groupId ? (groupIdMap.get(st.groupId) ?? null) : null,
        zoomFactor: st.zoomFactor,
        suspended: shouldLazySuspend,
        activate,
      });
      if (activate) activeCreatedId = snap.id;
      if (!shouldLazySuspend) {
        this.viewHost.createViewForTab(snap.id, this.getPartition(false), st.url);
      }
    }

    if (!activeCreatedId) {
      const first = this.tabManager.listTabs()[0];
      if (first) {
        this.switchTab(first.id);
        return;
      }
    } else {
      this.viewHost.wakeTabIfSuspended(activeCreatedId, this.getPartition(false));
    }
    this.viewHost.layoutActiveView();
    this.broadcastState();
  }

  restoreLastSession(): boolean {
    if (this.isPrivateWindow) return false;
    const saved = this.opts.db.loadWorkspaceState(
      this.activeProfile.id,
      this.activeWorkspace.id
    );
    if (saved.tabs.length === 0) {
      this.crashRecoveryAvailable = false;
      this.broadcastState();
      return false;
    }
    this.tabManager.disposeAll();
    this.crashRecoveryAvailable = false;
    this.restoreWorkspaceFromDb(this.activeWorkspace.id, true);
    this.persistSessionNow(false);
    return true;
  }

  dismissCrashRecovery(): void {
    this.crashRecoveryAvailable = false;
    this.persistSessionNow(false);
    this.broadcastState();
  }

  private runTabSleepPass(): void {
    const settings = this.opts.settingsStore.getForProfile(this.activeProfile.id);
    const mins = settings.privacy.tabSleepMinutes;
    if (mins <= 0) return;

    const protectedIds = new Set<string>();
    if (this.splitView.enabled) {
      if (this.splitView.leftTabId) protectedIds.add(this.splitView.leftTabId);
      if (this.splitView.rightTabId) protectedIds.add(this.splitView.rightTabId);
    }

    const suspended = this.tabManager.suspendEligibleIdleTabs({
      maxIdleMs: mins * 60_000,
      protectedTabIds: protectedIds,
      activeDownloadOrigins: this.opts.sessionManager.getActiveDownloadOrigins(),
    });
    if (suspended.length > 0) {
      this.broadcastState();
    }
  }

  private schedulePersistSession(): void {
    if (this.disposed || this.isPrivateWindow) return;
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.persistSessionNow(false);
    }, 1200);
  }

  private persistSessionNow(shutdownClean: boolean): void {
    if (this.disposed || this.isPrivateWindow || this.win.isDestroyed()) return;
    if (this.crashRecoveryAvailable && !shutdownClean) {
      // Do not overwrite un-restored crash state until user restores or dismisses recovery.
      return;
    }
    this.opts.db.saveWorkspaceState(
      this.activeProfile.id,
      this.activeWorkspace.id,
      this.tabManager.listTabs(),
      this.tabManager.listGroups(),
      this.tabManager.getActiveTabId()
    );
    this.opts.db.saveBrowserSession({
      profileId: this.activeProfile.id,
      windowBounds: this.win.getBounds(),
      activeWorkspaceId: this.activeWorkspace.id,
      splitState: this.splitView.enabled ? this.splitView : null,
      shutdownClean,
    });
  }

  public getActiveProfileId(): string {
    return this.activeProfile.id;
  }

  private getPartition(isPrivate: boolean): string {
    return isPrivate || this.isPrivateWindow ? this.privatePartition : this.activeProfile.partition;
  }

  private getSecureStorageReport(): SecureStorageReport {
    try {
      return evaluateSecureStorageBackend({
        isEncryptionAvailable: safeStorage.isEncryptionAvailable(),
        backend:
          typeof safeStorage.getSelectedStorageBackend === 'function'
            ? safeStorage.getSelectedStorageBackend()
            : 'os-default',
        platform: process.platform,
      });
    } catch {
      return evaluateSecureStorageBackend({
        isEncryptionAvailable: false,
        backend: 'unavailable',
        platform: process.platform,
      });
    }
  }

  private async probeLocalOllamaAsync(): Promise<void> {
    if (process.env.VERB_DISABLE_OLLAMA_PROBE === '1') {
      this.ollamaStatus = { checked: true, available: false, models: [] };
      this.broadcastState();
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      const res = await fetch('http://127.0.0.1:11434/api/tags', { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { models?: Array<{ name?: string }> };
      const models = Array.isArray(json.models)
        ? json.models.map((m) => String(m.name || '')).filter(Boolean)
        : [];
      this.ollamaStatus = { checked: true, available: true, models };
    } catch {
      this.ollamaStatus = { checked: true, available: false, models: [] };
    } finally {
      clearTimeout(timer);
      this.broadcastState();
    }
  }

  getState(): BrowserWindowState {
    const profileId = this.activeProfile.id;
    const settings = this.opts.settingsStore.getForProfile(profileId);
    const profiles = this.opts.db.listProfiles();
    const workspaces = this.opts.db.listWorkspaces(profileId);
    const refreshedWs =
      workspaces.find((w) => w.id === this.activeWorkspace.id) ?? workspaces[0]!;
    this.activeWorkspace = refreshedWs;

    const guard = this.opts.onGetGuardState?.() ?? { safeMode: false, lockdownActive: false };

    return {
      windowId: this.windowId,
      isPrivateWindow: this.isPrivateWindow,
      isFullscreen: this.isHtmlFullscreen || this.win.isFullScreen(),
      safeMode: guard.safeMode,
      lockdownActive: guard.lockdownActive,
      activeProfile: this.activeProfile,
      profiles,
      activeWorkspace: refreshedWs,
      workspaces,
      activeTabId: this.tabManager.getActiveTabId(),
      tabs: this.tabManager.listTabs(),
      groups: this.tabManager.listGroups(),
      splitView: { ...this.splitView },
      readerArticle: this.readerArticle,
      bookmarks: this.opts.db.listBookmarks(profileId),
      bookmarkFolders: this.opts.db.listBookmarkFolders(profileId),
      canReopenClosedTab: this.tabManager.canReopenClosedTab(),
      pendingPermission: this.pendingPermission,
      downloads: this.mergeDownloads(profileId),
      settings,
      crashRecoveryAvailable: this.crashRecoveryAvailable,
      findState: { ...this.findState },
      secureStorage: this.getSecureStorageReport(),
      ollamaStatus: { ...this.ollamaStatus },
    };
  }

  private mergeDownloads(profileId: string) {
    const live = this.opts.sessionManager.listDownloads(this.isPrivateWindow);
    if (this.isPrivateWindow) return live;
    const dbItems = this.opts.db.listDownloads(profileId);
    const seen = new Set(live.map((d) => d.id));
    return [...live, ...dbItems.filter((d) => !seen.has(d.id))].slice(0, 100);
  }

  broadcastState(): void {
    if (this.disposed || this.win.isDestroyed() || this.win.webContents.isDestroyed()) return;
    this.win.webContents.send('verb:state', this.getState());
  }

  createTab(options: {
    url?: string;
    isPrivate?: boolean;
    pinned?: boolean;
    groupId?: string | null;
    activate?: boolean;
  } = {}): string {
    const isPrivate = Boolean(options.isPrivate || this.isPrivateWindow);
    let url = VERB_NEWTAB_URL;
    if (options.url) {
      const valid = validateWebUrl(options.url);
      if (valid.ok && valid.url) url = valid.url;
    }

    const snap = this.tabManager.createTab({
      url,
      isPrivate,
      pinned: options.pinned,
      groupId: options.groupId,
      activate: options.activate,
    });

    this.viewHost.createViewForTab(snap.id, this.getPartition(isPrivate), url);
    if (options.activate !== false) {
      this.closeReaderMode();
    }
    this.schedulePersistSession();
    this.broadcastState();
    return snap.id;
  }

  switchTab(tabId: string): boolean {
    const ok = this.tabManager.switchTab(tabId);
    if (ok) {
      const tab = this.tabManager.getTab(tabId);
      this.viewHost.wakeTabIfSuspended(tabId, this.getPartition(Boolean(tab?.isPrivate)));
      if (this.splitView.enabled) {
        if (this.splitView.focusedPane === 'left' && tabId !== this.splitView.rightTabId) {
          this.splitView.leftTabId = tabId;
        } else if (this.splitView.focusedPane === 'right' && tabId !== this.splitView.leftTabId) {
          this.splitView.rightTabId = tabId;
        }
        this.viewHost.setSplitView(this.splitView);
      }
      this.closeReaderMode();
      this.viewHost.layoutActiveView();
      this.schedulePersistSession();
      this.broadcastState();
    }
    return ok;
  }

  closeTab(tabId: string): void {
    if (this.splitView.enabled) {
      if (this.splitView.leftTabId === tabId || this.splitView.rightTabId === tabId) {
        this.splitView = {
          enabled: false,
          leftTabId: null,
          rightTabId: null,
          ratio: 0.5,
          focusedPane: 'left',
        };
        this.viewHost.setSplitView(this.splitView);
      }
    }

    const { closed } = this.tabManager.closeTab(tabId);
    if (!closed) return;
    this.opts.onTabClosed?.(this.activeProfile.id, tabId);
    if (this.tabManager.listTabs().length === 0) {
      this.createTab({ url: VERB_NEWTAB_URL, isPrivate: this.isPrivateWindow });
      return;
    }
    const nextActive = this.tabManager.getActiveTabId();
    if (nextActive) {
      const t = this.tabManager.getTab(nextActive);
      this.viewHost.wakeTabIfSuspended(nextActive, this.getPartition(Boolean(t?.isPrivate)));
    }
    this.viewHost.layoutActiveView();
    this.schedulePersistSession();
    this.broadcastState();
  }

  duplicateTab(tabId: string): string | null {
    const tab = this.tabManager.getTab(tabId);
    if (!tab) return null;
    return this.createTab({
      url: tab.url,
      isPrivate: tab.isPrivate,
      groupId: tab.groupId,
      activate: true,
    });
  }

  reopenClosedTab(): string | null {
    const entry = this.tabManager.popClosedTab();
    if (!entry) return null;
    return this.createTab({
      url: entry.url,
      isPrivate: this.isPrivateWindow,
      pinned: entry.pinned,
      groupId: entry.groupId,
      activate: true,
    });
  }

  togglePinTab(tabId: string): void {
    this.tabManager.togglePin(tabId);
    this.schedulePersistSession();
    this.broadcastState();
  }

  reorderTab(tabId: string, targetIndex: number): void {
    this.tabManager.reorderTab(tabId, targetIndex);
    this.schedulePersistSession();
    this.broadcastState();
  }

  createGroup(title: string, color: TabGroupColor, tabId?: string): void {
    this.tabManager.createGroup(title, color, tabId);
    this.schedulePersistSession();
    this.broadcastState();
  }

  assignGroup(tabId: string, groupId: string | null): void {
    this.tabManager.assignTabToGroup(tabId, groupId);
    this.schedulePersistSession();
    this.broadcastState();
  }

  toggleGroupCollapsed(groupId: string): void {
    this.tabManager.toggleGroupCollapsed(groupId);
    this.schedulePersistSession();
    this.broadcastState();
  }

  // ==================== PROFILES & WORKSPACES ====================

  switchProfile(profileId: string): { ok: boolean; reason?: string } {
    if (this.isPrivateWindow) {
      return { ok: false, reason: 'Cannot switch persistent profiles inside a Private Window.' };
    }
    const target = this.opts.db.getProfile(profileId);
    if (!target) return { ok: false, reason: 'Profile not found.' };
    if (target.id === this.activeProfile.id) return { ok: true };

    this.persistSessionNow(true);
    this.closeReaderMode();
    this.closeSplitView();
    this.tabManager.disposeAll();
    this.opts.onProfileChanged?.(target.id, this);

    this.activeProfile = target;
    const workspaces = this.opts.db.listWorkspaces(target.id);
    const savedSess = this.opts.db.loadBrowserSession(target.id);
    this.activeWorkspace =
      (savedSess?.activeWorkspaceId &&
        workspaces.find((w) => w.id === savedSess.activeWorkspaceId)) ||
      workspaces[0]!;

    this.syncWindowTitle();
    this.restoreWorkspaceFromDb(this.activeWorkspace.id, true);
    this.persistSessionNow(false);
    this.broadcastState();
    return { ok: true };
  }

  switchWorkspace(workspaceId: string): { ok: boolean; reason?: string } {
    if (this.isPrivateWindow) {
      return { ok: false, reason: 'Workspaces are not persisted inside Private Windows.' };
    }
    const target = this.opts.db
      .listWorkspaces(this.activeProfile.id)
      .find((w) => w.id === workspaceId);
    if (!target) return { ok: false, reason: 'Workspace not found.' };
    if (target.id === this.activeWorkspace.id) return { ok: true };

    this.opts.db.saveWorkspaceState(
      this.activeProfile.id,
      this.activeWorkspace.id,
      this.tabManager.listTabs(),
      this.tabManager.listGroups(),
      this.tabManager.getActiveTabId()
    );
    this.closeReaderMode();
    this.closeSplitView();
    this.tabManager.disposeAll();

    this.activeWorkspace = target;
    this.restoreWorkspaceFromDb(target.id, true);
    this.persistSessionNow(false);
    this.broadcastState();
    return { ok: true };
  }

  moveTabToWorkspace(tabId: string, targetWorkspaceId: string): boolean {
    if (this.isPrivateWindow || targetWorkspaceId === this.activeWorkspace.id) return false;
    const tab = this.tabManager.getTab(tabId);
    if (!tab) return false;

    const existing = this.opts.db.loadWorkspaceState(this.activeProfile.id, targetWorkspaceId);
    existing.tabs.push({
      id: `moved-${Date.now()}`,
      url: tab.url,
      title: tab.title,
      faviconUrl: tab.faviconUrl,
      pinned: tab.isPinned,
      groupId: null,
      position: existing.tabs.length,
      zoomFactor: tab.zoomFactor,
      isActive: existing.tabs.length === 0,
    });
    this.opts.db.saveWorkspaceState(this.activeProfile.id, targetWorkspaceId, existing.tabs, existing.groups);
    this.closeTab(tabId);
    return true;
  }

  // ==================== SPLIT VIEW ====================

  openSplitView(options: { rightTabId?: string; rightUrl?: string } = {}): void {
    this.closeReaderMode();
    let leftTabId = this.tabManager.getActiveTabId();
    if (!leftTabId) {
      leftTabId = this.createTab({ url: VERB_NEWTAB_URL, isPrivate: this.isPrivateWindow });
    }

    let rightTabId = options.rightTabId ?? null;
    if (!rightTabId || rightTabId === leftTabId || !this.tabManager.getTab(rightTabId)) {
      const candidate = this.tabManager.listTabs().find((t) => t.id !== leftTabId && !t.isSuspended);
      if (candidate && !options.rightUrl) {
        rightTabId = candidate.id;
      } else {
        rightTabId = this.createTab({
          url: options.rightUrl || VERB_NEWTAB_URL,
          isPrivate: this.isPrivateWindow,
          activate: false,
        });
      }
    }

    this.viewHost.wakeTabIfSuspended(leftTabId, this.getPartition(this.isPrivateWindow));
    this.viewHost.wakeTabIfSuspended(rightTabId, this.getPartition(this.isPrivateWindow));

    this.splitView = {
      enabled: true,
      leftTabId,
      rightTabId,
      ratio: this.splitView.ratio || 0.5,
      focusedPane: 'left',
    };
    this.viewHost.setSplitView(this.splitView);
    this.schedulePersistSession();
    this.broadcastState();
  }

  closeSplitView(): void {
    if (!this.splitView.enabled) return;
    this.splitView = {
      enabled: false,
      leftTabId: null,
      rightTabId: null,
      ratio: 0.5,
      focusedPane: 'left',
    };
    this.viewHost.setSplitView(this.splitView);
    this.schedulePersistSession();
    this.broadcastState();
  }

  swapSplitPanes(): void {
    if (!this.splitView.enabled) return;
    const prevLeft = this.splitView.leftTabId;
    this.splitView.leftTabId = this.splitView.rightTabId;
    this.splitView.rightTabId = prevLeft;
    this.splitView.focusedPane = this.splitView.focusedPane === 'left' ? 'right' : 'left';
    this.viewHost.setSplitView(this.splitView);
    this.broadcastState();
  }

  setSplitRatio(ratio: number): void {
    this.splitView.ratio = Math.max(0.2, Math.min(0.8, ratio));
    this.viewHost.setSplitView(this.splitView);
    this.broadcastState();
  }

  focusSplitPane(pane: 'left' | 'right'): void {
    if (!this.splitView.enabled) return;
    this.splitView.focusedPane = pane;
    const targetTabId = pane === 'left' ? this.splitView.leftTabId : this.splitView.rightTabId;
    if (targetTabId) {
      this.tabManager.switchTab(targetTabId);
    }
    this.broadcastState();
  }

  assignTabToSplitPane(pane: 'left' | 'right', tabId: string): void {
    const tab = this.tabManager.getTab(tabId);
    if (!tab) return;
    this.viewHost.wakeTabIfSuspended(tabId, this.getPartition(tab.isPrivate));
    if (!this.splitView.enabled) {
      this.openSplitView({ rightTabId: tabId });
      return;
    }
    if (pane === 'left' && tabId !== this.splitView.rightTabId) {
      this.splitView.leftTabId = tabId;
    } else if (pane === 'right' && tabId !== this.splitView.leftTabId) {
      this.splitView.rightTabId = tabId;
    }
    this.viewHost.setSplitView(this.splitView);
    this.broadcastState();
  }

  // ==================== READER MODE ====================

  async openReaderMode(): Promise<ReaderArticle> {
    const activeId = this.tabManager.getActiveTabId();
    if (!activeId) {
      const unavailable: ReaderArticle = {
        available: false,
        url: VERB_NEWTAB_URL,
        title: 'Reader Mode Unavailable',
        byline: null,
        publishedTime: null,
        siteName: null,
        excerpt: null,
        contentHtml: '',
        scrollRatio: 0,
        reason: 'No active webpage tab.',
      };
      this.readerArticle = unavailable;
      this.broadcastState();
      return unavailable;
    }

    const captured = await this.viewHost.captureHtmlForReader(activeId);
    if (!captured) {
      const unavailable: ReaderArticle = {
        available: false,
        url: this.tabManager.getTab(activeId)?.url || VERB_NEWTAB_URL,
        title: 'Reader Mode Unavailable',
        byline: null,
        publishedTime: null,
        siteName: null,
        excerpt: null,
        contentHtml: '',
        scrollRatio: 0,
        reason: 'Reader mode requires a loaded http/https webpage.',
      };
      this.readerArticle = unavailable;
      this.broadcastState();
      return unavailable;
    }

    const scrollRatio = this.isPrivateWindow
      ? 0
      : this.opts.db.getReaderScroll(this.activeProfile.id, captured.url);
    const article = extractAndSanitizeReaderArticle({
      html: captured.html,
      url: captured.url,
      scrollRatio,
    });
    this.readerArticle = article;
    this.viewHost.setReaderActive(article.available);
    this.broadcastState();
    return article;
  }

  closeReaderMode(): void {
    if (!this.readerArticle) return;
    this.readerArticle = null;
    this.viewHost.setReaderActive(false);
    this.broadcastState();
  }

  saveReaderScroll(url: string, scrollRatio: number): void {
    if (this.isPrivateWindow) return;
    this.opts.db.upsertReaderScroll(this.activeProfile.id, url, scrollRatio);
  }

  // ==================== INTENT & COMMANDS ====================

  async submitIntent(
    rawInput: string,
    targetTabId?: string,
    mode?: 'auto' | 'navigate' | 'search' | 'ask' | 'act'
  ): Promise<{ kind: string; message?: string; openPanel?: ActivePanelId; openSidebar?: boolean }> {
    const tabId = targetTabId || this.tabManager.getActiveTabId();
    const settings = this.opts.settingsStore.getForProfile(this.activeProfile.id);
    const result = classifyIntent(rawInput, settings.searchEngine, mode ?? 'auto');

    if (result.kind === 'url') {
      this.closeReaderMode();
      if (tabId) {
        this.viewHost.wakeTabIfSuspended(tabId, this.getPartition(this.isPrivateWindow));
        await this.viewHost.navigateTab(tabId, result.normalizedUrl);
      } else {
        this.createTab({ url: result.normalizedUrl });
      }
      return { kind: 'url', message: result.label };
    }

    if (result.kind === 'search') {
      this.closeReaderMode();
      if (tabId) {
        this.viewHost.wakeTabIfSuspended(tabId, this.getPartition(this.isPrivateWindow));
        await this.viewHost.navigateTab(tabId, result.searchUrl);
      } else {
        this.createTab({ url: result.searchUrl });
      }
      return { kind: 'search', message: result.label };
    }

    if (result.kind === 'command') {
      return await this.executeDeterministicCommand(result.command, result.targetName);
    }

    if (result.kind === 'ask') {
      if (this.opts.onGetGuardState?.().safeMode) {
        return {
          kind: 'act_unavailable',
          message: 'Safe Mode is enabled: AI queries are disabled while normal browsing remains active.',
        };
      }
      if (this.opts.onAskIntent) {
        await this.opts.onAskIntent(this, result, tabId);
      }
      return { kind: 'ask', message: 'Sent to Verb Intelligence', openSidebar: true };
    }

    if (result.kind === 'act') {
      if (this.isPrivateWindow) {
        return {
          kind: 'act_unavailable',
          message: 'Verb Autopilot is disabled in Private Windows to protect session boundaries.',
        };
      }
      const guard = this.opts.onGetGuardState?.();
      if (guard?.safeMode) {
        return {
          kind: 'act_unavailable',
          message: 'Safe Mode is enabled: Verb Autopilot is disabled.',
        };
      }
      if (guard?.lockdownActive) {
        return {
          kind: 'act_unavailable',
          message: 'Verb Lockdown is active: clear lockdown in Verb Guard before running Autopilot.',
        };
      }
      if (this.opts.onActIntent) {
        await this.opts.onActIntent(this, result);
      }
      return { kind: 'act', message: 'Started in Verb Autopilot', openSidebar: true };
    }

    if (result.kind === 'act_unavailable') {
      return { kind: 'act_unavailable', message: result.reason };
    }

    return { kind: 'unsupported_ai', message: result.reason };
  }

  async executeDeterministicCommand(
    command: DeterministicCommandType,
    targetName?: string
  ): Promise<{ kind: string; message?: string; openPanel?: ActivePanelId }> {
    const activeId = this.tabManager.getActiveTabId();
    switch (command) {
      case 'new_tab':
        this.createTab({ url: VERB_NEWTAB_URL, isPrivate: this.isPrivateWindow });
        break;
      case 'close_tab':
        if (activeId) this.closeTab(activeId);
        break;
      case 'close_other_tabs':
        if (activeId) {
          this.tabManager.closeOtherTabs(activeId);
          this.viewHost.layoutActiveView();
          this.broadcastState();
        }
        break;
      case 'reopen_closed_tab':
        this.reopenClosedTab();
        break;
      case 'next_tab':
        this.tabManager.switchRelative(1);
        if (this.tabManager.getActiveTabId()) {
          this.viewHost.wakeTabIfSuspended(
            this.tabManager.getActiveTabId()!,
            this.getPartition(this.isPrivateWindow)
          );
        }
        this.viewHost.layoutActiveView();
        this.broadcastState();
        break;
      case 'prev_tab':
        this.tabManager.switchRelative(-1);
        if (this.tabManager.getActiveTabId()) {
          this.viewHost.wakeTabIfSuspended(
            this.tabManager.getActiveTabId()!,
            this.getPartition(this.isPrivateWindow)
          );
        }
        this.viewHost.layoutActiveView();
        this.broadcastState();
        break;
      case 'go_back':
        if (activeId) this.viewHost.goBack(activeId);
        break;
      case 'go_forward':
        if (activeId) this.viewHost.goForward(activeId);
        break;
      case 'reload_page':
        if (activeId) this.viewHost.reload(activeId);
        break;
      case 'stop_loading':
        if (activeId) this.viewHost.stop(activeId);
        break;
      case 'enable_dark_mode':
        this.opts.settingsStore.updateForProfile(this.activeProfile.id, { theme: 'dark' });
        this.broadcastState();
        break;
      case 'enable_light_mode':
        this.opts.settingsStore.updateForProfile(this.activeProfile.id, { theme: 'light' });
        this.broadcastState();
        break;
      case 'open_private_window':
        this.opts.onOpenPrivateWindow();
        break;
      case 'zoom_in':
        if (activeId) this.viewHost.setZoom(activeId, 'in');
        break;
      case 'zoom_out':
        if (activeId) this.viewHost.setZoom(activeId, 'out');
        break;
      case 'zoom_reset':
        if (activeId) this.viewHost.setZoom(activeId, 'reset');
        break;
      case 'toggle_vertical_tabs':
        this.opts.settingsStore.updateForProfile(this.activeProfile.id, { tabLayout: 'vertical' });
        this.broadcastState();
        break;
      case 'toggle_horizontal_tabs':
        this.opts.settingsStore.updateForProfile(this.activeProfile.id, { tabLayout: 'horizontal' });
        this.broadcastState();
        break;
      case 'toggle_pin_tab':
        if (activeId) this.togglePinTab(activeId);
        break;
      case 'duplicate_tab':
        if (activeId) this.duplicateTab(activeId);
        break;
      case 'toggle_fullscreen':
        this.win.setFullScreen(!this.win.isFullScreen());
        this.broadcastState();
        break;
      case 'focus_find':
        this.findState.isOpen = true;
        this.broadcastState();
        this.win.webContents.send('verb:ui-focus', 'find');
        break;
      case 'show_history':
        this.win.webContents.send('verb:ui-panel', 'history');
        return { kind: 'command', message: 'Opened History', openPanel: 'history' };
      case 'open_bookmarks':
        this.win.webContents.send('verb:ui-panel', 'bookmarks');
        return { kind: 'command', message: 'Opened Bookmarks', openPanel: 'bookmarks' };
      case 'bookmark_page': {
        const cur = activeId ? this.tabManager.getTab(activeId) : null;
        if (!cur || cur.url === VERB_NEWTAB_URL) {
          return { kind: 'unsupported_ai', message: 'Open an http/https webpage to bookmark it.' };
        }
        const existing = this.opts.db.findBookmarkByUrl(this.activeProfile.id, cur.url);
        if (existing) {
          return { kind: 'command', message: `Already bookmarked: ${existing.title}` };
        }
        this.opts.db.createBookmark(this.activeProfile.id, {
          title: cur.title || cur.url,
          url: cur.url,
          faviconUrl: cur.faviconUrl,
        });
        this.broadcastState();
        return { kind: 'command', message: `Bookmarked "${cur.title}"` };
      }
      case 'show_downloads':
        this.win.webContents.send('verb:ui-panel', 'downloads');
        return { kind: 'command', message: 'Opened Downloads', openPanel: 'downloads' };
      case 'switch_workspace': {
        const spaces = this.opts.db.listWorkspaces(this.activeProfile.id);
        const resolved = resolveNamedEntity(spaces, targetName || '');
        if (!resolved.match) {
          return { kind: 'unsupported_ai', message: resolved.error };
        }
        this.switchWorkspace(resolved.match.id);
        return { kind: 'command', message: `Switched to ${resolved.match.name} workspace` };
      }
      case 'create_workspace': {
        if (!targetName) {
          this.win.webContents.send('verb:ui-panel', 'spaces');
          return { kind: 'command', message: 'Opened Workspaces manager', openPanel: 'spaces' };
        }
        const created = this.opts.db.createWorkspace(this.activeProfile.id, {
          name: targetName,
          color: '#A3E635',
          icon: 'layers',
        });
        this.switchWorkspace(created.id);
        return { kind: 'command', message: `Created workspace "${created.name}"` };
      }
      case 'switch_profile': {
        const profiles = this.opts.db.listProfiles();
        const resolved = resolveNamedEntity(profiles, targetName || '');
        if (!resolved.match) {
          return { kind: 'unsupported_ai', message: resolved.error };
        }
        const res = this.switchProfile(resolved.match.id);
        if (!res.ok) return { kind: 'unsupported_ai', message: res.reason };
        return { kind: 'command', message: `Switched to ${resolved.match.name} profile` };
      }
      case 'open_reader_mode': {
        const article = await this.openReaderMode();
        return {
          kind: article.available ? 'command' : 'unsupported_ai',
          message: article.available ? 'Opened Reader Mode' : article.reason,
        };
      }
      case 'close_reader_mode':
        this.closeReaderMode();
        return { kind: 'command', message: 'Closed Reader Mode' };
      case 'split_window':
        this.openSplitView();
        return { kind: 'command', message: 'Opened Split View' };
      case 'close_split':
        this.closeSplitView();
        return { kind: 'command', message: 'Closed Split View' };
      case 'restore_session': {
        const restored = this.restoreLastSession();
        return {
          kind: restored ? 'command' : 'unsupported_ai',
          message: restored ? 'Restored previous session' : 'No saved session found to restore.',
        };
      }
      case 'open_privacy_settings':
        this.win.webContents.send('verb:ui-panel', 'privacy');
        return { kind: 'command', message: 'Opened Privacy Center', openPanel: 'privacy' };
      case 'open_pulse':
        this.win.webContents.send('verb:ui-panel', 'pulse');
        return { kind: 'command', message: 'Opened Verb Pulse', openPanel: 'pulse' };
      case 'toggle_intelligence':
        this.win.webContents.send('verb:ui-focus', 'intelligence-toggle');
        return { kind: 'command', message: 'Toggled Verb Intelligence' };
      case 'toggle_autopilot':
        this.win.webContents.send('verb:ui-focus', 'autopilot-toggle');
        return { kind: 'command', message: 'Toggled Verb Autopilot' };
    }
    return { kind: 'command' };
  }

  private handleShortcutAction(shortcut: string): void {
    if (shortcut === 'focus_address_bar') {
      this.win.webContents.send('verb:ui-focus', 'intent');
      return;
    }
    if (shortcut === 'command_palette') {
      this.win.webContents.send('verb:ui-focus', 'palette');
      return;
    }
    if (shortcut === 'toggle_intelligence') {
      this.win.webContents.send('verb:ui-focus', 'intelligence-toggle');
      return;
    }
    if (shortcut === 'toggle_autopilot') {
      this.win.webContents.send('verb:ui-focus', 'autopilot-toggle');
      return;
    }
    if (shortcut === 'lens_selection') {
      const activeId = this.tabManager.getActiveTabId();
      if (activeId) {
        void this.viewHost.extractSelectedText(activeId).then((sel) => {
          if (sel.trim() && this.opts.onLensInvoke) {
            void this.opts.onLensInvoke(this, activeId, 'explain', sel.trim());
          } else {
            this.win.webContents.send('verb:ui-focus', 'intelligence-open');
          }
        });
      }
      return;
    }
    if (shortcut.startsWith('switch_tab_index:')) {
      const idx = Number(shortcut.split(':')[1]) - 1;
      const list = this.tabManager.listTabs();
      const target = idx === 8 ? list[list.length - 1] : list[idx];
      if (target) this.switchTab(target.id);
      return;
    }
    void this.executeDeterministicCommand(shortcut as DeterministicCommandType);
  }

  goBack(): void {
    const activeId = this.tabManager.getActiveTabId();
    if (activeId) this.viewHost.goBack(activeId);
  }

  goForward(): void {
    const activeId = this.tabManager.getActiveTabId();
    if (activeId) this.viewHost.goForward(activeId);
  }

  reload(): void {
    const activeId = this.tabManager.getActiveTabId();
    if (activeId) this.viewHost.reload(activeId);
  }

  stopLoading(): void {
    const activeId = this.tabManager.getActiveTabId();
    if (activeId) this.viewHost.stop(activeId);
  }

  setZoom(direction: 'in' | 'out' | 'reset'): number {
    const activeId = this.tabManager.getActiveTabId();
    return activeId ? this.viewHost.setZoom(activeId, direction) : 1;
  }

  findInPage(query: string, forward = true, findNext = false): void {
    const activeId = this.tabManager.getActiveTabId();
    this.findState.query = query;
    this.findState.isOpen = true;
    if (!query.trim()) {
      this.findState.activeMatchOrdinal = 0;
      this.findState.matches = 0;
    }
    if (activeId) this.viewHost.findInPage(activeId, query, forward, findNext);
    this.broadcastState();
  }

  closeFind(): void {
    const activeId = this.tabManager.getActiveTabId();
    this.findState = { isOpen: false, query: '', activeMatchOrdinal: 0, matches: 0 };
    if (activeId) this.viewHost.stopFindInPage(activeId);
    this.broadcastState();
  }

  resolvePermission(promptId: string, allow: boolean): boolean {
    const ok = this.opts.sessionManager.resolvePermissionPrompt(promptId, allow);
    if (this.pendingPermission?.id === promptId) {
      this.pendingPermission = null;
    }
    this.broadcastState();
    return ok;
  }

  setLayoutInsets(insets: OverlayLayoutInsets): void {
    this.viewHost.setLayoutInsets(insets);
  }

  updateSettings(patch: Record<string, unknown>): void {
    this.opts.settingsStore.updateForProfile(this.activeProfile.id, patch);
    this.broadcastState();
  }

  listTabs(): TabSnapshot[] {
    return this.tabManager.listTabs();
  }

  async extractTabContextSnapshot(tabId: string): Promise<{
    title: string;
    url: string;
    excerpt: string;
    headings: string[];
    links: Array<{ text: string; url: string }>;
    selection: string;
  } | null> {
    const snap = await this.viewHost.extractSafePageSnapshot(tabId);
    if (!snap) return null;
    return {
      title: snap.title,
      url: snap.url,
      excerpt: snap.bodyText,
      headings: snap.headings,
      links: snap.links,
      selection: snap.selectedText,
    };
  }

  async extractTabSelectionText(tabId: string): Promise<string> {
    return await this.viewHost.extractSelectedText(tabId);
  }

  openIntelligenceSidebar(forceOpen = true): void {
    if (this.disposed || this.win.isDestroyed()) return;
    this.win.webContents.send(
      'verb:ui-focus',
      forceOpen ? 'intelligence-open' : 'intelligence-toggle'
    );
  }

  openAutopilotSidebar(forceOpen = true): void {
    if (this.disposed || this.win.isDestroyed()) return;
    this.win.webContents.send(
      'verb:ui-focus',
      forceOpen ? 'autopilot-open' : 'autopilot-toggle'
    );
  }

  getWebContentsForTab(tabId: string) {
    return this.viewHost.getWebContentsForTab(tabId);
  }

  isTabVisibleInLayout(tabId: string): boolean {
    return this.viewHost.isTabVisibleInLayout(tabId);
  }

  scrollTabByInput(
    tabId: string,
    direction: 'down' | 'up' | 'top' | 'bottom',
    amountPx: number
  ): boolean {
    return this.viewHost.scrollTabByInput(tabId, direction, amountPx);
  }

  async navigateTabUrl(tabId: string, url: string): Promise<void> {
    this.closeReaderMode();
    this.viewHost.wakeTabIfSuspended(tabId, this.getPartition(this.isPrivateWindow));
    await this.viewHost.navigateTab(tabId, url);
  }

  setTabsAgentLocked(tabIds: string[], locked: boolean): void {
    for (const id of tabIds) {
      this.tabManager.updateTab(id, { isAgentLocked: locked });
    }
    this.broadcastState();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.persistTimer) clearTimeout(this.persistTimer);
    if (this.sleepTimer) clearInterval(this.sleepTimer);
    this.tabManager.disposeAll();
    if (this.isPrivateWindow) {
      this.opts.onPrivateWindowDisposed?.(this.activeProfile.id);
      const privSession = session.fromPartition(this.privatePartition);
      void this.opts.sessionManager.clearPrivateSession(privSession, this.privatePartition);
    }
  }
}

export function resolveDesktopPaths(dirname: string): {
  preloadPath: string;
  rendererHtmlPath: string;
  rendererDevUrl?: string;
} {
  return {
    preloadPath: path.join(dirname, '../preload/index.js'),
    rendererHtmlPath: path.join(dirname, '../renderer/index.html'),
    rendererDevUrl: process.env['ELECTRON_RENDERER_URL'],
  };
}
