import { X } from 'lucide-react';
import type { BrowserWindowState, SearchEngineId } from '@verb/shared-types';

interface SettingsModalProps {
  state: BrowserWindowState;
  onClose: () => void;
}

export function SettingsModal({ state, onClose }: SettingsModalProps) {
  const { settings, downloads, secureStorage, ollamaStatus } = state;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-xl border shadow-2xl p-6 space-y-6"
        style={{
          backgroundColor: 'var(--verb-surface)',
          borderColor: 'var(--verb-border)',
          color: 'var(--verb-text)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--verb-border)' }}>
          <div>
            <h2 className="text-base font-bold">
              verb<span className="text-[#A3E635]">.</span> Settings &amp; System Diagnostics
            </h2>
            <p className="text-xs text-[var(--verb-text-muted)]">
              Phase 1 Production Browser Foundation · Freeware by Sumit Jagtap
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md hover:bg-[var(--verb-surface-elevated)]"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <section className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <label className="space-y-1.5">
            <span className="font-medium block">Theme</span>
            <select
              value={settings.theme}
              onChange={(e) =>
                void window.verbBrowser.updateSettings({
                  theme: e.target.value === 'light' ? 'light' : 'dark',
                })
              }
              className="w-full h-9 px-2.5 rounded-md border bg-[var(--verb-bg)]"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              <option value="dark">Carbon Dark (#111111)</option>
              <option value="light">Paper Light (#F5F5F5)</option>
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="font-medium block">Tab Layout</span>
            <select
              value={settings.tabLayout}
              onChange={(e) =>
                void window.verbBrowser.updateSettings({
                  tabLayout: e.target.value === 'vertical' ? 'vertical' : 'horizontal',
                })
              }
              className="w-full h-9 px-2.5 rounded-md border bg-[var(--verb-bg)]"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              <option value="horizontal">Horizontal Tabs</option>
              <option value="vertical">Vertical Sidebar Tabs</option>
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="font-medium block">Search Engine</span>
            <select
              value={settings.searchEngine}
              onChange={(e) =>
                void window.verbBrowser.updateSettings({
                  searchEngine: e.target.value as SearchEngineId,
                })
              }
              className="w-full h-9 px-2.5 rounded-md border bg-[var(--verb-bg)]"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              <option value="duckduckgo">DuckDuckGo</option>
              <option value="google">Google</option>
              <option value="bing">Bing</option>
              <option value="startpage">Startpage</option>
            </select>
          </label>

          <label className="flex items-center gap-2.5 pt-5 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.reducedMotion}
              onChange={(e) =>
                void window.verbBrowser.updateSettings({ reducedMotion: e.target.checked })
              }
            />
            <span>Reduced motion</span>
          </label>
        </section>

        <section className="space-y-2 text-xs">
          <h3 className="font-semibold uppercase tracking-wider text-[11px] text-[var(--verb-text-muted)]">
            Security &amp; Local Runtime Diagnostics
          </h3>
          <div
            className="p-3 rounded-lg border space-y-1.5 font-mono text-[11px]"
            style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
          >
            <div>
              Secure Storage ({secureStorage.platform}):{' '}
              <span className={secureStorage.safeToPersistSecrets ? 'text-[#A3E635]' : 'text-amber-400'}>
                {secureStorage.backend} ({secureStorage.safeToPersistSecrets ? 'verified' : 'restricted'})
              </span>
            </div>
            {secureStorage.warning && (
              <div className="text-amber-400">{secureStorage.warning}</div>
            )}
            <div>
              Local AI Runtime (Ollama 127.0.0.1:11434):{' '}
              <span>
                {ollamaStatus.available
                  ? `Detected (${ollamaStatus.models.join(', ') || 'no models'})`
                  : 'Offline — browsing remains 100% operational'}
              </span>
            </div>
            <div>
              Autonomous Agent Execution: <span className="text-[var(--verb-text-muted)]">Disabled in Phase 1 (scheduled Phase 5–6 with Verb Guard)</span>
            </div>
          </div>
        </section>

        <section className="space-y-2 text-xs">
          <h3 className="font-semibold uppercase tracking-wider text-[11px] text-[var(--verb-text-muted)]">
            Recent Downloads ({downloads.length})
          </h3>
          {downloads.length === 0 ? (
            <p className="text-[var(--verb-text-muted)]">No downloads in this session.</p>
          ) : (
            <div className="space-y-1">
              {downloads.map((dl) => (
                <div
                  key={dl.id}
                  className="flex items-center justify-between px-3 py-2 rounded border"
                  style={{ borderColor: 'var(--verb-border)' }}
                >
                  <span className="truncate font-medium">{dl.filename}</span>
                  <span className="font-mono text-[11px] text-[var(--verb-text-muted)]">
                    {dl.state} ({dl.receivedBytes} B)
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="text-[11px] text-[var(--verb-text-muted)] border-t pt-3" style={{ borderColor: 'var(--verb-border)' }}>
          Verb. (https://verb.sumitjagtap.dev) · Local-first architecture · Phases 3–9 (AI Intelligence, Autopilot, Voice, Memory, Replay) are planned roadmap modules and are intentionally inactive in Phase 1.
        </section>
      </div>
    </div>
  );
}
