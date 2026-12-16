import type { BrowserSettings, HomepageShortcut, RecentSiteEntry } from '@verb/shared-types';
import { validateWebUrl } from '@verb/security';
import type { VerbDatabase } from '@verb/database';

const DEFAULT_SHORTCUTS: HomepageShortcut[] = [
  { id: 'sc-github', title: 'GitHub', url: 'https://github.com' },
  { id: 'sc-mdn', title: 'MDN Docs', url: 'https://developer.mozilla.org' },
  { id: 'sc-duck', title: 'DuckDuckGo', url: 'https://duckduckgo.com' },
  { id: 'sc-wiki', title: 'Wikipedia', url: 'https://www.wikipedia.org' },
];

export function createDefaultSettings(defaultDownloadDir = ''): BrowserSettings {
  return {
    theme: 'dark',
    tabLayout: 'horizontal',
    searchEngine: 'duckduckgo',
    reducedMotion: false,
    showBookmarksBar: true,
    shortcuts: DEFAULT_SHORTCUTS,
    recentSites: [],
    reader: {
      theme: 'dark',
      fontSizePx: 18,
      lineHeight: 1.7,
      maxWidthPx: 720,
    },
    privacy: {
      historyRetentionDays: 90,
      excludedDomains: [],
      blockThirdPartyCookies: false,
      trackingProtectionEnabled: false,
      askBeforeDownload: false,
      downloadDirectory: defaultDownloadDir,
      tabSleepMinutes: 30,
      startupBehavior: 'restore',
      startupUrls: [],
    },
  };
}

/**
 * Profile-scoped non-secret settings store backed by SQLite (@verb/database).
 * Never stores credentials, cookies, or private-browsing visits.
 */
export class SettingsStore {
  constructor(
    private readonly db: VerbDatabase,
    private readonly defaultDownloadDir = ''
  ) {}

  getForProfile(profileId: string): BrowserSettings {
    const defaults = createDefaultSettings(this.defaultDownloadDir);
    const stored = this.db.getProfileSettings(profileId, defaults);
    return {
      ...defaults,
      ...stored,
      shortcuts: Array.isArray(stored.shortcuts) ? sanitizeShortcuts(stored.shortcuts) : defaults.shortcuts,
      recentSites: Array.isArray(stored.recentSites) ? sanitizeRecentSites(stored.recentSites) : [],
      reader: { ...defaults.reader, ...(stored.reader ?? {}) },
      privacy: {
        ...defaults.privacy,
        ...(stored.privacy ?? {}),
        downloadDirectory: stored.privacy?.downloadDirectory || this.defaultDownloadDir,
      },
    };
  }

  updateForProfile(
    profileId: string,
    patch: {
      theme?: BrowserSettings['theme'];
      tabLayout?: BrowserSettings['tabLayout'];
      searchEngine?: BrowserSettings['searchEngine'];
      reducedMotion?: boolean;
      showBookmarksBar?: boolean;
      shortcuts?: HomepageShortcut[];
      reader?: Partial<BrowserSettings['reader']>;
      privacy?: Partial<BrowserSettings['privacy']>;
    }
  ): BrowserSettings {
    const cur = this.getForProfile(profileId);
    const next: BrowserSettings = {
      ...cur,
      ...(patch.theme ? { theme: patch.theme } : {}),
      ...(patch.tabLayout ? { tabLayout: patch.tabLayout } : {}),
      ...(patch.searchEngine ? { searchEngine: patch.searchEngine } : {}),
      ...(typeof patch.reducedMotion === 'boolean' ? { reducedMotion: patch.reducedMotion } : {}),
      ...(typeof patch.showBookmarksBar === 'boolean'
        ? { showBookmarksBar: patch.showBookmarksBar }
        : {}),
      ...(patch.shortcuts ? { shortcuts: sanitizeShortcuts(patch.shortcuts) } : {}),
      reader: { ...cur.reader, ...(patch.reader ?? {}) },
      privacy: { ...cur.privacy, ...(patch.privacy ?? {}) },
    };
    this.db.saveProfileSettings(profileId, next);
    return next;
  }

  recordVisitForProfile(profileId: string, url: string, title: string, isPrivate: boolean): BrowserSettings {
    const cur = this.getForProfile(profileId);
    if (isPrivate) return cur;
    const check = validateWebUrl(url);
    if (!check.ok || !check.url || check.isInternalNewTab) return cur;

    const filtered = cur.recentSites.filter((entry) => entry.url !== check.url);
    filtered.unshift({
      url: check.url,
      title: (title || check.url).slice(0, 120),
      visitedAt: Date.now(),
    });
    const next: BrowserSettings = { ...cur, recentSites: filtered.slice(0, 8) };
    this.db.saveProfileSettings(profileId, next);
    return next;
  }
}

function sanitizeShortcuts(items: HomepageShortcut[]): HomepageShortcut[] {
  const out: HomepageShortcut[] = [];
  for (const item of items) {
    if (!item || typeof item.url !== 'string' || typeof item.title !== 'string') continue;
    const valid = validateWebUrl(item.url);
    if (valid.ok && valid.url && !valid.isInternalNewTab) {
      out.push({
        id: String(item.id || `sc-${out.length + 1}`).slice(0, 64),
        title: item.title.trim().slice(0, 60) || valid.url,
        url: valid.url,
      });
    }
  }
  return out;
}

function sanitizeRecentSites(items: RecentSiteEntry[]): RecentSiteEntry[] {
  const out: RecentSiteEntry[] = [];
  for (const item of items) {
    if (!item || typeof item.url !== 'string') continue;
    const valid = validateWebUrl(item.url);
    if (valid.ok && valid.url && !valid.isInternalNewTab) {
      out.push({
        url: valid.url,
        title: String(item.title || valid.url).slice(0, 120),
        visitedAt: Number(item.visitedAt) || Date.now(),
      });
    }
  }
  return out.slice(0, 8);
}
