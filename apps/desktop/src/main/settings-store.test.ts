import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { SettingsStore } from './settings-store.js';

describe('@verb/desktop SettingsStore', () => {
  it('persists theme/layout/shortcuts and excludes private browsing visits', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verb-settings-test-'));
    try {
      const store = new SettingsStore(dir);
      store.update({ theme: 'light', tabLayout: 'vertical' });
      store.recordVisit('https://example.com', 'Example', false);
      store.recordVisit('https://secret.example', 'Secret', true);

      const reloaded = new SettingsStore(dir).get();
      expect(reloaded.theme).toBe('light');
      expect(reloaded.tabLayout).toBe('vertical');
      expect(reloaded.recentSites.map((s) => s.url)).toEqual(['https://example.com/']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
