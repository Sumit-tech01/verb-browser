import { contextBridge, ipcRenderer } from 'electron';
import type {
  BrowserWindowState,
  SearchEngineId,
  TabGroupColor,
  TabLayoutMode,
  ThemeMode,
  HomepageShortcut,
} from '@verb/shared-types';

export interface VerbBrowserAPI {
  getState: () => Promise<BrowserWindowState>;
  createTab: (options?: {
    url?: string;
    isPrivate?: boolean;
    pinned?: boolean;
    groupId?: string | null;
    activate?: boolean;
  }) => Promise<{ tabId: string }>;
  switchTab: (tabId: string) => Promise<{ ok: boolean }>;
  closeTab: (tabId: string) => Promise<{ ok: boolean }>;
  duplicateTab: (tabId: string) => Promise<{ tabId: string | null }>;
  reopenClosedTab: () => Promise<{ tabId: string | null }>;
  togglePinTab: (tabId: string) => Promise<{ ok: boolean }>;
  reorderTab: (tabId: string, targetIndex: number) => Promise<{ ok: boolean }>;
  createGroup: (title: string, color: TabGroupColor, tabId?: string) => Promise<{ ok: boolean }>;
  assignGroup: (tabId: string, groupId: string | null) => Promise<{ ok: boolean }>;
  toggleGroupCollapse: (groupId: string) => Promise<{ ok: boolean }>;
  submitIntent: (input: string, tabId?: string) => Promise<{ kind: string; message?: string }>;
  goBack: () => Promise<{ ok: boolean }>;
  goForward: () => Promise<{ ok: boolean }>;
  reload: () => Promise<{ ok: boolean }>;
  stopLoading: () => Promise<{ ok: boolean }>;
  setZoom: (direction: 'in' | 'out' | 'reset') => Promise<{ zoomFactor: number }>;
  findInPage: (query: string, forward?: boolean, findNext?: boolean) => Promise<{ ok: boolean }>;
  closeFind: () => Promise<{ ok: boolean }>;
  resolvePermission: (promptId: string, allow: boolean) => Promise<{ ok: boolean }>;
  updateSettings: (patch: {
    theme?: ThemeMode;
    tabLayout?: TabLayoutMode;
    searchEngine?: SearchEngineId;
    reducedMotion?: boolean;
    shortcuts?: HomepageShortcut[];
  }) => Promise<{ ok: boolean }>;
  setLayoutInsets: (insets: {
    topOffset: number;
    leftOffset: number;
    rightOffset: number;
    modalOpen: boolean;
  }) => Promise<{ ok: boolean }>;
  openPrivateWindow: () => Promise<{ windowId: number }>;
  toggleFullscreen: () => Promise<{ ok: boolean }>;
  onStateChanged: (cb: (state: BrowserWindowState) => void) => () => void;
  onUiFocus: (cb: (target: 'intent' | 'find' | 'palette') => void) => () => void;
}

const api: VerbBrowserAPI = {
  getState: () => ipcRenderer.invoke('verb:state:get'),
  createTab: (options) => ipcRenderer.invoke('verb:tab:create', options ?? {}),
  switchTab: (tabId) => ipcRenderer.invoke('verb:tab:switch', { tabId }),
  closeTab: (tabId) => ipcRenderer.invoke('verb:tab:close', { tabId }),
  duplicateTab: (tabId) => ipcRenderer.invoke('verb:tab:duplicate', { tabId }),
  reopenClosedTab: () => ipcRenderer.invoke('verb:tab:reopen'),
  togglePinTab: (tabId) => ipcRenderer.invoke('verb:tab:pin', { tabId }),
  reorderTab: (tabId, targetIndex) => ipcRenderer.invoke('verb:tab:reorder', { tabId, targetIndex }),
  createGroup: (title, color, tabId) => ipcRenderer.invoke('verb:group:create', { title, color, tabId }),
  assignGroup: (tabId, groupId) => ipcRenderer.invoke('verb:group:assign', { tabId, groupId }),
  toggleGroupCollapse: (groupId) => ipcRenderer.invoke('verb:group:toggle-collapse', { groupId }),
  submitIntent: (input, tabId) => ipcRenderer.invoke('verb:intent:submit', { input, tabId }),
  goBack: () => ipcRenderer.invoke('verb:nav:back'),
  goForward: () => ipcRenderer.invoke('verb:nav:forward'),
  reload: () => ipcRenderer.invoke('verb:nav:reload'),
  stopLoading: () => ipcRenderer.invoke('verb:nav:stop'),
  setZoom: (direction) => ipcRenderer.invoke('verb:nav:zoom', { direction }),
  findInPage: (query, forward, findNext) =>
    ipcRenderer.invoke('verb:find:search', { query, forward, findNext }),
  closeFind: () => ipcRenderer.invoke('verb:find:close'),
  resolvePermission: (promptId, allow) =>
    ipcRenderer.invoke('verb:permission:resolve', { promptId, allow }),
  updateSettings: (patch) => ipcRenderer.invoke('verb:settings:update', patch),
  setLayoutInsets: (insets) => ipcRenderer.invoke('verb:ui:insets', insets),
  openPrivateWindow: () => ipcRenderer.invoke('verb:window:private'),
  toggleFullscreen: () => ipcRenderer.invoke('verb:window:fullscreen'),
  onStateChanged: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, state: BrowserWindowState) => cb(state);
    ipcRenderer.on('verb:state', listener);
    return () => ipcRenderer.removeListener('verb:state', listener);
  },
  onUiFocus: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, target: 'intent' | 'find' | 'palette') =>
      cb(target);
    ipcRenderer.on('verb:ui-focus', listener);
    return () => ipcRenderer.removeListener('verb:ui-focus', listener);
  },
};

contextBridge.exposeInMainWorld('verbBrowser', api);
