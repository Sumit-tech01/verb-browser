import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bookmark,
  Bot,
  Columns2,
  Command,
  Download,
  History,
  Lock,
  Mic,
  Moon,
  PanelLeft,
  RotateCw,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  X,
} from 'lucide-react';
import { classifyIntent } from '@verb/intent-engine';
import {
  VERB_NEWTAB_URL,
  type ActivePanelId,
  type BookmarkItem,
  type BrowserSettings,
  type ProfileRecord,
  type SplitViewState,
  type TabSnapshot,
} from '@verb/shared-types';

interface ToolbarProps {
  activeTab: TabSnapshot | null;
  settings: BrowserSettings;
  bookmarks: BookmarkItem[];
  splitView: SplitViewState;
  readerActive: boolean;
  activeProfile: ProfileRecord;
  isPrivateWindow: boolean;
  intelligenceOpen: boolean;
  autopilotOpen: boolean;
  agentRunning: boolean;
  feedback: { kind: string; message: string } | null;
  onClearFeedback: () => void;
  onOpenPalette: () => void;
  onOpenPanel: (panel: ActivePanelId) => void;
  onToggleIntelligence: () => void;
  onToggleAutopilot: () => void;
  onToggleAutomation: () => void;
}

export function Toolbar({
  activeTab,
  settings,
  bookmarks,
  splitView,
  readerActive,
  activeProfile,
  isPrivateWindow,
  intelligenceOpen,
  autopilotOpen,
  automationOpen,
  agentRunning,
  feedback,
  onClearFeedback,
  onOpenPalette,
  onOpenPanel,
  onToggleIntelligence,
  onToggleAutopilot,
}: ToolbarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [intentMode, setIntentMode] = useState<'auto' | 'navigate' | 'search' | 'ask' | 'act'>('auto');

  const displayedUrl =
    !activeTab || activeTab.url === VERB_NEWTAB_URL ? '' : activeTab.url;

  useEffect(() => {
    if (!isEditing) {
      setDraft(displayedUrl);
    }
  }, [displayedUrl, isEditing]);

  useEffect(() => {
    return window.verbBrowser.onUiFocus((target) => {
      if (target === 'intent') {
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    });
  }, []);

  const previewIntent = useMemo(() => {
    if (!draft.trim()) return null;
    return classifyIntent(draft, settings.searchEngine, intentMode);
  }, [draft, settings.searchEngine, intentMode]);

  const currentBookmark = useMemo(() => {
    if (!activeTab || !activeTab.url.startsWith('http')) return null;
    return bookmarks.find((b) => b.url === activeTab.url) ?? null;
  }, [activeTab, bookmarks]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onClearFeedback();
    const res = await window.verbBrowser.submitIntent(draft, undefined, intentMode);
    if ((res.kind === 'unsupported_ai' || res.kind === 'act_unavailable') && res.message) {
      window.dispatchEvent(
        new CustomEvent('verb:intent-feedback', { detail: { kind: res.kind, message: res.message } })
      );
    } else {
      setIsEditing(false);
      inputRef.current?.blur();
    }
  };

  const toggleBookmarkCurrent = async () => {
    if (!activeTab || !activeTab.url.startsWith('http')) return;
    if (currentBookmark) {
      await window.verbBrowser.deleteBookmark(currentBookmark.id);
    } else {
      await window.verbBrowser.createBookmark({
        title: activeTab.title || activeTab.url,
        url: activeTab.url,
        faviconUrl: activeTab.faviconUrl,
      });
    }
  };

  const badgeText = !previewIntent
    ? intentMode.toUpperCase()
    : previewIntent.kind === 'command'
      ? 'CMD'
      : previewIntent.kind === 'url'
        ? 'NAV'
        : previewIntent.kind === 'ask'
          ? 'ASK'
          : previewIntent.kind === 'act'
            ? 'ACT'
            : previewIntent.kind === 'act_unavailable'
              ? 'ACT (LOCKED)'
              : previewIntent.kind === 'unsupported_ai'
                ? 'BLOCKED'
                : 'SEARCH';

  const zoomPct = Math.round((activeTab?.zoomFactor ?? 1) * 100);

  return (
    <div
      className="h-[46px] flex items-center gap-1.5 px-3 border-b select-none"
      style={{
        backgroundColor: 'var(--verb-bg)',
        borderColor: 'var(--verb-border)',
      }}
    >
      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={!activeTab?.canGoBack}
          onClick={() => void window.verbBrowser.goBack()}
          className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] disabled:opacity-30"
          title="Back"
          aria-label="Back"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          disabled={!activeTab?.canGoForward}
          onClick={() => void window.verbBrowser.goForward()}
          className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] disabled:opacity-30"
          title="Forward"
          aria-label="Forward"
        >
          <ArrowRight className="w-4 h-4" />
        </button>
        {activeTab?.isLoading ? (
          <button
            type="button"
            onClick={() => void window.verbBrowser.stopLoading()}
            className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)]"
            title="Stop loading"
            aria-label="Stop loading"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            disabled={!activeTab || activeTab.url === VERB_NEWTAB_URL}
            onClick={() => void window.verbBrowser.reload()}
            className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] disabled:opacity-30"
            title="Reload (Cmd/Ctrl+R)"
            aria-label="Reload"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex-1 flex items-center gap-2 h-8 px-2.5 rounded-lg border focus-within:border-[#A3E635] transition-colors min-w-0"
        style={{
          backgroundColor: 'var(--verb-surface)',
          borderColor: 'var(--verb-border)',
        }}
      >
        <select
          aria-label="Intent mode"
          value={intentMode}
          onChange={(e) =>
            setIntentMode(e.target.value as 'auto' | 'navigate' | 'search' | 'ask' | 'act')
          }
          className="h-5 px-1 rounded text-[10px] font-mono bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] outline-none cursor-pointer shrink-0"
          title="Verb Intent mode (Navigate, Search, Ask, Act)"
        >
          <option value="auto">AUTO</option>
          <option value="navigate">NAV</option>
          <option value="search">SEARCH</option>
          <option value="ask">ASK</option>
          <option value="act">ACT</option>
        </select>

        <span
          className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
            previewIntent?.kind === 'command' ||
            previewIntent?.kind === 'ask' ||
            previewIntent?.kind === 'act'
              ? 'bg-[#A3E635] text-[#111111]'
              : previewIntent?.kind === 'unsupported_ai' || previewIntent?.kind === 'act_unavailable'
                ? 'bg-amber-500/20 text-amber-400'
                : 'bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)]'
          }`}
        >
          {badgeText}
        </span>

        <input
          ref={inputRef}
          type="text"
          value={draft}
          onFocus={(e) => {
            setIsEditing(true);
            e.currentTarget.select();
          }}
          onBlur={() => setIsEditing(false)}
          onChange={(e) => {
            setDraft(e.target.value);
            if (feedback) onClearFeedback();
          }}
          placeholder="Enter URL, search, or command (e.g. 'open github.com', 'show my history')"
          className="flex-1 min-w-0 bg-transparent outline-none text-[13px] text-[var(--verb-text)] placeholder:text-[var(--verb-text-muted)]"
          aria-label="Verb Intent address and command bar"
        />

        {zoomPct !== 100 && (
          <button
            type="button"
            onClick={() => void window.verbBrowser.setZoom('reset')}
            className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
            title="Reset zoom"
          >
            {zoomPct}%
          </button>
        )}

        {activeTab && activeTab.url.startsWith('http') && (
          <button
            type="button"
            onClick={() => void toggleBookmarkCurrent()}
            className={`p-1 rounded hover:bg-[var(--verb-surface-elevated)] ${
              currentBookmark ? 'text-[#A3E635]' : 'text-[var(--verb-text-muted)]'
            }`}
            title={currentBookmark ? 'Remove bookmark' : 'Bookmark this page (Cmd/Ctrl+D)'}
            aria-label="Bookmark this page"
          >
            <Star className="w-3.5 h-3.5" fill={currentBookmark ? 'currentColor' : 'none'} />
          </button>
        )}
      </form>

      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onClick={() =>
            void (readerActive
              ? window.verbBrowser.closeReaderMode()
              : window.verbBrowser.openReaderMode())
          }
          className={`h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] ${
            readerActive ? 'text-[#A3E635]' : 'text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]'
          }`}
          title="Reader Mode"
          aria-label="Reader Mode"
        >
          <BookOpen className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() =>
            void (splitView.enabled
              ? window.verbBrowser.closeSplitView()
              : window.verbBrowser.openSplitView())
          }
          className={`h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] ${
            splitView.enabled ? 'text-[#A3E635]' : 'text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]'
          }`}
          title="Toggle Split View"
          aria-label="Toggle Split View"
        >
          <Columns2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onOpenPanel('bookmarks')}
          className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
          title="Bookmarks"
          aria-label="Bookmarks"
        >
          <Bookmark className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onOpenPanel('history')}
          className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
          title="History"
          aria-label="History"
        >
          <History className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onOpenPanel('downloads')}
          className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
          title="Downloads"
          aria-label="Downloads"
        >
          <Download className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onToggleIntelligence}
          className={`h-7 px-2 inline-flex items-center gap-1 rounded-md text-xs font-medium transition-colors ${
            intelligenceOpen
              ? 'bg-[#A3E635] text-[#111111]'
              : 'hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[#A3E635]'
          }`}
          title="Toggle Verb Intelligence Sidebar (Cmd/Ctrl+Shift+I)"
          aria-label="Verb Intelligence"
        >
          <Sparkles className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onToggleAutopilot}
          className={`relative h-7 px-2 inline-flex items-center gap-1 rounded-md text-xs font-medium transition-colors ${
            autopilotOpen
              ? 'bg-[#A3E635] text-[#111111]'
              : 'hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[#A3E635]'
          }`}
          title="Toggle Verb Autopilot Sidebar (Cmd/Ctrl+Shift+A)"
          aria-label="Verb Autopilot"
        >
          <Bot className="w-3.5 h-3.5" />
          {agentRunning && (
            <span
              aria-label="Autopilot Running"
              className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse"
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => onOpenPanel('voice')}
          className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[#A3E635]"
          title="Verb Voice — Local Voice, Dictation, Notes & Read Aloud"
          aria-label="Verb Voice"
        >
          <Mic className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onOpenPanel('guard')}
          className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[#A3E635]"
          title="Verb Guard (Policy, Trust & Audit)"
          aria-label="Verb Guard"
        >
          <ShieldCheck className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onOpenPanel('pulse')}
          className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[#A3E635]"
          title="Verb Pulse (Local AI & Model Center)"
          aria-label="Verb Pulse"
        >
          <Activity className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onOpenPanel('privacy')}
          className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
          title="Privacy Center"
          aria-label="Privacy Center"
        >
          <Lock className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onOpenPalette}
          className="h-7 px-1.5 inline-flex items-center gap-1 rounded-md border text-xs text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
          style={{ backgroundColor: 'var(--verb-surface)', borderColor: 'var(--verb-border)' }}
          title="Command Palette (Cmd/Ctrl+K)"
        >
          <Command className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() =>
            void window.verbBrowser.updateSettings({
              tabLayout: settings.tabLayout === 'horizontal' ? 'vertical' : 'horizontal',
            })
          }
          className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
          title="Toggle tab layout"
          aria-label="Toggle tab layout"
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() =>
            void window.verbBrowser.updateSettings({
              theme: settings.theme === 'dark' ? 'light' : 'dark',
            })
          }
          className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
          title="Toggle theme"
          aria-label="Toggle theme"
        >
          {settings.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={() => void window.verbBrowser.openPrivateWindow()}
          className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
          title="New Private Window"
          aria-label="New Private Window"
        >
          <Shield className="w-4 h-4" />
        </button>

        {!isPrivateWindow && (
          <button
            type="button"
            onClick={() => onOpenPanel('profiles')}
            className="h-7 px-2 inline-flex items-center gap-1.5 rounded-md border text-[11px] font-medium hover:bg-[var(--verb-surface-elevated)]"
            style={{ borderColor: 'var(--verb-border)' }}
            title="Switch or Manage Profiles"
          >
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: activeProfile.color }}
            />
            <span className="hidden lg:inline max-w-[80px] truncate">{activeProfile.name}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onOpenPanel('settings')}
          className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
          title="Settings"
          aria-label="Settings"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
