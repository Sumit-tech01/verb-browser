import { useEffect } from 'react';
import { VERB_NEWTAB_URL } from '@verb/shared-types';
import { useBrowserStore } from './store/useBrowserStore.js';
import { TabStrip } from './components/TabStrip.js';
import { Toolbar } from './components/Toolbar.js';
import { NewTabHome } from './components/NewTabHome.js';
import { WebsiteErrorView } from './components/WebsiteErrorView.js';
import { FindBar } from './components/FindBar.js';
import { CommandPalette } from './components/CommandPalette.js';
import { PermissionBanner } from './components/PermissionBanner.js';
import { SettingsModal } from './components/SettingsModal.js';

const IS_MAC = navigator.userAgent.includes('Macintosh');

export function App() {
  const {
    browserState,
    commandPaletteOpen,
    settingsOpen,
    intentFeedback,
    setBrowserState,
    setCommandPaletteOpen,
    setSettingsOpen,
    setIntentFeedback,
  } = useBrowserStore();

  useEffect(() => {
    void window.verbBrowser.getState().then(setBrowserState);
    const unsubState = window.verbBrowser.onStateChanged(setBrowserState);
    const unsubFocus = window.verbBrowser.onUiFocus((target) => {
      if (target === 'palette') {
        setCommandPaletteOpen(true);
      }
    });
    const onFeedback = (ev: Event) => {
      const detail = (ev as CustomEvent<{ kind: string; message: string }>).detail;
      if (detail) setIntentFeedback(detail);
    };
    window.addEventListener('verb:intent-feedback', onFeedback);

    return () => {
      unsubState();
      unsubFocus();
      window.removeEventListener('verb:intent-feedback', onFeedback);
    };
  }, [setBrowserState, setCommandPaletteOpen, setIntentFeedback]);

  // Apply theme and reduced-motion attributes to root document element.
  useEffect(() => {
    if (!browserState) return;
    document.documentElement.setAttribute('data-theme', browserState.settings.theme);
    document.documentElement.setAttribute(
      'data-reduced-motion',
      String(browserState.settings.reducedMotion)
    );
  }, [browserState]);

  // Keep Chromium WebContentsView inset bounds aligned with React chrome layout.
  useEffect(() => {
    if (!browserState) return;
    const isVertical = browserState.settings.tabLayout === 'vertical';
    const showFind = browserState.findState.isOpen;
    const showPerm = Boolean(browserState.pendingPermission);
    const showFeedback = Boolean(intentFeedback);

    const topOffset =
      (isVertical ? 46 : 38 + 46) +
      (showFind ? 40 : 0) +
      (showPerm ? 42 : 0) +
      (showFeedback ? 34 : 0);
    const leftOffset = isVertical ? 232 : 0;

    void window.verbBrowser.setLayoutInsets({
      topOffset,
      leftOffset,
      rightOffset: 0,
      modalOpen: commandPaletteOpen || settingsOpen,
    });
  }, [browserState, commandPaletteOpen, settingsOpen, intentFeedback]);

  // Handle Ctrl+Tab and Cmd/Ctrl+1..9 when focus resides in the React chrome UI.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = IS_MAC ? e.metaKey : e.ctrlKey;
      if (e.ctrlKey && e.key === 'Tab') {
        e.preventDefault();
        void window.verbBrowser.submitIntent(e.shiftKey ? 'previous tab' : 'next tab');
        return;
      }
      if (mod && /^[1-9]$/.test(e.key) && browserState) {
        e.preventDefault();
        const idx = Number(e.key) - 1;
        const target =
          idx === 8
            ? browserState.tabs[browserState.tabs.length - 1]
            : browserState.tabs[idx];
        if (target) void window.verbBrowser.switchTab(target.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [browserState]);

  if (!browserState) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#111111] text-[#f5f5f5]">
        <span className="font-bold text-lg">
          verb<span className="text-[#A3E635]">.</span>
        </span>
      </div>
    );
  }

  const activeTab =
    browserState.tabs.find((t) => t.id === browserState.activeTabId) ?? null;
  const isVertical = browserState.settings.tabLayout === 'vertical';
  const showNewTabHome = !activeTab || activeTab.url === VERB_NEWTAB_URL;
  const showErrorView = Boolean(activeTab?.lastError);

  return (
    <div className="w-full h-full flex overflow-hidden">
      {isVertical && (
        <TabStrip
          tabs={browserState.tabs}
          groups={browserState.groups}
          activeTabId={browserState.activeTabId}
          layout="vertical"
          isPrivateWindow={browserState.isPrivateWindow}
          canReopenClosed={browserState.canReopenClosedTab}
          isMac={IS_MAC}
        />
      )}

      <div className="flex-1 flex flex-col min-w-0 h-full">
        {!isVertical && (
          <TabStrip
            tabs={browserState.tabs}
            groups={browserState.groups}
            activeTabId={browserState.activeTabId}
            layout="horizontal"
            isPrivateWindow={browserState.isPrivateWindow}
            canReopenClosed={browserState.canReopenClosedTab}
            isMac={IS_MAC}
          />
        )}

        <Toolbar
          activeTab={activeTab}
          settings={browserState.settings}
          feedback={intentFeedback}
          onClearFeedback={() => setIntentFeedback(null)}
          onOpenPalette={() => setCommandPaletteOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        {intentFeedback && (
          <div
            className="h-[34px] flex items-center justify-between px-4 border-b text-xs text-amber-400"
            style={{
              backgroundColor: 'var(--verb-surface)',
              borderColor: 'var(--verb-border)',
            }}
          >
            <span>{intentFeedback.message}</span>
            <button
              type="button"
              onClick={() => setIntentFeedback(null)}
              className="underline text-[11px]"
            >
              Dismiss
            </button>
          </div>
        )}

        {browserState.pendingPermission && (
          <PermissionBanner prompt={browserState.pendingPermission} />
        )}

        {browserState.findState.isOpen && (
          <FindBar
            activeMatchOrdinal={browserState.findState.activeMatchOrdinal}
            matches={browserState.findState.matches}
          />
        )}

        {showErrorView && activeTab?.lastError ? (
          <WebsiteErrorView
            error={activeTab.lastError}
            canGoBack={activeTab.canGoBack}
          />
        ) : showNewTabHome ? (
          <NewTabHome
            settings={browserState.settings}
            isPrivateWindow={browserState.isPrivateWindow}
            ollamaAvailable={browserState.ollamaStatus.available}
            isMac={IS_MAC}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        ) : (
          <div className="flex-1" aria-label="Webpage viewport container" />
        )}
      </div>

      {commandPaletteOpen && (
        <CommandPalette
          tabs={browserState.tabs}
          onClose={() => setCommandPaletteOpen(false)}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          state={browserState}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
