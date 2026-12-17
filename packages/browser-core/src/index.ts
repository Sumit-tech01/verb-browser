import { BrowserWindow, Menu, WebContentsView, clipboard, session, type Input } from 'electron';
import {
  SAFE_PAGE_CONTEXT_SCRIPT,
  SAFE_SELECTION_SCRIPT,
  type SafeExtractedDomPayload,
} from '@verb/context-engine';
import { validateWebUrl } from '@verb/security';
import type { SessionManager } from '@verb/session-manager';
import type { TabManager } from '@verb/tab-manager';
import {
  VERB_NEWTAB_URL,
  type AssistantLanguage,
  type DownloadItemSnapshot,
  type PermissionPrompt,
  type SplitViewState,
  type VerbLensAction,
  type WebsiteErrorInfo,
} from '@verb/shared-types';

export interface OverlayLayoutInsets {
  topOffset: number;
  leftOffset: number;
  rightOffset: number;
  modalOpen: boolean;
}

export interface ViewportBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function computeViewportBounds(
  contentWidth: number,
  contentHeight: number,
  insets: OverlayLayoutInsets
): ViewportBounds {
  const x = Math.max(0, insets.leftOffset);
  const y = Math.max(0, insets.topOffset);
  const width = Math.max(100, contentWidth - x - Math.max(0, insets.rightOffset));
  const height = Math.max(100, contentHeight - y);
  return { x, y, width, height };
}

export function computeSplitPaneBounds(
  totalBounds: ViewportBounds,
  ratio: number,
  dividerGapPx = 6
): { left: ViewportBounds; right: ViewportBounds } {
  const clampedRatio = Math.max(0.2, Math.min(0.8, ratio));
  const leftWidth = Math.max(120, Math.round(totalBounds.width * clampedRatio) - Math.floor(dividerGapPx / 2));
  const rightX = totalBounds.x + leftWidth + dividerGapPx;
  const rightWidth = Math.max(120, totalBounds.x + totalBounds.width - rightX);

  return {
    left: {
      x: totalBounds.x,
      y: totalBounds.y,
      width: leftWidth,
      height: totalBounds.height,
    },
    right: {
      x: rightX,
      y: totalBounds.y,
      width: rightWidth,
      height: totalBounds.height,
    },
  };
}

export function clampZoomFactor(nextFactor: number): number {
  return Math.max(0.25, Math.min(3.0, Math.round(nextFactor * 100) / 100));
}

export function shouldIgnoreLoadError(errorCode: number): boolean {
  return errorCode === -3;
}

export interface BrowserHostCallbacks {
  onStateChanged: () => void;
  onPopupUrl: (url: string, isPrivate: boolean) => void;
  onVisitedUrl: (url: string, title: string, isPrivate: boolean) => void;
  onFindResult: (result: { activeMatchOrdinal: number; matches: number }) => void;
  onShortcutFromWebContents: (shortcut: string) => void;
  onPermissionPrompt: (prompt: PermissionPrompt) => void;
  onDownloadUpdate: (item: DownloadItemSnapshot, isPrivate: boolean) => void;
  onFullscreenChanged: (isFullscreen: boolean) => void;
  onPaneFocused: (pane: 'left' | 'right', tabId: string) => void;
  getPersistedPermission?: (origin: string, permission: string) => 'allow' | 'deny' | null;
  savePersistedPermission?: (origin: string, permission: string, decision: 'allow' | 'deny') => void;
  getDownloadOptions?: () => { downloadDirectory: string; askBeforeDownload: boolean };
  isTrackingProtectionEnabled?: () => boolean;
  onRetryDownloadUrl?: (url: string) => void;
  onLensAction?: (
    tabId: string,
    action: VerbLensAction,
    selectedText: string,
    targetLanguage?: AssistantLanguage
  ) => void;
  onTabNavigated?: (tabId: string, url: string) => void;
}

interface ViewRecord {
  tabId: string;
  view: WebContentsView;
  partition: string;
}

export class BrowserViewHost {
  private views = new Map<string, ViewRecord>();
  private insets: OverlayLayoutInsets = {
    topOffset: 84,
    leftOffset: 0,
    rightOffset: 0,
    modalOpen: false,
  };
  private splitView: SplitViewState = {
    enabled: false,
    leftTabId: null,
    rightTabId: null,
    ratio: 0.5,
    focusedPane: 'left',
  };
  private readerActive = false;
  private isHtmlFullscreen = false;

  constructor(
    private readonly win: BrowserWindow,
    private readonly tabManager: TabManager,
    private readonly sessionManager: SessionManager,
    private readonly callbacks: BrowserHostCallbacks
  ) {
    this.win.on('resize', () => this.layoutActiveView());
  }

  setLayoutInsets(insets: OverlayLayoutInsets): void {
    this.insets = insets;
    this.layoutActiveView();
  }

  setSplitView(splitView: SplitViewState): void {
    this.splitView = splitView;
    this.layoutActiveView();
  }

  setReaderActive(active: boolean): void {
    this.readerActive = active;
    this.layoutActiveView();
  }

  getWebContentsIdForTab(tabId: string): number | null {
    return this.views.get(tabId)?.view.webContents.id ?? null;
  }

  resolveTabIdForWebContents(webContentsId: number): string | null {
    for (const rec of this.views.values()) {
      if (rec.view.webContents.id === webContentsId) return rec.tabId;
    }
    return null;
  }

  hasLiveView(tabId: string): boolean {
    return this.views.has(tabId);
  }

  createViewForTab(tabId: string, partition: string, initialUrl: string): void {
    if (this.views.has(tabId)) return;

    const tabSession = session.fromPartition(partition);
    this.sessionManager.configureSession(
      partition,
      tabSession,
      {
        onPrompt: this.callbacks.onPermissionPrompt,
        resolveTabIdForWebContents: (wcId) => this.resolveTabIdForWebContents(wcId),
        getPersistedDecision: this.callbacks.getPersistedPermission,
        savePersistedDecision: this.callbacks.savePersistedPermission,
      },
      {
        onDownloadUpdate: this.callbacks.onDownloadUpdate,
        getDownloadOptions: this.callbacks.getDownloadOptions,
        onRetryUrl: this.callbacks.onRetryDownloadUrl,
      },
      this.callbacks.isTrackingProtectionEnabled
        ? { isTrackingProtectionEnabled: this.callbacks.isTrackingProtectionEnabled }
        : undefined
    );

    const view = new WebContentsView({
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        plugins: true,
        backgroundThrottling: true,
        session: tabSession,
      },
    });

    const wc = view.webContents;
    const record: ViewRecord = { tabId, view, partition };
    this.views.set(tabId, record);

    const disposeView = () => {
      if (!this.win.isDestroyed() && this.win.contentView.children.includes(view)) {
        this.win.contentView.removeChildView(view);
      }
      if (wc.debugger.isAttached()) {
        wc.debugger.detach();
      }
      if (!wc.isDestroyed()) {
        wc.close({ waitForBeforeUnload: false });
      }
      this.views.delete(tabId);
    };

    this.tabManager.attachHandle(tabId, {
      dispose: disposeView,
      suspend: disposeView,
    });

    const tabSnap = this.tabManager.getTab(tabId);
    if (tabSnap && tabSnap.zoomFactor !== 1) {
      wc.setZoomFactor(clampZoomFactor(tabSnap.zoomFactor));
    }

    wc.on('focus', () => {
      if (this.splitView.enabled) {
        if (this.splitView.leftTabId === tabId) {
          this.callbacks.onPaneFocused('left', tabId);
        } else if (this.splitView.rightTabId === tabId) {
          this.callbacks.onPaneFocused('right', tabId);
        }
      }
    });

    wc.on('will-navigate', (event, targetUrl) => {
      const check = validateWebUrl(targetUrl);
      if (!check.ok) {
        event.preventDefault();
      }
    });

    wc.setWindowOpenHandler(({ url: popupUrl }) => {
      const check = validateWebUrl(popupUrl);
      const tab = this.tabManager.getTab(tabId);
      if (check.ok && check.url && !check.isInternalNewTab) {
        this.callbacks.onPopupUrl(check.url, Boolean(tab?.isPrivate));
      }
      return { action: 'deny' };
    });

    wc.on('did-start-loading', () => {
      this.tabManager.updateTab(tabId, { isLoading: true, isSuspended: false });
      this.callbacks.onStateChanged();
    });

    wc.on('did-stop-loading', () => {
      this.tabManager.updateTab(tabId, {
        isLoading: false,
        canGoBack: wc.navigationHistory.canGoBack(),
        canGoForward: wc.navigationHistory.canGoForward(),
      });
      this.callbacks.onStateChanged();
    });

    wc.on('did-start-navigation', (_e, navUrl, _isInPlace, isMainFrame) => {
      if (!isMainFrame) return;
      const cur = this.tabManager.getTab(tabId);
      this.tabManager.updateTab(tabId, {
        url: navUrl,
        navigationEpoch: (cur?.navigationEpoch ?? 0) + 1,
        lastError: null,
        canGoBack: wc.navigationHistory.canGoBack(),
        canGoForward: wc.navigationHistory.canGoForward(),
      });
      this.callbacks.onTabNavigated?.(tabId, navUrl);
      this.callbacks.onStateChanged();
    });

    wc.on('did-finish-load', () => {
      const url = wc.getURL();
      const title = wc.getTitle() || url;
      const cur = this.tabManager.getTab(tabId);
      this.tabManager.updateTab(tabId, {
        url,
        title,
        isLoading: false,
        lastError: null,
        canGoBack: wc.navigationHistory.canGoBack(),
        canGoForward: wc.navigationHistory.canGoForward(),
      });
      if (cur && url.startsWith('http')) {
        this.callbacks.onVisitedUrl(url, title, cur.isPrivate);
      }
      this.callbacks.onStateChanged();
    });

    wc.on('did-fail-load', (_e, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || shouldIgnoreLoadError(errorCode)) return;
      const errInfo: WebsiteErrorInfo = {
        errorCode,
        errorDescription: errorDescription || 'Failed to load webpage',
        validatedURL,
      };
      this.tabManager.updateTab(tabId, {
        isLoading: false,
        url: validatedURL || this.tabManager.getTab(tabId)?.url || VERB_NEWTAB_URL,
        lastError: errInfo,
      });
      this.layoutActiveView();
      this.callbacks.onStateChanged();
    });

    wc.on('page-title-updated', (_e, title) => {
      this.tabManager.updateTab(tabId, { title });
      this.callbacks.onStateChanged();
    });

    wc.on('page-favicon-updated', (_e, favicons) => {
      this.tabManager.updateTab(tabId, { faviconUrl: favicons[0] ?? null });
      this.callbacks.onStateChanged();
    });

    wc.on('media-started-playing', () => {
      this.tabManager.updateTab(tabId, { isAudioPlaying: true });
      this.callbacks.onStateChanged();
    });

    wc.on('media-paused', () => {
      this.tabManager.updateTab(tabId, { isAudioPlaying: false });
      this.callbacks.onStateChanged();
    });

    wc.on('found-in-page', (_e, result) => {
      this.callbacks.onFindResult({
        activeMatchOrdinal: result.activeMatchOrdinal,
        matches: result.matches,
      });
    });

    wc.on('enter-html-full-screen', () => {
      this.isHtmlFullscreen = true;
      this.win.setFullScreen(true);
      this.layoutActiveView();
      this.callbacks.onFullscreenChanged(true);
    });

    wc.on('leave-html-full-screen', () => {
      this.isHtmlFullscreen = false;
      this.win.setFullScreen(false);
      this.layoutActiveView();
      this.callbacks.onFullscreenChanged(false);
    });

    wc.on('before-input-event', (event, input) => {
      const mapped = mapWebContentsShortcut(input);
      if (mapped) {
        event.preventDefault();
        this.callbacks.onShortcutFromWebContents(mapped);
      }
    });

    wc.on('context-menu', (_event, params) => {
      const selected = String(params.selectionText || '').trim().slice(0, 12_000);
      const tab = this.tabManager.getTab(tabId);
      const lensItems: Electron.MenuItemConstructorOptions[] =
        selected && this.callbacks.onLensAction
          ? [
              {
                label: 'Verb Lens — Selected Text',
                submenu: [
                  {
                    label: 'Explain Selection',
                    enabled: !tab?.isPrivate,
                    click: () => this.callbacks.onLensAction?.(tabId, 'explain', selected),
                  },
                  {
                    label: 'Simplify Selection',
                    enabled: !tab?.isPrivate,
                    click: () => this.callbacks.onLensAction?.(tabId, 'simplify', selected),
                  },
                  {
                    label: 'Summarize Selection',
                    enabled: !tab?.isPrivate,
                    click: () => this.callbacks.onLensAction?.(tabId, 'summarize', selected),
                  },
                  {
                    label: 'Define Technical Terms',
                    enabled: !tab?.isPrivate,
                    click: () => this.callbacks.onLensAction?.(tabId, 'define', selected),
                  },
                  { type: 'separator' },
                  {
                    label: 'Translate to Hindi',
                    enabled: !tab?.isPrivate,
                    click: () => this.callbacks.onLensAction?.(tabId, 'translate', selected, 'hi'),
                  },
                  {
                    label: 'Translate to Marathi',
                    enabled: !tab?.isPrivate,
                    click: () => this.callbacks.onLensAction?.(tabId, 'translate', selected, 'mr'),
                  },
                  {
                    label: 'Translate to English',
                    enabled: !tab?.isPrivate,
                    click: () => this.callbacks.onLensAction?.(tabId, 'translate', selected, 'en'),
                  },
                  { type: 'separator' },
                  {
                    label: 'Create Study Notes',
                    enabled: !tab?.isPrivate,
                    click: () => this.callbacks.onLensAction?.(tabId, 'notes', selected),
                  },
                  {
                    label: 'Generate Questions',
                    enabled: !tab?.isPrivate,
                    click: () => this.callbacks.onLensAction?.(tabId, 'questions', selected),
                  },
                  {
                    label: 'Ask Verb AI',
                    enabled: !tab?.isPrivate,
                    click: () => this.callbacks.onLensAction?.(tabId, 'ask', selected),
                  },
                  { type: 'separator' },
                  {
                    label: 'Copy Selection',
                    click: () => clipboard.writeText(selected),
                  },
                ],
              },
              { type: 'separator' },
            ]
          : [];

      const menuTemplate: Electron.MenuItemConstructorOptions[] = [
        ...lensItems,
        ...(params.editFlags.canCopy ? [{ role: 'copy' as const }] : []),
        ...(params.editFlags.canPaste ? [{ role: 'paste' as const }] : []),
        ...(params.editFlags.canSelectAll ? [{ role: 'selectAll' as const }] : []),
        { type: 'separator' },
        { label: 'Back', enabled: wc.navigationHistory.canGoBack(), click: () => this.goBack(tabId) },
        { label: 'Forward', enabled: wc.navigationHistory.canGoForward(), click: () => this.goForward(tabId) },
        { label: 'Reload', click: () => this.reload(tabId) },
      ];
      Menu.buildFromTemplate(menuTemplate).popup({ window: this.win });
    });

    if (initialUrl && initialUrl !== VERB_NEWTAB_URL) {
      void this.navigateTab(tabId, initialUrl);
    }
    this.layoutActiveView();
  }

  wakeTabIfSuspended(tabId: string, partition: string): void {
    const tab = this.tabManager.getTab(tabId);
    if (!tab) return;
    if (!this.views.has(tabId)) {
      this.createViewForTab(tabId, partition, tab.url);
    }
    if (tab.isSuspended) {
      this.tabManager.updateTab(tabId, { isSuspended: false });
    }
  }

  async navigateTab(tabId: string, targetUrl: string): Promise<void> {
    const rec = this.views.get(tabId);
    if (!rec) return;

    if (targetUrl === VERB_NEWTAB_URL) {
      this.tabManager.updateTab(tabId, {
        url: VERB_NEWTAB_URL,
        title: 'New Tab',
        faviconUrl: null,
        isLoading: false,
        lastError: null,
      });
      this.layoutActiveView();
      this.callbacks.onStateChanged();
      return;
    }

    const valid = validateWebUrl(targetUrl);
    if (!valid.ok || !valid.url) {
      throw new Error(valid.reason || 'Invalid URL');
    }

    this.tabManager.updateTab(tabId, { url: valid.url, lastError: null, isSuspended: false });
    this.layoutActiveView();
    try {
      await rec.view.webContents.loadURL(valid.url);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('ERR_ABORTED')) {
        const cur = this.tabManager.getTab(tabId);
        if (!cur?.lastError) {
          const codeMatch = /\((-?\d+)\)/.exec(msg);
          this.tabManager.updateTab(tabId, {
            isLoading: false,
            lastError: {
              errorCode: codeMatch ? Number(codeMatch[1]) : -2,
              errorDescription: msg,
              validatedURL: valid.url,
            },
          });
          this.layoutActiveView();
          this.callbacks.onStateChanged();
        }
      }
    }
  }

  goBack(tabId: string): void {
    const rec = this.views.get(tabId);
    if (rec?.view.webContents.navigationHistory.canGoBack()) {
      rec.view.webContents.navigationHistory.goBack();
    }
  }

  goForward(tabId: string): void {
    const rec = this.views.get(tabId);
    if (rec?.view.webContents.navigationHistory.canGoForward()) {
      rec.view.webContents.navigationHistory.goForward();
    }
  }

  reload(tabId: string): void {
    const tab = this.tabManager.getTab(tabId);
    if (!tab || tab.url === VERB_NEWTAB_URL) return;
    this.tabManager.updateTab(tabId, { lastError: null });
    this.layoutActiveView();
    this.views.get(tabId)?.view.webContents.reload();
  }

  stop(tabId: string): void {
    this.views.get(tabId)?.view.webContents.stop();
  }

  setZoom(tabId: string, direction: 'in' | 'out' | 'reset'): number {
    const rec = this.views.get(tabId);
    if (!rec) return 1;
    const current = rec.view.webContents.getZoomFactor();
    const next =
      direction === 'reset'
        ? 1
        : clampZoomFactor(current + (direction === 'in' ? 0.1 : -0.1));
    rec.view.webContents.setZoomFactor(next);
    this.tabManager.updateTab(tabId, { zoomFactor: next });
    this.callbacks.onStateChanged();
    return next;
  }

  findInPage(tabId: string, query: string, forward = true, findNext = false): void {
    const rec = this.views.get(tabId);
    if (!rec) return;
    if (!query.trim()) {
      rec.view.webContents.stopFindInPage('clearSelection');
      return;
    }
    rec.view.webContents.findInPage(query, { forward, findNext });
  }

  stopFindInPage(tabId: string): void {
    this.views.get(tabId)?.view.webContents.stopFindInPage('clearSelection');
  }

  /**
   * Explicit user-triggered read-only HTML snapshot solely for local Readability extraction.
   * Never invoked automatically in background browsing.
   */
  async captureHtmlForReader(tabId: string): Promise<{ url: string; html: string } | null> {
    const rec = this.views.get(tabId);
    if (!rec) return null;
    const url = rec.view.webContents.getURL();
    if (!url.startsWith('http')) return null;
    const html = await rec.view.webContents.executeJavaScript('document.documentElement.outerHTML');
    return { url, html: typeof html === 'string' ? html : '' };
  }

  /**
   * Fixed-purpose read-only DOM extraction for Verb Intelligence context attachment.
   * Rejects private tabs and never executes model-supplied scripts.
   */
  async extractSafePageSnapshot(tabId: string): Promise<SafeExtractedDomPayload | null> {
    const rec = this.views.get(tabId);
    const tab = this.tabManager.getTab(tabId);
    if (!rec || !tab || tab.isPrivate || tab.isSuspended) return null;
    const url = rec.view.webContents.getURL();
    if (!url.startsWith('http')) return null;
    const res = await rec.view.webContents.executeJavaScript(SAFE_PAGE_CONTEXT_SCRIPT);
    if (!res || typeof res !== 'object') return null;
    return res as SafeExtractedDomPayload;
  }

  /**
   * Reads currently highlighted webpage text via audited fixed script.
   */
  async extractSelectedText(tabId: string): Promise<string> {
    const rec = this.views.get(tabId);
    const tab = this.tabManager.getTab(tabId);
    if (!rec || !tab || tab.isPrivate || tab.isSuspended) return '';
    const url = rec.view.webContents.getURL();
    if (!url.startsWith('http')) return '';
    const res = await rec.view.webContents.executeJavaScript(SAFE_SELECTION_SCRIPT);
    return typeof res === 'string' ? res.trim() : '';
  }

  getWebContentsForTab(tabId: string) {
    return this.views.get(tabId)?.view.webContents ?? null;
  }

  isTabVisibleInLayout(tabId: string): boolean {
    if (this.win.isDestroyed() || this.win.isMinimized()) return false;
    if (this.insets.modalOpen || this.readerActive) return false;
    const rec = this.views.get(tabId);
    if (!rec || !this.win.contentView.children.includes(rec.view)) return false;
    const bounds = rec.view.getBounds();
    return bounds.width >= 100 && bounds.height >= 100;
  }

  scrollTabByInput(
    tabId: string,
    direction: 'down' | 'up' | 'top' | 'bottom',
    amountPx = 420
  ): boolean {
    const rec = this.views.get(tabId);
    if (!rec || rec.view.webContents.isDestroyed()) return false;
    const bounds = rec.view.getBounds();
    const deltaMagnitude =
      direction === 'top' || direction === 'bottom' ? 2400 : Math.max(50, Math.min(3000, amountPx));
    const deltaY = direction === 'up' || direction === 'top' ? deltaMagnitude : -deltaMagnitude;
    rec.view.webContents.sendInputEvent({
      type: 'mouseWheel',
      x: Math.max(40, Math.round(bounds.width / 2)),
      y: Math.max(40, Math.round(bounds.height / 2)),
      deltaX: 0,
      deltaY,
      canScroll: true,
    });
    return true;
  }

  private isTabRenderableInView(tabId: string | null): boolean {
    if (!tabId) return false;
    const t = this.tabManager.getTab(tabId);
    return Boolean(t && t.url !== VERB_NEWTAB_URL && !t.lastError && !t.isSuspended);
  }

  layoutActiveView(): void {
    if (this.win.isDestroyed()) return;
    const [contentW = 1280, contentH = 820] = this.win.getContentSize();
    const totalBounds = this.isHtmlFullscreen
      ? { x: 0, y: 0, width: contentW, height: contentH }
      : computeViewportBounds(contentW, contentH, this.insets);

    const hideAll = this.insets.modalOpen || this.readerActive;
    const desiredBounds = new Map<string, ViewportBounds>();

    if (!hideAll) {
      if (this.splitView.enabled && !this.isHtmlFullscreen) {
        const split = computeSplitPaneBounds(totalBounds, this.splitView.ratio);
        if (this.isTabRenderableInView(this.splitView.leftTabId)) {
          desiredBounds.set(this.splitView.leftTabId!, split.left);
        }
        if (
          this.splitView.rightTabId &&
          this.splitView.rightTabId !== this.splitView.leftTabId &&
          this.isTabRenderableInView(this.splitView.rightTabId)
        ) {
          desiredBounds.set(this.splitView.rightTabId, split.right);
        }
      } else {
        const activeId = this.tabManager.getActiveTabId();
        if (this.isTabRenderableInView(activeId)) {
          desiredBounds.set(activeId!, totalBounds);
        }
      }
    }

    for (const rec of this.views.values()) {
      const target = desiredBounds.get(rec.tabId);
      const isAttached = this.win.contentView.children.includes(rec.view);
      if (target) {
        if (!isAttached) {
          this.win.contentView.addChildView(rec.view);
        }
        rec.view.setBounds(target);
      } else if (isAttached) {
        this.win.contentView.removeChildView(rec.view);
      }
    }
  }
}

export function mapWebContentsShortcut(input: Input): string | null {
  if (input.type !== 'keyDown') return null;
  const mod = process.platform === 'darwin' ? input.meta : input.control;
  const key = input.key.toLowerCase();

  if (input.key === 'F11') return 'toggle_fullscreen';
  if (input.control && key === 'tab') return input.shift ? 'prev_tab' : 'next_tab';
  if (!mod) return null;

  if (key === 't' && !input.shift) return 'new_tab';
  if (key === 't' && input.shift) return 'reopen_closed_tab';
  if (key === 'w' && !input.shift) return 'close_tab';
  if (key === 'l') return 'focus_address_bar';
  if (key === 'r') return 'reload_page';
  if (key === 'f' && !input.shift) return 'focus_find';
  if (key === 'k') return 'command_palette';
  if (key === 'd' && !input.shift) return 'bookmark_page';
  if (key === 'n' && input.shift) return 'open_private_window';
  if (key === 'i' && input.shift && !input.alt) return 'toggle_intelligence';
  if (key === 'a' && input.shift && !input.alt) return 'toggle_autopilot';
  if (key === 'l' && input.shift && !input.alt) return 'lens_selection';
  if (key === '=' || key === '+') return 'zoom_in';
  if (key === '-') return 'zoom_out';
  if (key === '0') return 'zoom_reset';
  if (key === '[') return 'go_back';
  if (key === ']') return 'go_forward';
  if (/^[1-9]$/.test(key)) return `switch_tab_index:${key}`;
  return null;
}
