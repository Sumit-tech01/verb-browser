import { useEffect, useMemo, useRef, useState } from 'react';
import { Globe, Terminal } from 'lucide-react';
import type { TabSnapshot } from '@verb/shared-types';

interface CommandPaletteProps {
  tabs: TabSnapshot[];
  onClose: () => void;
}

const QUICK_COMMANDS = [
  { label: 'New Tab', input: 'open a new tab' },
  { label: 'Close Current Tab', input: 'close this tab' },
  { label: 'Close All Other Tabs', input: 'close all other tabs' },
  { label: 'Show History', input: 'show my history' },
  { label: 'Open Bookmarks', input: 'open bookmarks' },
  { label: 'Bookmark This Page', input: 'bookmark this page' },
  { label: 'Show Downloads', input: 'show my downloads' },
  { label: 'Open Reader Mode', input: 'open reader mode' },
  { label: 'Split This Window', input: 'split this window' },
  { label: 'Toggle Verb Intelligence', input: 'open verb intelligence' },
  { label: 'Toggle Verb Autopilot', input: 'open verb autopilot' },
  { label: 'Open Verb Pulse', input: 'open verb pulse' },
  { label: 'Open Privacy Center', input: 'open privacy settings' },
  { label: 'Safe Mode: Open Verb Guard', input: 'open privacy settings' },
  { label: 'Restore Last Session', input: 'restore my last session' },
  { label: 'Switch to Vertical Tabs', input: 'use vertical tabs' },
  { label: 'Switch to Horizontal Tabs', input: 'use horizontal tabs' },
  { label: 'Enable Dark Mode', input: 'enable dark mode' },
  { label: 'Enable Light Mode', input: 'enable light mode' },
  { label: 'Open Private Window', input: 'open a private window' },
];

export function CommandPalette({ tabs, onClose }: CommandPaletteProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const filteredTabs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return tabs;
    return tabs.filter(
      (t) => t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q)
    );
  }, [tabs, query]);

  const filteredCommands = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return QUICK_COMMANDS;
    return QUICK_COMMANDS.filter((c) => c.label.toLowerCase().includes(q));
  }, [query]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-start justify-center pt-20 px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: 'var(--verb-surface)',
          borderColor: 'var(--verb-border)',
          color: 'var(--verb-text)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-3 border-b" style={{ borderColor: 'var(--verb-border)' }}>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
            }}
            placeholder="Search open tabs or Tier 1 browser commands..."
            className="w-full bg-transparent outline-none text-sm"
          />
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-3">
          {filteredTabs.length > 0 && (
            <div className="space-y-1">
              <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--verb-text-muted)]">
                Open Tabs
              </div>
              {filteredTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    void window.verbBrowser.switchTab(tab.id);
                    onClose();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-[var(--verb-surface-elevated)] text-left text-xs"
                >
                  <Globe className="w-3.5 h-3.5 shrink-0 text-[#A3E635]" />
                  <span className="font-medium truncate">{tab.title}</span>
                  <span className="text-[var(--verb-text-muted)] truncate ml-auto max-w-[240px]">
                    {tab.url}
                  </span>
                </button>
              ))}
            </div>
          )}

          {filteredCommands.length > 0 && (
            <div className="space-y-1">
              <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--verb-text-muted)]">
                Deterministic Commands
              </div>
              {filteredCommands.map((cmd) => (
                <button
                  key={cmd.input}
                  type="button"
                  onClick={() => {
                    void window.verbBrowser.submitIntent(cmd.input);
                    onClose();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-[var(--verb-surface-elevated)] text-left text-xs"
                >
                  <Terminal className="w-3.5 h-3.5 shrink-0 text-[var(--verb-text-muted)]" />
                  <span>{cmd.label}</span>
                  <span className="ml-auto font-mono text-[10px] text-[var(--verb-text-muted)]">
                    {cmd.input}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
