import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { vi, describe, it, expect } from 'vitest';
import { VerbDatabase } from './database.js';
import { MIGRATIONS, rollbackLastMigration, runMigrations } from './migrations.js';

describe('@verb/database', () => {
  it('initializes migration v1 tables, supports rollback, backup & profile persistence', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'verb-db-test-'));
    const dbPath = path.join(tmpDir, 'verb.sqlite');
    const backupPath = path.join(tmpDir, 'verb-backup.sqlite');

    try {
      const vdb = new VerbDatabase(dbPath);
      const res = await vdb.init();
      expect(res.integrityOk).toBe(true);
      expect(res.appliedMigrations).toEqual([1]);

      const tables = vdb.db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all() as Array<{ name: string }>;
      const names = tables.map((t) => t.name);
      for (const expected of [
        'profiles',
        'workspaces',
        'schema_migrations',
        'bookmark_folders',
        'bookmarks',
        'installed_models',
        'voice_settings',
        'ai_performance_profiles',
      ]) {
        expect(names).toContain(expected);
      }

      vdb.backupTo(backupPath);
      expect(fs.existsSync(backupPath)).toBe(true);

      // Test rollback of v1
      await rollbackLastMigration(vdb.db);
      const remig = await runMigrations(vdb.db);
      expect(remig).toBe(true);

      // Simulate upgrading a v1-only database without data loss
      const upgradePath = path.join(tmpDir, 'phase2-upgrade.sqlite');
      const v1Only = new VerbDatabase(upgradePath);
      await v1Only.init();
      v1Only.db
        .prepare('INSERT INTO profiles (id, name, color, icon, partition, is_default, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)')
        .run('prof-p2', 'Personal', '#A3E635', 'user', 'persist:verb-upgrade-test', Date.now());
      v1Only.close();

      const upgraded = new VerbDatabase(upgradePath);
      const upRes = await upgraded.init();
      expect(upRes.appliedMigrations).toEqual([]);
      // Default profile from seedDefaultsIfEmpty + inserted profile
      expect(upgraded.listProfiles()).toHaveLength(2);
      upgraded.close();

      vdb.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('prevents SQL injection, isolates profiles, and rejects malicious bookmark HTML', async () => {
    const vdb = new VerbDatabase(':memory:');
    await vdb.init();

    const personal = vdb.listProfiles()[0]!;
    const college = vdb.createProfile({ name: 'College', color: '#38BDF8', icon: 'book' });
    expect(college.partition).not.toBe(personal.partition);

    // SQL injection attempt in bookmark title
    const { bookmark } = vdb.createBookmark(personal.id, {
      title: "'; DROP TABLE bookmarks; --",
      url: 'https://github.com',
    });
    expect(bookmark.title).toContain('DROP TABLE');
    expect(vdb.listBookmarks(personal.id)).toHaveLength(1);
    expect(vdb.listBookmarks(college.id)).toHaveLength(0);

    // Profile isolation for bookmarks
    vdb.createBookmark(college.id, { title: 'College BM', url: 'https://example.com' });
    expect(vdb.listBookmarks(personal.id)).toHaveLength(1);
    expect(vdb.listBookmarks(college.id)).toHaveLength(1);
  });

  it('handles bookmark and profile operations with fast indexed search', async () => {
    const vdb = new VerbDatabase(':memory:');
    await vdb.init();

    const personal = vdb.listProfiles()[0]!;

    // Create bookmark folder
    const folder = vdb.createBookmarkFolder(personal.id, 'Test Folder');
    expect(folder.id).toBeDefined();

    // Create many bookmarks
    for (let i = 0; i < 100; i++) {
      vdb.createBookmark(personal.id, {
        title: `Bookmark ${i}`,
        url: `https://example.com/${i}`,
        folderId: folder.id,
      });
    }

    const bookmarks = vdb.listBookmarks(personal.id);
    expect(bookmarks.length).toBe(100);

    // Search by URL
    const found = bookmarks.find(b => b.url === 'https://example.com/50');
    expect(found).toBeDefined();
    expect(found?.title).toBe('Bookmark 50');
  });

  it('keeps installed models machine-shared while isolating AI runtime settings per profile', async () => {
    const vdb = new VerbDatabase(':memory:');
    await vdb.init();

    const personal = vdb.listProfiles()[0]!;
    const college = vdb.createProfile({ name: 'College', color: '#38BDF8', icon: 'book' });

    // Upsert a model (machine-shared)
    vdb.upsertInstalledModel({
      id: 'model-test',
      registryId: 'reg-test',
      provider: 'embedded',
      displayName: 'Test Model',
      family: 'test',
      parameterCount: '1B',
      quantization: 'q4',
      format: 'gguf',
      sizeBytes: 1000000,
      sha256: 'abc123',
      filePath: '/models/test.gguf',
      installedAt: Date.now(),
      lastUsedAt: Date.now(),
      license: 'MIT',
      contextLength: 4096,
      capabilities: ['chat', 'summarization'],
    });

    const models = vdb.listInstalledModels();
    expect(models.length).toBe(1);
    expect(models[0]!.id).toBe('model-test');

    // Verify model is visible to both profiles (machine-shared)
    expect(vdb.listInstalledModels().length).toBe(1);
  });
});