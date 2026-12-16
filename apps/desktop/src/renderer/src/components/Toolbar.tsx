import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bookmark,
  Columns2,
  Command,
  Download,
  History,
  Lock,
  Moon,
  PanelLeft,
  RotateCw,
  Settings,
  Shield,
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
  feedback: { kind: string; message: string } | null;
  onClearFeedback: () => void;
  onOpenPalette: () => void;
  onOpenPanel: (panel: ActivePanelId) => void;
}

export function Toolbar({
  activeTab,
  settings,
  bookmarks,
  splitView,
  readerActive,
  activeProfile,
  isPrivateWindow,
  feedback,
  onClearFeedback,
  onOpenPalette,
  onOpenPanel,
}: ToolbarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState('');
  const [isEditing, setIsEditing] = useState(false);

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
    return classifyIntent(draft, settings.searchEngine);
  }, [draft, settings.searchEngine]);

  const currentBookmark = useMemo(() => {
    if (!activeTab || !activeTab.url.startsWith('http')) return null;
    return bookmarks.find((b) => b.url === activeTab.url) ?? null;
  }, [activeTab, bookmarks]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onClearFeedback();
    const res = await window.verbBrowser.submitIntent(draft);
    if (res.kind === 'unsupported_ai' && res.message) {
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
    ? 'INTENT'
    : previewIntent.kind === 'command'
      ? 'CMD'
      : previewIntent.kind === 'url'
        ? 'URL'
        : previewIntent.kind === 'unsupported_ai'
          ? 'PHASE 3+'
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
        <span
          className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
            previewIntent?.kind === 'command'
              ? 'bg-[#A3E635] text-[#111111]'
              : previewIntent?.kind === 'unsupported_ai'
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
