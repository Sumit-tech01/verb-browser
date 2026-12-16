import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { VerbDatabase } from '@verb/database';
import { SettingsStore } from './settings-store.js';

describe('@verb/desktop SettingsStore', () => {
  it('persists profile-scoped settings in SQLite and excludes private browsing visits', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verb-settings-test-'));
    const db = new VerbDatabase(':memory:');
    db.init();
    try {
      const profile = db.listProfiles()[0]!;
      const store = new SettingsStore(db, dir);
      store.updateForProfile(profile.id, { theme: 'light', tabLayout: 'vertical' });
      store.recordVisitForProfile(profile.id, 'https://example.com', 'Example', false);
      store.recordVisitForProfile(profile.id, 'https://secret.example', 'Secret', true);

      const reloaded = store.getForProfile(profile.id);
      expect(reloaded.theme).toBe('light');
      expect(reloaded.tabLayout).toBe('vertical');
      expect(reloaded.recentSites.map((s) => s.url)).toEqual(['https://example.com/']);
    } finally {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
