import { BrowserWindow, WebContentsView, session, type Input } from 'electron';
import { validateWebUrl } from '@verb/security';
import type { SessionManager } from '@verb/session-manager';
import type { TabManager } from '@verb/tab-manager';
import {
  VERB_NEWTAB_URL,
  type DownloadItemSnapshot,
  type PermissionPrompt,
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

export function clampZoomFactor(nextFactor: number): number {
  return Math.max(0.25, Math.min(3.0, Math.round(nextFactor * 100) / 100));
}

/**
 * Chromium emits errorCode -3 (ERR_ABORTED) during legitimate redirects (e.g. YouTube ?themeRefresh=1)
 * or when a user stops loading. Never display a fatal website error screen for -3.
 */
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
  onDownloadUpdate: (item: DownloadItemSnapshot) => void;
  onFullscreenChanged: (isFullscreen: boolean) => void;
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

  getWebContentsIdForTab(tabId: string): number | null {
    return this.views.get(tabId)?.view.webContents.id ?? null;
  }

  resolveTabIdForWebContents(webContentsId: number): string | null {
    for (const rec of this.views.values()) {
      if (rec.view.webContents.id === webContentsId) return rec.tabId;
    }
    return null;
  }

  createViewForTab(tabId: string, partition: string, initialUrl: string): void {
    const tabSession = session.fromPartition(partition);
    this.sessionManager.configureSession(
      partition,
      tabSession,
      {
        onPrompt: this.callbacks.onPermissionPrompt,
        resolveTabIdForWebContents: (wcId) => this.resolveTabIdForWebContents(wcId),
      },
      { onDownloadUpdate: this.callbacks.onDownloadUpdate }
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

    this.tabManager.attachHandle(tabId, {
      dispose: () => {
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
      },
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
      this.tabManager.updateTab(tabId, { isLoading: true });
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

    // Forward ONLY chorded browser shortcuts so normal typing in web inputs is never intercepted.
    wc.on('before-input-event', (event, input) => {
      const mapped = mapWebContentsShortcut(input);
      if (mapped) {
        event.preventDefault();
        this.callbacks.onShortcutFromWebContents(mapped);
      }
    });

    if (initialUrl && initialUrl !== VERB_NEWTAB_URL) {
      this.navigateTab(tabId, initialUrl);
    }
    this.layoutActiveView();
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

    this.tabManager.updateTab(tabId, { url: valid.url, lastError: null });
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

  layoutActiveView(): void {
    if (this.win.isDestroyed()) return;
    const activeId = this.tabManager.getActiveTabId();
    const activeTab = activeId ? this.tabManager.getTab(activeId) : null;
    const shouldHideAll =
      !activeTab ||
      activeTab.url === VERB_NEWTAB_URL ||
      Boolean(activeTab.lastError) ||
      this.insets.modalOpen;

    const [contentW = 1280, contentH = 820] = this.win.getContentSize();
    const bounds = this.isHtmlFullscreen
      ? { x: 0, y: 0, width: contentW, height: contentH }
      : computeViewportBounds(contentW, contentH, this.insets);

    for (const rec of this.views.values()) {
      const isAttached = this.win.contentView.children.includes(rec.view);
      if (!shouldHideAll && rec.tabId === activeId) {
        if (!isAttached) {
          this.win.contentView.addChildView(rec.view);
        }
        rec.view.setBounds(bounds);
      } else if (isAttached) {
        this.win.contentView.removeChildView(rec.view);
      }
    }
  }
}

/**
 * Maps chorded browser shortcuts inside WebContentsView without interfering with typing.
 */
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
  if (key === 'n' && input.shift) return 'open_private_window';
  if (key === '=' || key === '+') return 'zoom_in';
  if (key === '-') return 'zoom_out';
  if (key === '0') return 'zoom_reset';
  if (key === '[') return 'go_back';
  if (key === ']') return 'go_forward';
  if (/^[1-9]$/.test(key)) return `switch_tab_index:${key}`;
  return null;
}
