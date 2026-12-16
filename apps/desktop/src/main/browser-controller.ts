import { BrowserWindow, safeStorage, session } from 'electron';
import path from 'node:path';
import {
  BrowserViewHost,
  type OverlayLayoutInsets,
} from '@verb/browser-core';
import { classifyIntent } from '@verb/intent-engine';
import { evaluateSecureStorageBackend, validateWebUrl } from '@verb/security';
import {
  DEFAULT_PERSISTENT_PARTITION,
  SessionManager,
  buildPrivatePartitionId,
} from '@verb/session-manager';
import { TabManager } from '@verb/tab-manager';
import {
  VERB_NEWTAB_URL,
  type BrowserWindowState,
  type DeterministicCommandType,
  type PermissionPrompt,
  type SecureStorageReport,
  type TabGroupColor,
} from '@verb/shared-types';
import type { SettingsStore } from './settings-store.js';

export interface WindowControllerOptions {
  isPrivateWindow: boolean;
  initialUrl?: string;
  preloadPath: string;
  rendererHtmlPath: string;
  rendererDevUrl?: string;
  settingsStore: SettingsStore;
  sessionManager: SessionManager;
  onOpenPrivateWindow: () => void;
  onClosed: (windowId: number) => void;
}

export class BrowserWindowController {
  public readonly win: BrowserWindow;
  public readonly windowId: number;
  public readonly isPrivateWindow: boolean;
  private readonly tabManager = new TabManager();
  private readonly viewHost: BrowserViewHost;
  private readonly privatePartition: string;
  private pendingPermission: PermissionPrompt | null = null;
  private findState = { isOpen: false, query: '', activeMatchOrdinal: 0, matches: 0 };
  private isHtmlFullscreen = false;
  private ollamaStatus = { checked: false, available: false, models: [] as string[] };
  private disposed = false;

  constructor(private readonly opts: WindowControllerOptions) {
    this.isPrivateWindow = opts.isPrivateWindow;
    this.win = new BrowserWindow({
      width: 1360,
      height: 860,
      minWidth: 840,
      minHeight: 560,
      show: false,
      backgroundColor: opts.settingsStore.get().theme === 'light' ? '#f5f5f5' : '#111111',
      title: opts.isPrivateWindow ? 'verb. — Private' : 'verb.',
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

    this.viewHost = new BrowserViewHost(
      this.win,
      this.tabManager,
      opts.sessionManager,
      {
        onStateChanged: () => this.broadcastState(),
        onPopupUrl: (url, isPrivate) => {
          this.createTab({ url, isPrivate: isPrivate || this.isPrivateWindow, activate: true });
        },
        onVisitedUrl: (url, title, isPrivate) => {
          opts.settingsStore.recordVisit(url, title, isPrivate);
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
        onDownloadUpdate: () => this.broadcastState(),
        onFullscreenChanged: (isFullscreen) => {
          this.isHtmlFullscreen = isFullscreen;
          this.broadcastState();
        },
      }
    );

    this.win.on('page-title-updated', (event) => {
      event.preventDefault();
      if (!this.win.isDestroyed()) {
        this.win.setTitle(this.isPrivateWindow ? 'verb. — Private' : 'verb.');
      }
    });

    this.win.on('enter-full-screen', () => {
      this.broadcastState();
    });
    this.win.on('leave-full-screen', () => {
      this.isHtmlFullscreen = false;
      this.broadcastState();
    });

    this.win.on('closed', () => {
      this.dispose();
      opts.onClosed(this.windowId);
    });

    this.win.once('ready-to-show', () => {
      this.win.show();
    });

    this.win.webContents.once('did-finish-load', () => {
      if (this.tabManager.listTabs().length === 0) {
        this.createTab({
          url: opts.initialUrl || VERB_NEWTAB_URL,
          isPrivate: this.isPrivateWindow,
        });
      } else {
        this.broadcastState();
      }
      void this.probeLocalOllamaAsync();
    });

    if (opts.rendererDevUrl) {
      void this.win.loadURL(opts.rendererDevUrl);
    } else {
      void this.win.loadFile(opts.rendererHtmlPath);
    }
  }

  private getPartition(isPrivate: boolean): string {
    return isPrivate || this.isPrivateWindow ? this.privatePartition : DEFAULT_PERSISTENT_PARTITION;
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

  /**
   * Non-blocking local runtime probe; never delays startup or forces model loading.
   */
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
    return {
      windowId: this.windowId,
      isPrivateWindow: this.isPrivateWindow,
      isFullscreen: this.isHtmlFullscreen || this.win.isFullScreen(),
      activeTabId: this.tabManager.getActiveTabId(),
      tabs: this.tabManager.listTabs(),
      groups: this.tabManager.listGroups(),
      canReopenClosedTab: this.tabManager.canReopenClosedTab(),
      pendingPermission: this.pendingPermission,
      downloads: this.opts.sessionManager.listDownloads(),
      settings: this.opts.settingsStore.get(),
      findState: { ...this.findState },
      secureStorage: this.getSecureStorageReport(),
      ollamaStatus: { ...this.ollamaStatus },
    };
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
      if (valid.ok && valid.url) {
        url = valid.url;
      }
    }

    const snap = this.tabManager.createTab({
      url,
      isPrivate,
      pinned: options.pinned,
      groupId: options.groupId,
      activate: options.activate,
    });

    this.viewHost.createViewForTab(snap.id, this.getPartition(isPrivate), url);
    this.broadcastState();
    return snap.id;
  }

  switchTab(tabId: string): boolean {
    const ok = this.tabManager.switchTab(tabId);
    if (ok) {
      this.viewHost.layoutActiveView();
      this.broadcastState();
    }
    return ok;
  }

  closeTab(tabId: string): void {
    const { closed } = this.tabManager.closeTab(tabId);
    if (!closed) return;
    if (this.tabManager.listTabs().length === 0) {
      this.createTab({ url: VERB_NEWTAB_URL, isPrivate: this.isPrivateWindow });
      return;
    }
    this.viewHost.layoutActiveView();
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
    this.broadcastState();
  }

  reorderTab(tabId: string, targetIndex: number): void {
    this.tabManager.reorderTab(tabId, targetIndex);
    this.broadcastState();
  }

  createGroup(title: string, color: TabGroupColor, tabId?: string): void {
    this.tabManager.createGroup(title, color, tabId);
    this.broadcastState();
  }

  assignGroup(tabId: string, groupId: string | null): void {
    this.tabManager.assignTabToGroup(tabId, groupId);
    this.broadcastState();
  }

  toggleGroupCollapsed(groupId: string): void {
    this.tabManager.toggleGroupCollapsed(groupId);
    this.broadcastState();
  }

  async submitIntent(rawInput: string, targetTabId?: string): Promise<{
    kind: string;
    message?: string;
  }> {
    const tabId = targetTabId || this.tabManager.getActiveTabId();
    const settings = this.opts.settingsStore.get();
    const result = classifyIntent(rawInput, settings.searchEngine);

    if (result.kind === 'url') {
      if (tabId) {
        await this.viewHost.navigateTab(tabId, result.normalizedUrl);
      } else {
        this.createTab({ url: result.normalizedUrl });
      }
      return { kind: 'url', message: result.label };
    }

    if (result.kind === 'search') {
      if (tabId) {
        await this.viewHost.navigateTab(tabId, result.searchUrl);
      } else {
        this.createTab({ url: result.searchUrl });
      }
      return { kind: 'search', message: result.label };
    }

    if (result.kind === 'command') {
      this.executeDeterministicCommand(result.command);
      return { kind: 'command', message: result.label };
    }

    return { kind: 'unsupported_ai', message: result.reason };
  }

  executeDeterministicCommand(command: DeterministicCommandType): void {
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
        this.viewHost.layoutActiveView();
        this.broadcastState();
        break;
      case 'prev_tab':
        this.tabManager.switchRelative(-1);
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
        this.opts.settingsStore.update({ theme: 'dark' });
        this.broadcastState();
        break;
      case 'enable_light_mode':
        this.opts.settingsStore.update({ theme: 'light' });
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
        this.opts.settingsStore.update({ tabLayout: 'vertical' });
        this.broadcastState();
        break;
      case 'toggle_horizontal_tabs':
        this.opts.settingsStore.update({ tabLayout: 'horizontal' });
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
    }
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
    if (shortcut.startsWith('switch_tab_index:')) {
      const idx = Number(shortcut.split(':')[1]) - 1;
      const list = this.tabManager.listTabs();
      const target = idx === 8 ? list[list.length - 1] : list[idx];
      if (target) this.switchTab(target.id);
      return;
    }
    this.executeDeterministicCommand(shortcut as DeterministicCommandType);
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
    this.opts.settingsStore.update(patch);
    this.broadcastState();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.tabManager.disposeAll();
    if (this.isPrivateWindow) {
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
