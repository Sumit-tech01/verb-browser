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
import { SplitViewBar } from './components/SplitViewBar.js';
import { ReaderView } from './components/ReaderView.js';
import { ManagementModal } from './components/ManagementModal.js';
import { IntelligenceSidebar } from './components/IntelligenceSidebar.js';
import { AutopilotSidebar } from './components/AutopilotSidebar.js';
import { useVoiceBridge } from './voice/useVoiceBridge.js';
import {
  interruptVoiceAction,
  readAloudAction,
  startVoiceMode,
  stopVoiceSessionById,
  toggleVoiceConversation,
  toggleVoiceMute,
} from './voice/voice-actions.js';

const IS_MAC = navigator.userAgent.includes('Macintosh');
const AGENT_TERMINAL_STATES = new Set([
  'automation',
  'completed',
  'partially_completed',
  'failed',
  'cancelled',
  'interrupted',
]);

export function App() {
  useVoiceBridge();
  const {
    browserState,
    pulseSnapshot,
    assistantSnapshot,
    autopilotSnapshot,
    automationSnapshot,
    streamingTextByMessageId,
    sidebarOpen,
    sidebarMode,
    sidebarWidth,
    commandPaletteOpen,
    activePanel,
    intentFeedback,
    setBrowserState,
    setPulseSnapshot,
    setAssistantSnapshot,
    setAutopilotSnapshot,
    setAutomationSnapshot,
    appendStreamDelta,
    clearStreamDelta,
    setSidebarOpen,
    toggleSidebar,
    setSidebarWidth,
    setCommandPaletteOpen,
    setActivePanel,
    setIntentFeedback,
  } = useBrowserStore();

  useEffect(() => {
    void window.verbBrowser.getState().then(setBrowserState);
    void window.verbBrowser.getPulseSnapshot().then(setPulseSnapshot);
    void window.verbBrowser.getAssistantSnapshot().then(setAssistantSnapshot);
    void window.verbBrowser.getAutopilotSnapshot().then(setAutopilotSnapshot);

    const unsubState = window.verbBrowser.onStateChanged(setBrowserState);
    const unsubPulse = window.verbBrowser.onPulseSnapshot(setPulseSnapshot);
    const unsubAssistantSnap = window.verbBrowser.onAssistantSnapshot(setAssistantSnapshot);
    const unsubAutopilotSnap = window.verbBrowser.onAutopilotSnapshot(setAutopilotSnapshot);
    const unsubStream = window.verbBrowser.onAssistantStream((ev) => {
      if (ev.phase === 'delta' && ev.delta) {
        appendStreamDelta(ev.messageId, ev.delta);
      } else {
        clearStreamDelta(ev.messageId);
      }
    });
    const unsubFocus = window.verbBrowser.onUiFocus((target) => {
      if (target === 'palette') setCommandPaletteOpen(true);
      if (target === 'intelligence-open') setSidebarOpen(true, 'intelligence');
      if (target === 'intelligence-toggle') toggleSidebar('intelligence');
      if (target === 'autopilot-open') setSidebarOpen(true, 'autopilot');
      if (target === 'autopilot-toggle') toggleSidebar('autopilot');
      if (target === 'voice-toggle') {
        setActivePanel('voice');
        void toggleVoiceConversation('shortcut');
      }
      if (target === 'voice-push-to-talk') {
        setActivePanel('voice');
        void startVoiceMode('push_to_talk', { trigger: 'push_to_talk' });
      }
      if (target === 'voice-dictation') {
        setActivePanel('voice');
        void startVoiceMode('dictation', { trigger: 'shortcut' });
      }
      if (target === 'voice-notes') {
        setActivePanel('voice');
        void startVoiceMode('notes', { trigger: 'shortcut' });
      }
      if (target === 'voice-read-aloud') {
        setActivePanel('voice');
        void readAloudAction('selection');
      }
      if (target === 'voice-mute') {
        void toggleVoiceMute();
      }
      if (target === 'voice-stop') {
        const snap = useBrowserStore.getState().voiceSnapshot;
        if (snap?.sessionId) void stopVoiceSessionById(snap.sessionId);
        else void interruptVoiceAction();
      }
    });
    const unsubPanel = window.verbBrowser.onOpenPanel((panel) => {
      setActivePanel(panel);
    });
    const onFeedback = (ev: Event) => {
      const detail = (ev as CustomEvent<{ kind: string; message: string }>).detail;
      if (detail) setIntentFeedback(detail);
    };
    window.addEventListener('verb:intent-feedback', onFeedback);

    return () => {
      unsubState();
      unsubPulse();
      unsubAssistantSnap();
      unsubAutopilotSnap();
      unsubStream();
      unsubFocus();
      unsubPanel();
      window.removeEventListener('verb:intent-feedback', onFeedback);
    };
  }, [
    setBrowserState,
    setPulseSnapshot,
    setAssistantSnapshot,
    setAutopilotSnapshot,
    appendStreamDelta,
    clearStreamDelta,
    setSidebarOpen,
    toggleSidebar,
    setCommandPaletteOpen,
    setActivePanel,
    setIntentFeedback,
  ]);

  useEffect(() => {
    if (!browserState) return;
    document.documentElement.setAttribute('data-theme', browserState.settings.theme);
    document.documentElement.setAttribute(
      'data-reduced-motion',
      String(browserState.settings.reducedMotion)
    );
  }, [browserState]);

  const showBookmarksBar = Boolean(
    browserState?.settings.showBookmarksBar && browserState.bookmarks.length > 0
  );
  const agentActiveTask = autopilotSnapshot?.activeTask ?? null;
  const agentRunning = Boolean(
    agentActiveTask && !AGENT_TERMINAL_STATES.has(agentActiveTask.state)
  );

  // Keep Chromium WebContentsView inset bounds aligned with React chrome layout.
  useEffect(() => {
    if (!browserState) return;
    const isVertical = browserState.settings.tabLayout === 'vertical';
    const showFind = browserState.findState.isOpen;
    const showPerm = Boolean(browserState.pendingPermission);
    const showFeedback = Boolean(intentFeedback);
    const showRecovery = browserState.crashRecoveryAvailable;
    const showGuardBanner = Boolean(browserState.safeMode || browserState.lockdownActive);
    const showSplitBar = browserState.splitView.enabled;

    const topOffset =
      (isVertical ? 46 : 38 + 46) +
      (showBookmarksBar ? 28 : 0) +
      (showRecovery ? 38 : 0) +
      (showFeedback ? 34 : 0) +
      (showGuardBanner ? 30 : 0) +
      (agentRunning ? 28 : 0) +
      (showPerm ? 42 : 0) +
      (showFind ? 40 : 0) +
      (showSplitBar ? 30 : 0);
    const leftOffset = isVertical ? 232 : 0;
    const rightOffset = sidebarOpen && !browserState.isFullscreen ? sidebarWidth : 0;

    void window.verbBrowser.setLayoutInsets({
      topOffset,
      leftOffset,
      rightOffset,
      modalOpen: commandPaletteOpen || activePanel !== null,
    });
  }, [
    browserState,
    showBookmarksBar,
    agentRunning,
    sidebarOpen,
    sidebarWidth,
    commandPaletteOpen,
    activePanel,
    intentFeedback,
  ]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = IS_MAC ? e.metaKey : e.ctrlKey;
      if (mod && e.shiftKey && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        toggleSidebar('intelligence');
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        toggleSidebar('autopilot');
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        toggleSidebar('automation');
        return;
      }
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
  const showReader = Boolean(browserState.readerArticle);
  const showSplit = browserState.splitView.enabled && !showReader;
  const showNewTabHome = !showReader && !showSplit && (!activeTab || activeTab.url === VERB_NEWTAB_URL);
  const showErrorView = !showReader && !showSplit && Boolean(activeTab?.lastError);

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
          activeProfile={browserState.activeProfile}
          activeWorkspace={browserState.activeWorkspace}
          workspaces={browserState.workspaces}
          onOpenPanel={setActivePanel}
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
            activeProfile={browserState.activeProfile}
            activeWorkspace={browserState.activeWorkspace}
            workspaces={browserState.workspaces}
            onOpenPanel={setActivePanel}
          />
        )}

        <Toolbar
          activeTab={activeTab}
          settings={browserState.settings}
          bookmarks={browserState.bookmarks}
          splitView={browserState.splitView}
          readerActive={Boolean(browserState.readerArticle?.available)}
          activeProfile={browserState.activeProfile}
          isPrivateWindow={browserState.isPrivateWindow}
          intelligenceOpen={sidebarOpen && sidebarMode === 'intelligence'}
          autopilotOpen={sidebarOpen && sidebarMode === 'autopilot'}
          agentRunning={agentRunning}
          feedback={intentFeedback}
          onClearFeedback={() => setIntentFeedback(null)}
          onOpenPalette={() => setCommandPaletteOpen(true)}
          onOpenPanel={setActivePanel}
          onToggleIntelligence={() => toggleSidebar('intelligence')}
          onToggleAutopilot={() => toggleSidebar('autopilot')}
        />

        {showBookmarksBar && (
          <div
            className="h-[28px] shrink-0 flex items-center gap-1.5 px-3 border-b overflow-x-auto tab-scroll text-[11px]"
            style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
          >
            {browserState.bookmarks.slice(0, 16).map((bm) => (
              <button
                key={bm.id}
                type="button"
                onClick={() => void window.verbBrowser.submitIntent(bm.url)}
                className="px-2 py-0.5 rounded hover:bg-[var(--verb-surface-elevated)] truncate max-w-[150px] text-[var(--verb-text-muted)] hover:text-[var(--verb-text)] shrink-0"
                title={bm.url}
              >
                {bm.title}
              </button>
            ))}
          </div>
        )}

        {browserState.crashRecoveryAvailable && (
          <div
            className="h-[38px] shrink-0 flex items-center justify-between px-4 border-b text-xs"
            style={{ backgroundColor: 'var(--verb-surface)', borderColor: 'var(--verb-border)' }}
          >
            <span className="text-amber-400">
              Verb closed unexpectedly. Restore your previous session?
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void window.verbBrowser.restoreSession()}
                className="h-6 px-2.5 rounded bg-[#A3E635] text-[#111111] font-semibold"
              >
                Restore Session
              </button>
              <button
                type="button"
                onClick={() => void window.verbBrowser.dismissRecovery()}
                className="h-6 px-2.5 rounded border"
                style={{ borderColor: 'var(--verb-border)' }}
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {intentFeedback && (
          <div
            className="h-[34px] shrink-0 flex items-center justify-between px-4 border-b text-xs text-amber-400"
            style={{ backgroundColor: 'var(--verb-surface)', borderColor: 'var(--verb-border)' }}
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

        {agentRunning && agentActiveTask && (
          <div
            className="h-[28px] shrink-0 flex items-center justify-between px-3 border-b text-[11px] bg-[#A3E635]/10 text-[#A3E635]"
            style={{ borderColor: 'var(--verb-border)' }}
          >
            <span className="font-mono truncate">
              AUTOPILOT UNDER CONTROL • {agentActiveTask.state.toUpperCase()} • Step{' '}
              {agentActiveTask.stepCount}/{agentActiveTask.maxSteps}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void window.verbBrowser.takeoverAutopilotManual(agentActiveTask.taskId)}
                className="underline font-semibold"
              >
                Take Over
              </button>
              <button
                type="button"
                onClick={() => void window.verbBrowser.cancelAutopilotTask(agentActiveTask.taskId)}
                className="text-red-400 font-semibold"
              >
                Stop
              </button>
            </div>
          </div>
        )}

        {(browserState.safeMode || browserState.lockdownActive) && (
          <div
            className={`h-[30px] shrink-0 flex items-center justify-between px-3 border-b text-[11px] font-semibold ${
              browserState.lockdownActive
                ? 'bg-red-500/15 text-red-400'
                : 'bg-amber-500/15 text-amber-300'
            }`}
            style={{ borderColor: 'var(--verb-border)' }}
          >
            <span>
              {browserState.lockdownActive
                ? 'EMERGENCY AGENT LOCKDOWN ACTIVE — All autonomous execution halted.'
                : 'SAFE MODE ACTIVE — Browsing enabled; AI & Autopilot disabled.'}
            </span>
            <button
              type="button"
              onClick={() => setActivePanel('guard')}
              className="underline text-[11px]"
            >
              Open Verb Guard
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

        {showReader && browserState.readerArticle ? (
          <ReaderView
            article={browserState.readerArticle}
            settings={browserState.settings.reader}
          />
        ) : showSplit ? (
          <SplitViewBar
            splitView={browserState.splitView}
            tabs={browserState.tabs}
            leftOffset={isVertical ? 232 : 0}
          />
        ) : showErrorView && activeTab?.lastError ? (
          <WebsiteErrorView
            error={activeTab.lastError}
            canGoBack={activeTab.canGoBack}
          />
        ) : showNewTabHome ? (
          <NewTabHome
            settings={browserState.settings}
            activeProfile={browserState.activeProfile}
            activeWorkspace={browserState.activeWorkspace}
            isPrivateWindow={browserState.isPrivateWindow}
            ollamaAvailable={browserState.ollamaStatus.available}
            isMac={IS_MAC}
            onOpenPanel={setActivePanel}
          />
        ) : (
          <div className="flex-1" aria-label="Webpage viewport container" />
        )}
      </div>

      {!browserState.isFullscreen && sidebarMode === 'intelligence' && (
        <IntelligenceSidebar
          open={sidebarOpen}
          width={sidebarWidth}
          snapshot={assistantSnapshot}
          pulseSnapshot={pulseSnapshot}
          tabs={browserState.tabs}
          activeTabId={browserState.activeTabId}
          streamingTextByMessageId={streamingTextByMessageId}
          onClose={() => setSidebarOpen(false)}
          onWidthChange={setSidebarWidth}
          onOpenPanel={setActivePanel}
        />
      )}

      {!browserState.isFullscreen && sidebarMode === 'autopilot' && (
        <AutopilotSidebar
          open={sidebarOpen}
          width={sidebarWidth}
          snapshot={autopilotSnapshot}
          tabs={browserState.tabs}
          activeTabId={browserState.activeTabId}
          onClose={() => setSidebarOpen(false)}
          onWidthChange={setSidebarWidth}
          onSwitchToIntelligence={() => setSidebarOpen(true, 'intelligence')}
        />
      )}

      {!browserState.isFullscreen && sidebarMode === 'automation' && (
        <div className="bg-white rounded-lg p-4 shadow-sm max-w-sm">
          <h3 className="text-sm font-medium text-muted-foreground mb-2">Automation Studio</h3>
          <button
            onClick={() => window.verbBrowser.workflowEditorRun()}
            className="w-full py-2 px-3 rounded border bg-[var(--verb-primary)] text-sm text-white mb-2 hover:bg-[var(--verb-primary-hover)]"
          >
            Run Workflow
          </button>
          <button
            onClick={() => window.verbBrowser.workflowEditorNew()}
            className="w-full py-2 px-3 rounded border bg-[var(--verb-secondary)] text-sm text-white mb-2 hover:bg-[var(--verb-secondary-hover)]"
          >
            New Workflow
          </button>
        </div>
      )}

      {commandPaletteOpen && (
        <CommandPalette
          tabs={browserState.tabs}
          onClose={() => setCommandPaletteOpen(false)}
        />
      )}

      {activePanel && (
        <ManagementModal
          activePanel={activePanel}
          state={browserState}
          onSelectPanel={setActivePanel}
          onClose={() => setActivePanel(null)}
        />
      )}
    </div>
  );
}
