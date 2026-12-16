import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Command,
  Moon,
  PanelLeft,
  RotateCw,
  Settings,
  Shield,
  Sun,
  X,
} from 'lucide-react';
import { classifyIntent } from '@verb/intent-engine';
import {
  VERB_NEWTAB_URL,
  type BrowserSettings,
  type TabSnapshot,
} from '@verb/shared-types';

interface ToolbarProps {
  activeTab: TabSnapshot | null;
  settings: BrowserSettings;
  feedback: { kind: string; message: string } | null;
  onClearFeedback: () => void;
  onOpenPalette: () => void;
  onOpenSettings: () => void;
}

export function Toolbar({
  activeTab,
  settings,
  feedback,
  onClearFeedback,
  onOpenPalette,
  onOpenSettings,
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onClearFeedback();
    const res = await window.verbBrowser.submitIntent(draft);
    if (res.kind === 'unsupported_ai' && res.message) {
      // Surface notice politely without fabricating execution or running an unrelated search.
      window.dispatchEvent(
        new CustomEvent('verb:intent-feedback', { detail: { kind: res.kind, message: res.message } })
      );
    } else {
      setIsEditing(false);
      inputRef.current?.blur();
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
      className="h-[46px] flex items-center gap-2 px-3 border-b select-none"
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
        className="flex-1 flex items-center gap-2 h-8 px-2.5 rounded-lg border focus-within:border-[#A3E635] transition-colors"
        style={{
          backgroundColor: 'var(--verb-surface)',
          borderColor: 'var(--verb-border)',
        }}
      >
        <span
          className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded ${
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
          onBlur={() => {
            setIsEditing(false);
          }}
          onChange={(e) => {
            setDraft(e.target.value);
            if (feedback) onClearFeedback();
          }}
          placeholder="Enter URL, search query, or command (e.g. 'open github.com', 'enable dark mode')"
          className="flex-1 bg-transparent outline-none text-[13px] text-[var(--verb-text)] placeholder:text-[var(--verb-text-muted)]"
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
      </form>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onOpenPalette}
          className="h-7 px-2 inline-flex items-center gap-1 rounded-md border text-xs text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
          style={{
            backgroundColor: 'var(--verb-surface)',
            borderColor: 'var(--verb-border)',
          }}
          title="Command Palette & Tab Search (Cmd/Ctrl+K)"
        >
          <Command className="w-3.5 h-3.5" />
          <span className="hidden md:inline font-mono text-[11px]">K</span>
        </button>

        <button
          type="button"
          onClick={() =>
            void window.verbBrowser.updateSettings({
              tabLayout: settings.tabLayout === 'horizontal' ? 'vertical' : 'horizontal',
            })
          }
          className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
          title={`Switch to ${settings.tabLayout === 'horizontal' ? 'vertical' : 'horizontal'} tabs`}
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
          title={`Switch to ${settings.theme === 'dark' ? 'light' : 'dark'} theme`}
          aria-label="Toggle theme"
        >
          {settings.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={() => void window.verbBrowser.openPrivateWindow()}
          className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
          title="New Private Window (Cmd/Ctrl+Shift+N)"
          aria-label="New Private Window"
        >
          <Shield className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
          title="Settings & System Info"
          aria-label="Settings"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
