import fs from 'node:fs';
import path from 'node:path';
import type { BrowserSettings, HomepageShortcut, RecentSiteEntry } from '@verb/shared-types';
import { validateWebUrl } from '@verb/security';

const DEFAULT_SHORTCUTS: HomepageShortcut[] = [
  { id: 'sc-github', title: 'GitHub', url: 'https://github.com' },
  { id: 'sc-mdn', title: 'MDN Docs', url: 'https://developer.mozilla.org' },
  { id: 'sc-duck', title: 'DuckDuckGo', url: 'https://duckduckgo.com' },
  { id: 'sc-wiki', title: 'Wikipedia', url: 'https://www.wikipedia.org' },
];

export const DEFAULT_SETTINGS: BrowserSettings = {
  theme: 'dark',
  tabLayout: 'horizontal',
  searchEngine: 'duckduckgo',
  reducedMotion: false,
  shortcuts: DEFAULT_SHORTCUTS,
  recentSites: [],
};

/**
 * Persists non-secret user preferences and shortcuts to JSON on disk.
 * Never stores credentials, cookies, or private-browsing history.
 */
export class SettingsStore {
  private readonly filePath: string;
  private settings: BrowserSettings;

  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, 'verb-settings.json');
    this.settings = this.load();
  }

  private load(): BrowserSettings {
    try {
      if (!fs.existsSync(this.filePath)) {
        return structuredClone(DEFAULT_SETTINGS);
      }
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<BrowserSettings>;
      return {
        theme: raw.theme === 'light' ? 'light' : 'dark',
        tabLayout: raw.tabLayout === 'vertical' ? 'vertical' : 'horizontal',
        searchEngine:
          raw.searchEngine === 'google' ||
          raw.searchEngine === 'bing' ||
          raw.searchEngine === 'startpage'
            ? raw.searchEngine
            : 'duckduckgo',
        reducedMotion: Boolean(raw.reducedMotion),
        shortcuts: Array.isArray(raw.shortcuts) ? sanitizeShortcuts(raw.shortcuts) : DEFAULT_SHORTCUTS,
        recentSites: Array.isArray(raw.recentSites) ? sanitizeRecentSites(raw.recentSites) : [],
      };
    } catch {
      return structuredClone(DEFAULT_SETTINGS);
    }
  }

  private save(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.settings, null, 2), 'utf8');
    } catch {
      // Non-fatal persistence failure; keep in-memory state intact.
    }
  }

  get(): BrowserSettings {
    return structuredClone(this.settings);
  }

  update(patch: Partial<BrowserSettings>): BrowserSettings {
    if (patch.theme) this.settings.theme = patch.theme;
    if (patch.tabLayout) this.settings.tabLayout = patch.tabLayout;
    if (patch.searchEngine) this.settings.searchEngine = patch.searchEngine;
    if (typeof patch.reducedMotion === 'boolean') this.settings.reducedMotion = patch.reducedMotion;
    if (patch.shortcuts) this.settings.shortcuts = sanitizeShortcuts(patch.shortcuts);
    this.save();
    return this.get();
  }

  recordVisit(url: string, title: string, isPrivate: boolean): BrowserSettings {
    if (isPrivate) return this.get();
    const check = validateWebUrl(url);
    if (!check.ok || !check.url || check.isInternalNewTab) return this.get();

    const filtered = this.settings.recentSites.filter((entry) => entry.url !== check.url);
    filtered.unshift({
      url: check.url,
      title: (title || check.url).slice(0, 120),
      visitedAt: Date.now(),
    });
    this.settings.recentSites = filtered.slice(0, 8);
    this.save();
    return this.get();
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
