import {
  clickCdpNode,
  observePageViaCdp,
  typeIntoCdpNode,
  verifyLiveElementSensitivity,
  type AutopilotBrowserDriver,
  type CdpDebuggableWebContents,
} from '@verb/agent-tools';
import { VERB_NEWTAB_URL, type SearchEngineId, type TabSnapshot } from '@verb/shared-types';
import type { BrowserWindowController } from './browser-controller.js';

export interface AutopilotDriverDeps {
  listControllers: () => BrowserWindowController[];
  getActiveController: () => BrowserWindowController | null;
}

export function createElectronAutopilotDriver(deps: AutopilotDriverDeps): AutopilotBrowserDriver {
  const resolveControllerForTab = (tabId: string): BrowserWindowController | null => {
    for (const ctrl of deps.listControllers()) {
      if (ctrl.win.isDestroyed()) continue;
      if (ctrl.listTabs().some((t) => t.id === tabId)) return ctrl;
    }
    return null;
  };

  return {
    listTabs: (profileId: string): TabSnapshot[] => {
      const tabs: TabSnapshot[] = [];
      for (const ctrl of deps.listControllers()) {
        if (ctrl.win.isDestroyed() || ctrl.isPrivateWindow) continue;
        if (ctrl.getActiveProfileId() !== profileId) continue;
        tabs.push(...ctrl.listTabs().filter((t) => !t.isPrivate));
      }
      return tabs;
    },

    getActiveTabId: (): string | null => {
      const ctrl = deps.getActiveController();
      if (!ctrl || ctrl.win.isDestroyed() || ctrl.isPrivateWindow) return null;
      return ctrl.getState().activeTabId;
    },

    getSearchEngine: (_profileId: string): SearchEngineId => {
      const ctrl = deps.getActiveController();
      return ctrl?.getState().settings.searchEngine ?? 'duckduckgo';
    },

    isTabVisibleInLayout: (tabId: string): boolean => {
      const ctrl = resolveControllerForTab(tabId);
      if (!ctrl || ctrl.isPrivateWindow) return false;
      return ctrl.isTabVisibleInLayout(tabId);
    },

    navigateTab: async (tabId: string, url: string): Promise<void> => {
      const ctrl = resolveControllerForTab(tabId);
      if (!ctrl || ctrl.isPrivateWindow) {
        throw new Error('Target regular browser tab unavailable for navigation.');
      }
      await ctrl.navigateTabUrl(tabId, url);
    },

    openTab: async (url: string, activate: boolean): Promise<string> => {
      const ctrl = deps.getActiveController();
      if (!ctrl || ctrl.win.isDestroyed() || ctrl.isPrivateWindow) {
        throw new Error('Regular browser window unavailable to open Autopilot tab.');
      }
      return ctrl.createTab({ url, isPrivate: false, activate });
    },

    closeTab: async (tabId: string): Promise<boolean> => {
      const ctrl = resolveControllerForTab(tabId);
      if (!ctrl || ctrl.isPrivateWindow) return false;
      ctrl.closeTab(tabId);
      return true;
    },

    switchTab: async (tabId: string): Promise<boolean> => {
      const ctrl = resolveControllerForTab(tabId);
      if (!ctrl || ctrl.isPrivateWindow) return false;
      return ctrl.switchTab(tabId);
    },

    observeTab: async (tabId: string, observationGen: number) => {
      const ctrl = resolveControllerForTab(tabId);
      if (!ctrl || ctrl.isPrivateWindow) {
        throw new Error('Cannot observe closed or private tab.');
      }
      const tab = ctrl.listTabs().find((t) => t.id === tabId);
      if (!tab) {
        throw new Error(`Tab "${tabId}" not found.`);
      }
      if (tab.url === VERB_NEWTAB_URL || !tab.url.startsWith('http')) {
        return {
          observation: {
            observationId: `obs-newtab-${observationGen}`,
            profileId: ctrl.getActiveProfileId(),
            tabId,
            origin: '',
            url: tab.url,
            title: tab.title || 'New Tab',
            isLoading: false,
            canGoBack: tab.canGoBack,
            canGoForward: tab.canGoForward,
            scrollY: 0,
            scrollHeight: 0,
            viewportHeight: 0,
            visibleInLayout: true,
            navigationEpoch: tab.navigationEpoch,
            observationGen,
            contentTrustLevel: 'untrusted_web' as const,
            headings: [],
            textExcerpt: 'Verb New Tab page ready for navigation.',
            elements: [],
            links: [],
            forms: [],
            observedAt: Date.now(),
            extractionDurationMs: 0,
          },
          clickNode: async () => {
            throw new Error('Cannot click DOM nodes on internal New Tab page.');
          },
          typeNode: async () => {
            throw new Error('Cannot type into DOM nodes on internal New Tab page.');
          },
          verifyLiveSensitivity: async () => true,
        };
      }
      const wc = ctrl.getWebContentsForTab(tabId);
      if (!wc || wc.isDestroyed()) {
        throw new Error(`Tab "${tabId}" webContents unavailable.`);
      }

      const cdpWc = wc as unknown as CdpDebuggableWebContents;
      const { observation, refHandles } = await observePageViaCdp({
        wc: cdpWc,
        profileId: ctrl.getActiveProfileId(),
        tabId,
        navigationEpoch: tab.navigationEpoch,
        observationGen,
        visibleInLayout: ctrl.isTabVisibleInLayout(tabId),
      });

      return {
        observation,
        clickNode: async (refId: string) => {
          const handle = refHandles.get(refId);
          if (!handle) throw new Error(`Unknown observed reference "${refId}".`);
          return await clickCdpNode(cdpWc, handle.backendDOMNodeId);
        },
        typeNode: async (refId: string, text: string) => {
          const handle = refHandles.get(refId);
          if (!handle) throw new Error(`Unknown observed reference "${refId}".`);
          await typeIntoCdpNode(cdpWc, handle.backendDOMNodeId, text);
        },
        verifyLiveSensitivity: async (refId: string) => {
          const handle = refHandles.get(refId);
          if (!handle) return true;
          return await verifyLiveElementSensitivity(cdpWc, handle.element, handle.backendDOMNodeId);
        },
      };
    },

    scrollTab: async (
      tabId: string,
      direction: 'down' | 'up' | 'top' | 'bottom',
      amountPx: number
    ): Promise<void> => {
      const ctrl = resolveControllerForTab(tabId);
      if (!ctrl || ctrl.isPrivateWindow) return;
      ctrl.scrollTabByInput(tabId, direction, amountPx);
      await new Promise((r) => setTimeout(r, 150));
    },

    extractTabText: async (tabId: string, maxChars: number) => {
      const ctrl = resolveControllerForTab(tabId);
      if (!ctrl || ctrl.isPrivateWindow) {
        throw new Error('Regular tab unavailable for text extraction.');
      }
      const snap = await ctrl.extractTabContextSnapshot(tabId);
      if (!snap) {
        throw new Error('Unable to extract readable text from active tab.');
      }
      return {
        title: snap.title,
        url: snap.url,
        excerpt: snap.excerpt.slice(0, maxChars),
      };
    },
  };
}
