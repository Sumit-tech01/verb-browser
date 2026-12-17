import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { VerbDatabase } from './database.js';
import { MIGRATIONS, rollbackLastMigration, runMigrations } from './migrations.js';

describe('@verb/database', () => {
  it('initializes all 19 tables across v1+v2, supports rollback, backup & Phase 2 upgrade', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'verb-db-test-'));
    const dbPath = path.join(tmpDir, 'verb.sqlite');
    const backupPath = path.join(tmpDir, 'verb-backup.sqlite');

    try {
      const vdb = new VerbDatabase(dbPath);
      const res = vdb.init();
      expect(res.integrityOk).toBe(true);
      expect(res.appliedMigrations).toEqual([1, 2, 3, 4, 5]);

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
        'model_registry',
        'installed_models',
        'model_downloads',
        'ai_performance_profiles',
        'ai_runtime_settings',
        'conversations',
        'conversation_messages',
        'conversation_sources',
        'conversation_preferences',
        'assistant_settings',
        'agent_tasks',
        'agent_task_scopes',
        'agent_plans',
        'agent_actions',
        'agent_observations',
        'agent_approvals',
        'agent_evidence',
        'agent_checkpoints',
        'agent_task_events',
        'agent_settings',
        'site_ai_policies',
        'security_audit_events',
      ]) {
        expect(names).toContain(expected);
      }

      vdb.backupTo(backupPath);
      expect(fs.existsSync(backupPath)).toBe(true);

      // Test Phase 6 v5 rollback & re-apply cleanly while preserving v1-v4 tables
      expect(rollbackLastMigration(vdb.db)).toBe(5);
      expect(runMigrations(vdb.db)).toEqual([5]);

      // Simulate upgrading a Phase 2 v1-only database without data loss
      const upgradePath = path.join(tmpDir, 'phase2-upgrade.sqlite');
      const v1Only = new VerbDatabase(upgradePath);
      runMigrations(v1Only.db, [MIGRATIONS[0]!]);
      v1Only.db
        .prepare('INSERT INTO profiles (id, name, color, icon, partition, is_default, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)')
        .run('prof-p2', 'Personal', '#A3E635', 'user', 'persist:verb-default', Date.now());
      v1Only.db
        .prepare('INSERT INTO bookmarks (id, profile_id, folder_id, title, url, favicon_url, position, created_at) VALUES (?, ?, NULL, ?, ?, NULL, 0, ?)')
        .run('bm-p2', 'prof-p2', 'GitHub', 'https://github.com/', Date.now());
      v1Only.close();

      const upgraded = new VerbDatabase(upgradePath);
      const upRes = upgraded.init();
      expect(upRes.appliedMigrations).toEqual([2, 3, 4, 5]);
      expect(upgraded.listBookmarks('prof-p2')).toHaveLength(1);
      expect(upgraded.listAiPerformanceProfiles()).toHaveLength(3);
      expect(upgraded.listConversations('prof-p2')).toEqual([]);
      expect(upgraded.listAgentTasks('prof-p2')).toEqual([]);
      upgraded.close();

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

  it('keeps installed models machine-shared while isolating AI runtime settings per profile', () => {
    const vdb = new VerbDatabase(':memory:');
    vdb.init();
    const personal = vdb.listProfiles()[0]!;
    const work = vdb.createProfile({ name: 'Work', color: '#38BDF8', icon: 'briefcase' });

    vdb.upsertInstalledModel({
      id: 'qwen2.5-0.5b-instruct-q4_k_m',
      registryId: 'qwen2.5-0.5b-instruct-q4_k_m',
      provider: 'embedded',
      displayName: 'Qwen2.5 0.5B Instruct (Q4_K_M)',
      family: 'qwen2.5',
      parameterCount: '0.5B',
      quantization: 'Q4_K_M',
      format: 'gguf',
      filePath: '/tmp/models/qwen2.5-0.5b-instruct-q4_k_m.gguf',
      sizeBytes: 491400032,
      sha256: '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db',
      license: 'Apache-2.0',
      contextLength: 32768,
      capabilities: ['chat', 'summarization', 'structured_json'],
      installedAt: Date.now(),
      lastUsedAt: null,
    });

    expect(vdb.listInstalledModels()).toHaveLength(1);

    vdb.updateAiRuntimeSettings(personal.id, {
      aiEnabled: true,
      operatingMode: 'performance',
      selectedModelId: 'qwen2.5-0.5b-instruct-q4_k_m',
    });

    const pSettings = vdb.getAiRuntimeSettings(personal.id);
    const wSettings = vdb.getAiRuntimeSettings(work.id);
    expect(pSettings.aiEnabled).toBe(true);
    expect(pSettings.operatingMode).toBe('performance');
    expect(wSettings.aiEnabled).toBe(false);
    expect(wSettings.operatingMode).toBe('balanced');
    expect(wSettings.selectedModelId).toBeNull();

    // Conversation persistence + cascade delete + profile isolation
    const pConv = vdb.createConversation(personal.id, { title: 'Phase 4 Notes' });
    vdb.upsertConversationMessage({
      id: 'm1',
      conversationId: pConv.id,
      profileId: personal.id,
      role: 'user',
      content: 'Explain local AI',
      status: 'completed',
      taskMode: 'explain',
      citations: [],
      groundingNote: null,
      modelId: null,
      provider: null,
      stats: null,
      error: null,
      createdAt: Date.now(),
    });
    vdb.upsertConversationSource(pConv.id, {
      id: 'src-1',
      sourceLabel: 'Source 1',
      sourceType: 'webpage',
      profileId: personal.id,
      tabId: 'tab-1',
      navigationEpoch: 1,
      url: 'https://example.com/',
      title: 'Example',
      excerpt: 'Example domain text',
      charCount: 19,
      originalCharCount: 19,
      truncated: false,
      coveragePct: 100,
      redactedCount: 0,
      trustLevel: 'untrusted_web',
      stale: false,
      extractedAt: Date.now(),
    });

    expect(vdb.listConversations(personal.id)).toHaveLength(1);
    expect(vdb.listConversations(work.id)).toHaveLength(0);
    expect(vdb.listConversationMessages(work.id, pConv.id)).toHaveLength(0);
    expect(vdb.listConversationSources(personal.id, pConv.id)).toHaveLength(1);

    expect(vdb.deleteConversation(personal.id, pConv.id)).toBe(true);
    expect(vdb.listConversationMessages(personal.id, pConv.id)).toHaveLength(0);
    expect(vdb.listConversationSources(personal.id, pConv.id)).toHaveLength(0);

    // Phase 6 site_ai_policies & security_audit_events isolation + secret redaction
    const rule = vdb.upsertSiteAiPolicy({
      profileId: personal.id,
      origin: 'https://docs.example.com/path',
      accessLevel: 'read_only',
      grantAccountAccess: false,
      allowFormPrep: false,
      note: 'Read-only docs rule',
    });
    expect(rule.origin).toBe('https://docs.example.com');
    expect(vdb.listSiteAiPolicies(personal.id)).toHaveLength(1);
    expect(vdb.listSiteAiPolicies(work.id)).toHaveLength(0);

    vdb.insertSecurityAuditEvent({
      eventId: 'sec-1',
      profileId: personal.id,
      taskId: 'task-1',
      category: 'policy_deny',
      severity: 'high',
      origin: 'https://evil.example',
      actionCategory: 'navigation',
      policyDecision: 'deny',
      reason: 'Blocked Bearer ghp_1234567890abcdef and password=mysecret',
      verificationResult: null,
      approvalStatus: null,
      automatedResponse: 'none',
      createdAt: Date.now(),
    });
    const evs = vdb.querySecurityAuditEvents(personal.id, { query: 'Blocked' });
    expect(evs).toHaveLength(1);
    expect(evs[0]!.reason).not.toContain('mysecret');
    expect(evs[0]!.reason).not.toContain('ghp_1234567890abcdef');
    expect(vdb.querySecurityAuditEvents(work.id)).toHaveLength(0);

    vdb.close();
  });
});
