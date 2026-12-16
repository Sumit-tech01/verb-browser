import { useState } from 'react';
import {
  Activity,
  ArrowRight,
  Bookmark,
  ExternalLink,
  History,
  Layers,
  Moon,
  Plus,
  Shield,
  Sun,
  Trash2,
} from 'lucide-react';
import type {
  ActivePanelId,
  BrowserSettings,
  HomepageShortcut,
  ProfileRecord,
  WorkspaceRecord,
} from '@verb/shared-types';

interface NewTabHomeProps {
  settings: BrowserSettings;
  activeProfile: ProfileRecord;
  activeWorkspace: WorkspaceRecord;
  isPrivateWindow: boolean;
  ollamaAvailable: boolean;
  isMac: boolean;
  onOpenPanel: (panel: ActivePanelId) => void;
}

export function NewTabHome({
  settings,
  activeProfile,
  activeWorkspace,
  isPrivateWindow,
  ollamaAvailable,
  isMac,
  onOpenPanel,
}: NewTabHomeProps) {
  const [query, setQuery] = useState('');
  const [addingShortcut, setAddingShortcut] = useState(false);
  const [scTitle, setScTitle] = useState('');
  const [scUrl, setScUrl] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const modKey = isMac ? '⌘' : 'Ctrl';

  const submitQuery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setNotice(null);
    const res = await window.verbBrowser.submitIntent(query);
    if (res.kind === 'unsupported_ai' && res.message) {
      setNotice(res.message);
    }
  };

  const addShortcut = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scTitle.trim() || !scUrl.trim()) return;
    const normalized = scUrl.includes('://') ? scUrl.trim() : `https://${scUrl.trim()}`;
    const next: HomepageShortcut[] = [
      ...settings.shortcuts,
      { id: `sc-${Date.now()}`, title: scTitle.trim(), url: normalized },
    ];
    await window.verbBrowser.updateSettings({ shortcuts: next });
    setScTitle('');
    setScUrl('');
    setAddingShortcut(false);
  };

  const removeShortcut = async (id: string) => {
    await window.verbBrowser.updateSettings({
      shortcuts: settings.shortcuts.filter((s) => s.id !== id),
    });
  };

  return (
    <div
      className="flex-1 overflow-y-auto px-6 py-10 flex flex-col items-center"
      style={{ backgroundColor: 'var(--verb-bg)', color: 'var(--verb-text)' }}
    >
      <div className="w-full max-w-[680px] space-y-9">
        <header className="space-y-2">
          <div className="flex items-center justify-between">
            <h1 className="text-4xl font-bold tracking-tight">
              verb<span className="text-[#A3E635]">.</span>
            </h1>
            {isPrivateWindow ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-400 text-xs font-mono">
                <Shield className="w-3.5 h-3.5" /> Private Session — History &amp; Cookies Isolated
              </span>
            ) : (
              <span className="text-xs font-mono text-[var(--verb-text-muted)]">
                Profile: {activeProfile.name} · Space: {activeWorkspace.name}
              </span>
            )}
          </div>
          <p className="text-sm text-[var(--verb-text-muted)]">
            The browser that does.{' '}
            <span className="opacity-75">
              Phase 3 Local AI Foundation ·{' '}
              {ollamaAvailable ? 'Local Ollama detected' : 'Local AI offline (browsing unaffected)'}
            </span>
          </p>
        </header>

        <form onSubmit={(e) => void submitQuery(e)} className="space-y-2">
          <div
            className="flex items-center gap-2 h-12 px-4 rounded-xl border focus-within:border-[#A3E635] transition-colors"
            style={{
              backgroundColor: 'var(--verb-surface)',
              borderColor: 'var(--verb-border)',
            }}
          >
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Navigate to a URL, search, or run a command (e.g. 'open bookmarks', 'split this window')"
              className="flex-1 bg-transparent outline-none text-sm text-[var(--verb-text)] placeholder:text-[var(--verb-text-muted)]"
              autoFocus
            />
            <button
              type="submit"
              className="h-8 px-3 rounded-lg bg-[#A3E635] text-[#111111] font-semibold text-xs inline-flex items-center gap-1 cursor-pointer"
            >
              Go <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {notice && <p className="text-xs text-amber-400 px-1">{notice}</p>}
        </form>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--verb-text-muted)]">
              Shortcuts
            </h2>
            <button
              type="button"
              onClick={() => setAddingShortcut(!addingShortcut)}
              className="inline-flex items-center gap-1 text-xs text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
            >
              <Plus className="w-3.5 h-3.5" /> Add shortcut
            </button>
          </div>

          {addingShortcut && (
            <form
              onSubmit={(e) => void addShortcut(e)}
              className="flex flex-wrap gap-2 p-3 rounded-lg border"
              style={{ backgroundColor: 'var(--verb-surface)', borderColor: 'var(--verb-border)' }}
            >
              <input
                type="text"
                placeholder="Label (e.g. Docs)"
                value={scTitle}
                onChange={(e) => setScTitle(e.target.value)}
                className="flex-1 min-w-[140px] h-8 px-2.5 rounded border bg-transparent text-xs outline-none"
                style={{ borderColor: 'var(--verb-border)' }}
              />
              <input
                type="text"
                placeholder="URL (e.g. https://react.dev)"
                value={scUrl}
                onChange={(e) => setScUrl(e.target.value)}
                className="flex-1 min-w-[200px] h-8 px-2.5 rounded border bg-transparent text-xs outline-none"
                style={{ borderColor: 'var(--verb-border)' }}
              />
              <button
                type="submit"
                className="h-8 px-3 rounded bg-[#A3E635] text-[#111111] font-semibold text-xs"
              >
                Save
              </button>
            </form>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {settings.shortcuts.map((sc) => (
              <div
                key={sc.id}
                className="group relative flex items-center justify-between p-3 rounded-lg border hover:border-[#A3E635] transition-colors cursor-pointer"
                style={{ backgroundColor: 'var(--verb-surface)', borderColor: 'var(--verb-border)' }}
                onClick={() => void window.verbBrowser.submitIntent(sc.url)}
              >
                <div className="min-w-0">
                  <div className="font-medium text-xs truncate">{sc.title}</div>
                  <div className="text-[11px] text-[var(--verb-text-muted)] truncate">
                    {sc.url.replace(/^https?:\/\//, '')}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void removeShortcut(sc.id);
                  }}
                  className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)]"
                  title="Remove shortcut"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </section>

        {!isPrivateWindow && settings.recentSites.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--verb-text-muted)]">
              Recent Sites
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {settings.recentSites.slice(0, 6).map((site) => (
                <button
                  key={site.url}
                  type="button"
                  onClick={() => void window.verbBrowser.submitIntent(site.url)}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left hover:border-[#A3E635] transition-colors"
                  style={{ backgroundColor: 'var(--verb-surface)', borderColor: 'var(--verb-border)' }}
                >
                  <span className="truncate text-xs font-medium">{site.title}</span>
                  <ExternalLink className="w-3 h-3 shrink-0 text-[var(--verb-text-muted)]" />
                </button>
              ))}
            </div>
          </section>
        )}

        <section
          className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t text-xs text-[var(--verb-text-muted)]"
          style={{ borderColor: 'var(--verb-border)' }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenPanel('history')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border hover:text-[var(--verb-text)]"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              <History className="w-3.5 h-3.5" /> History
            </button>
            <button
              type="button"
              onClick={() => onOpenPanel('bookmarks')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border hover:text-[var(--verb-text)]"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              <Bookmark className="w-3.5 h-3.5" /> Bookmarks
            </button>
            <button
              type="button"
              onClick={() => onOpenPanel('spaces')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border hover:text-[var(--verb-text)]"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              <Layers className="w-3.5 h-3.5" /> Spaces
            </button>
            <button
              type="button"
              onClick={() => onOpenPanel('pulse')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border hover:text-[var(--verb-text)]"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              <Activity className="w-3.5 h-3.5 text-[#A3E635]" /> Verb Pulse
            </button>
            <button
              type="button"
              onClick={() => void window.verbBrowser.openPrivateWindow()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border hover:text-[var(--verb-text)]"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              <Shield className="w-3.5 h-3.5" /> Private
            </button>
            <button
              type="button"
              onClick={() =>
                void window.verbBrowser.updateSettings({
                  theme: settings.theme === 'dark' ? 'light' : 'dark',
                })
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border hover:text-[var(--verb-text)]"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              {settings.theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>

          <div className="flex flex-wrap gap-3 font-mono text-[11px]">
            <span>{modKey}+T Tab</span>
            <span>{modKey}+D Bookmark</span>
            <span>{modKey}+K Commands</span>
            <span>{modKey}+F Find</span>
          </div>
        </section>
      </div>
    </div>
  );
}
