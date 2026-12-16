import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { VerbDatabase } from './database.js';
import { rollbackLastMigration, runMigrations } from './migrations.js';

describe('@verb/database', () => {
  it('initializes all 14 tables, runs migrations, supports rollback & backup', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'verb-db-test-'));
    const dbPath = path.join(tmpDir, 'verb.sqlite');
    const backupPath = path.join(tmpDir, 'verb-backup.sqlite');

    try {
      const vdb = new VerbDatabase(dbPath);
      const res = vdb.init();
      expect(res.integrityOk).toBe(true);
      expect(res.appliedMigrations).toEqual([1]);

      const tables = vdb.db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all() as Array<{ name: string }>;
      const names = tables.map((t) => t.name);
      for (const expected of [
        'profiles',
        'workspaces',
        'workspace_tabs',
        'saved_tab_groups',
        'closed_tabs',
        'bookmark_folders',
        'bookmarks',
        'history_entries',
        'download_records',
        'browser_sessions',
        'site_preferences',
        'site_permissions',
        'settings',
        'schema_migrations',
      ]) {
        expect(names).toContain(expected);
      }

      vdb.backupTo(backupPath);
      expect(fs.existsSync(backupPath)).toBe(true);

      // Test migration rollback & re-apply cleanly
      expect(rollbackLastMigration(vdb.db)).toBe(1);
      expect(runMigrations(vdb.db)).toEqual([1]);
      vdb.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('prevents SQL injection, isolates profiles, and rejects malicious bookmark HTML', () => {
    const vdb = new VerbDatabase(':memory:');
    vdb.init();

    const personal = vdb.listProfiles()[0]!;
    const college = vdb.createProfile({ name: 'College', color: '#38BDF8', icon: 'book' });
    expect(college.partition).not.toBe(personal.partition);

    // SQL injection attempt in history search & bookmark title
    const { bookmark } = vdb.createBookmark(personal.id, {
      title: "'; DROP TABLE bookmarks; --",
      url: 'https://github.com',
    });
    expect(bookmark.title).toContain('DROP TABLE');
    expect(vdb.listBookmarks(personal.id)).toHaveLength(1);
    expect(vdb.listBookmarks(college.id)).toHaveLength(0);

    // History recording strips tokens, enforces exclusions, and stays profile-isolated
    expect(
      vdb.recordHistoryVisit(personal.id, 'https://oauth.example/cb?token=secret&ok=1', 'OAuth')
        ?.url
    ).toBe('https://oauth.example/cb?token=%5BREDACTED%5D&ok=1');
    expect(
      vdb.recordHistoryVisit(personal.id, 'https://bank.example/home', 'Bank', ['bank.example'])
    ).toBeNull();
    expect(vdb.queryHistory(college.id)).toHaveLength(0);
    expect(vdb.queryHistory(personal.id, { search: "'; DROP TABLE" })).toHaveLength(0);

    // Malicious Netscape Bookmark HTML import
    const evilHtml = `
      <!DOCTYPE NETSCAPE-Bookmark-file-1>
      <DL><p>
        <DT><H3>Docs<script>alert(1)</script></H3>
        <DL><p>
          <DT><A HREF="https://developer.mozilla.org">MDN</A>
          <DT><A HREF="javascript:alert(document.cookie)">XSS</A>
          <DT><A HREF="file:///etc/passwd">Local</A>
          <DT><A HREF="https://github.com">GitHub Duplicate</A>
        </DL><p>
      </DL><p>
    `;
    const preview = vdb.previewBookmarkHtmlImport(personal.id, evilHtml);
    expect(preview.rejectedUnsafeCount).toBe(2);
    expect(preview.duplicateCount).toBe(1);
    expect(preview.validCount).toBe(2);

    const imp = vdb.importBookmarksFromHtml(personal.id, evilHtml, true);
    expect(imp.importedCount).toBe(1);
    expect(imp.skippedDuplicates).toBe(1);
    expect(imp.rejectedUnsafeCount).toBe(2);

    const exportedHtml = vdb.exportBookmarksHtml(personal.id);
    expect(exportedHtml).toContain('https://developer.mozilla.org/');
    expect(exportedHtml).not.toContain('javascript:');

    // Crash recovery & clean shutdown marker
    vdb.saveBrowserSession({
      profileId: personal.id,
      windowBounds: { width: 1360, height: 860 },
      activeWorkspaceId: 'ws-personal',
      splitState: null,
      shutdownClean: false,
    });
    expect(vdb.loadBrowserSession(personal.id)?.shutdownClean).toBe(false);
    vdb.markSessionShutdownClean(personal.id, true);
    expect(vdb.loadBrowserSession(personal.id)?.shutdownClean).toBe(true);

    vdb.close();
  });

  it('handles 5,000 history entries and 5,000 bookmarks with fast indexed search', () => {
    const vdb = new VerbDatabase(':memory:');
    vdb.init();
    const personal = vdb.listProfiles()[0]!;

    const t0 = performance.now();
    vdb.runInTransaction(() => {
      const bmStmt = vdb.db.prepare(
        'INSERT INTO bookmarks (id, profile_id, folder_id, title, url, favicon_url, position, created_at) VALUES (?, ?, NULL, ?, ?, NULL, ?, ?)'
      );
      const histStmt = vdb.db.prepare(
        'INSERT INTO history_entries (id, profile_id, url, title, domain, visit_count, visited_at) VALUES (?, ?, ?, ?, ?, 1, ?)'
      );
      const now = Date.now();
      for (let i = 0; i < 5000; i++) {
        bmStmt.run(
          `bm-${i}`,
          personal.id,
          `Reference Entry ${i}`,
          `https://docs-${i % 50}.example.com/item/${i}`,
          i,
          now + i
        );
        histStmt.run(
          `h-${i}`,
          personal.id,
          `https://news-${i % 40}.example.com/post/${i}`,
          `Article Headline ${i}`,
          `news-${i % 40}.example.com`,
          now + i
        );
      }
    });
    const bulkInsertMs = Math.round((performance.now() - t0) * 100) / 100;

    const qBm0 = performance.now();
    const bookmarks = vdb.listBookmarks(personal.id).filter((b) => b.title.includes('Entry 4242'));
    const bookmarkSearchMs = Math.round((performance.now() - qBm0) * 100) / 100;

    const qHist0 = performance.now();
    const histHits = vdb.queryHistory(personal.id, { search: 'Headline 4242', domain: 'news-2.example.com' });
    const historySearchMs = Math.round((performance.now() - qHist0) * 100) / 100;

    console.log(
      JSON.stringify({ largeDatasetBench: { rowsPerTable: 5000, bulkInsertMs, bookmarkSearchMs, historySearchMs } })
    );

    expect(bookmarks).toHaveLength(1);
    expect(histHits).toHaveLength(1);
    expect(bookmarkSearchMs).toBeLessThan(250);
    expect(historySearchMs).toBeLessThan(250);
    vdb.close();
  });
});
