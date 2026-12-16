import { useCallback, useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type {
  BrowserWindowState,
  SearchEngineId,
  SitePermissionRecord,
  StartupBehavior,
} from '@verb/shared-types';

export function PrivacyPanel({ state }: { state: BrowserWindowState }) {
  const { settings, activeProfile, secureStorage, isPrivateWindow } = state;
  const [origins, setOrigins] = useState<Array<{ origin: string; cookieCount: number }>>([]);
  const [permissions, setPermissions] = useState<SitePermissionRecord[]>([]);
  const [excludedInput, setExcludedInput] = useState('');
  const [confirmClearProfile, setConfirmClearProfile] = useState(false);

  const loadSummary = useCallback(async () => {
    const summary = await window.verbBrowser.getPrivacyStorageSummary();
    setOrigins(summary.origins);
    setPermissions(summary.permissions);
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const addExcludedDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    const d = excludedInput.trim().toLowerCase();
    if (!d) return;
    if (!settings.privacy.excludedDomains.includes(d)) {
      await window.verbBrowser.updateSettings({
        privacy: { excludedDomains: [...settings.privacy.excludedDomains, d] },
      });
    }
    setExcludedInput('');
  };

  return (
    <div className="space-y-5 text-xs">
      <div>
        <h3 className="text-sm font-semibold">Verb Privacy Center — {activeProfile.name}</h3>
        <p className="text-[var(--verb-text-muted)]">
          All browsing data stays local on your device. Private windows use ephemeral in-memory partitions and never persist history, downloads, or session recovery data. Chromium renderer sandboxing and TLS verification remain permanently enforced.
        </p>
      </div>

      <section
        className="p-3 rounded-lg border space-y-2.5"
        style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
      >
        <div className="font-semibold">Controls &amp; Retention</div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-[var(--verb-text-muted)] block">History Retention</span>
            <select
              value={settings.privacy.historyRetentionDays}
              onChange={(e) =>
                void window.verbBrowser.updateSettings({
                  privacy: { historyRetentionDays: Number(e.target.value) },
                })
              }
              className="w-full h-8 px-2 rounded border bg-[var(--verb-surface)]"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              <option value={7}>7 days</option>
              <option value={30}>30 days</option>
              <option value={90}>90 days</option>
              <option value={365}>1 year</option>
              <option value={0}>Keep until manually deleted</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-[var(--verb-text-muted)] block">Startup Behavior</span>
            <select
              value={settings.privacy.startupBehavior}
              onChange={(e) =>
                void window.verbBrowser.updateSettings({
                  privacy: { startupBehavior: e.target.value as StartupBehavior },
                })
              }
              className="w-full h-8 px-2 rounded border bg-[var(--verb-surface)]"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              <option value="restore">Continue where you left off</option>
              <option value="newtab">Open a New Tab page</option>
              <option value="urls">Open configured startup URLs</option>
            </select>
          </label>
        </div>

        <label className="flex items-start gap-2 cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={settings.privacy.trackingProtectionEnabled}
            onChange={(e) =>
              void window.verbBrowser.updateSettings({
                privacy: { trackingProtectionEnabled: e.target.checked },
              })
            }
          />
          <span>
            <strong>Basic Tracking Protection</strong> (blocks requests to a curated list of common third-party analytics domains; not a full EasyList ad-blocker).
          </span>
        </label>

        <div className="pt-2 border-t flex items-center justify-between" style={{ borderColor: 'var(--verb-border)' }}>
          <span>
            OS Secure Storage ({secureStorage.platform}):{' '}
            <strong className={secureStorage.safeToPersistSecrets ? 'text-[#A3E635]' : 'text-amber-400'}>
              {secureStorage.backend}
            </strong>
          </span>
          {!isPrivateWindow &&
            (!confirmClearProfile ? (
              <button
                type="button"
                onClick={() => setConfirmClearProfile(true)}
                className="h-7 px-3 rounded border text-red-400"
                style={{ borderColor: 'var(--verb-border)' }}
              >
                Clear Profile Browsing Data
              </button>
            ) : (
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    void window.verbBrowser.clearProfileData(activeProfile.id).then(() => {
                      setConfirmClearProfile(false);
                      void loadSummary();
                    })
                  }
                  className="h-7 px-3 rounded bg-red-600 text-white font-semibold"
                >
                  Confirm Clear All
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearProfile(false)}
                  className="h-7 px-2 rounded border"
                  style={{ borderColor: 'var(--verb-border)' }}
                >
                  Cancel
                </button>
              </div>
            ))}
        </div>
      </section>

      <section className="space-y-2">
        <div className="font-semibold">Domains Excluded From History</div>
        <form onSubmit={(e) => void addExcludedDomain(e)} className="flex gap-2">
          <input
            type="text"
            value={excludedInput}
            onChange={(e) => setExcludedInput(e.target.value)}
            placeholder="e.g. bank.example.com"
            className="flex-1 h-8 px-2.5 rounded border bg-[var(--verb-bg)] outline-none"
            style={{ borderColor: 'var(--verb-border)' }}
          />
          <button
            type="submit"
            className="h-8 px-3 rounded border"
            style={{ borderColor: 'var(--verb-border)' }}
          >
            Exclude Domain
          </button>
        </form>
        {settings.privacy.excludedDomains.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {settings.privacy.excludedDomains.map((d) => (
              <span
                key={d}
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded border font-mono text-[11px]"
                style={{ borderColor: 'var(--verb-border)' }}
              >
                {d}
                <button
                  type="button"
                  onClick={() =>
                    void window.verbBrowser.updateSettings({
                      privacy: {
                        excludedDomains: settings.privacy.excludedDomains.filter((x) => x !== d),
                      },
                    })
                  }
                  className="text-red-400"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-2">
        <div className="font-semibold">Website Permissions ({permissions.length})</div>
        {permissions.length === 0 ? (
          <p className="text-[var(--verb-text-muted)]">No saved site permissions yet.</p>
        ) : (
          <div className="border rounded-lg divide-y" style={{ borderColor: 'var(--verb-border)' }}>
            {permissions.map((perm) => (
              <div
                key={perm.id}
                className="flex items-center justify-between px-3 py-2"
                style={{ borderColor: 'var(--verb-border)' }}
              >
                <span>
                  <strong>{perm.origin}</strong> · {perm.permission} ({perm.decision})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    void window.verbBrowser
                      .revokeSitePermission(perm.origin, perm.permission)
                      .then(loadSummary)
                  }
                  className="text-red-400 hover:underline"
                >
                  Revoke
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-2">
        <div className="font-semibold">Stored Cookies &amp; Site Data ({origins.length} domains)</div>
        {origins.length === 0 ? (
          <p className="text-[var(--verb-text-muted)]">No site cookies recorded in this session partition.</p>
        ) : (
          <div className="border rounded-lg divide-y max-h-48 overflow-y-auto" style={{ borderColor: 'var(--verb-border)' }}>
            {origins.map((item) => (
              <div
                key={item.origin}
                className="flex items-center justify-between px-3 py-1.5"
                style={{ borderColor: 'var(--verb-border)' }}
              >
                <span className="font-mono">{item.origin}</span>
                <div className="flex items-center gap-3">
                  <span className="text-[var(--verb-text-muted)]">{item.cookieCount} cookies</span>
                  <button
                    type="button"
                    onClick={() =>
                      void window.verbBrowser.clearOriginStorage(item.origin).then(loadSummary)
                    }
                    className="p-1 text-[var(--verb-text-muted)] hover:text-red-400"
                    title="Clear site data"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function GeneralSettingsPanel({ state }: { state: BrowserWindowState }) {
  const { settings, ollamaStatus } = state;

  return (
    <div className="space-y-5 text-xs">
      <div>
        <h3 className="text-sm font-semibold">General &amp; Appearance Settings</h3>
        <p className="text-[var(--verb-text-muted)]">
          Phase 2 Traditional Browser Experience · Local SQLite persistence enabled.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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

        <label className="space-y-1.5">
          <span className="font-medium block">Sleep Inactive Background Tabs</span>
          <select
            value={settings.privacy.tabSleepMinutes}
            onChange={(e) =>
              void window.verbBrowser.updateSettings({
                privacy: { tabSleepMinutes: Number(e.target.value) },
              })
            }
            className="w-full h-9 px-2.5 rounded-md border bg-[var(--verb-bg)]"
            style={{ borderColor: 'var(--verb-border)' }}
          >
            <option value={0}>Never sleep tabs</option>
            <option value={15}>After 15 minutes idle</option>
            <option value={30}>After 30 minutes idle</option>
            <option value={60}>After 1 hour idle</option>
          </select>
        </label>
      </div>

      <div className="flex flex-wrap gap-5">
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.showBookmarksBar}
            onChange={(e) =>
              void window.verbBrowser.updateSettings({ showBookmarksBar: e.target.checked })
            }
          />
          <span>Show Bookmarks Bar</span>
        </label>

        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.reducedMotion}
            onChange={(e) =>
              void window.verbBrowser.updateSettings({ reducedMotion: e.target.checked })
            }
          />
          <span>Reduced motion</span>
        </label>
      </div>

      <div
        className="p-3 rounded-lg border font-mono text-[11px] space-y-1"
        style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
      >
        <div>
          Local AI Runtime (Ollama):{' '}
          {ollamaStatus.available
            ? `Detected (${ollamaStatus.models.join(', ') || 'no models'})`
            : 'Offline (traditional browsing unaffected)'}
        </div>
        <div className="text-[var(--verb-text-muted)]">
          AI Assistant, Autopilot, and Voice are scheduled for Phases 3–7.
        </div>
      </div>
    </div>
  );
}
