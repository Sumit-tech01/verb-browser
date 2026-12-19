import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { redactAuditSecrets, sanitizeHistoryUrl, validateWebUrl } from '@verb/security';
import {
  VERB_NEWTAB_URL,
  type AiCapability,
  type AiGenerationStats,
  type AiOperatingMode,
  type AiPerformanceProfileConfig,
  type AiProviderId,
  type AiRuntimeSettings,
  type AgentActionLog,
  type AgentApprovalRequest,
  type AgentAuthorizationEnvelope,
  type AgentExtractedDataItem,
  type AgentPageObservation,
  type AgentPlan,
  type AgentProofReceipt,
  type AgentSettings,
  type AgentTaskEvent,
  type AgentTaskRecord,
  type AssistantLanguage,
  type AssistantPreferences,
  type BookmarkFolder,
  type BookmarkImportPreview,
  type BookmarkItem,
  type BrowserSettings,
  type ContextSourceRecord,
  type ConversationMessageRecord,
  type ConversationRecord,
  type DownloadItemSnapshot,
  type ExplainDepth,
  type HomepageShortcut,
  type HistoryEntry,
  type InstalledModelRecord,
  type IntelligenceTaskMode,
  type ModelDownloadState,
  type ModelRegistryEntry,
  type ProfileRecord,
  type SecurityAuditEvent,
  type SecurityEventCategory,
  type SecuritySeverity,
  type SiteAiAccessLevel,
  type SiteAiPolicyRule,
  type SitePermissionRecord,
  type SplitViewState,
  type SummaryLength,
  type TabGroup,
  type TabSnapshot,
  type ValidatedCitation,
  type VoiceNoteRecord,
  type VoiceSessionMode,
  type VoiceSessionRecord,
  type VoiceSessionState,
  type VoiceSettings,
  type VoiceTurnRecord,
  type InstalledVoiceModelRecord,
  type WorkspaceRecord,
  type WriteTone,
} from '@verb/shared-types';
import {
  exportBookmarksToJson,
  exportBookmarksToNetscapeHtml,
  parseBookmarksHtmlPreview,
} from './bookmarks-io.js';
import { runMigrations } from './migrations.js';

export interface PersistedWorkspaceState {
  tabs: Array<{
    id: string;
    url: string;
    title: string;
    faviconUrl: string | null;
    pinned: boolean;
    groupId: string | null;
    position: number;
    zoomFactor: number;
    isActive: boolean;
  }>;
  groups: TabGroup[];
}

export interface PersistedSessionSnapshot {
  id: string;
  profileId: string;
  windowBounds: { x?: number; y?: number; width: number; height: number } | null;
  activeWorkspaceId: string | null;
  splitState: SplitViewState | null;
  shutdownClean: boolean;
  updatedAt: number;
}

const DEFAULT_SHORTCUTS: HomepageShortcut[] = [
  { id: 'sc-github', title: 'GitHub', url: 'https://github.com' },
  { id: 'sc-mdn', title: 'MDN Docs', url: 'https://developer.mozilla.org' },
  { id: 'sc-duck', title: 'DuckDuckGo', url: 'https://duckduckgo.com' },
  { id: 'sc-wiki', title: 'Wikipedia', url: 'https://www.wikipedia.org' },
];

const DEFAULT_SPACES_TEMPLATE = [
  { name: 'Personal', color: '#A3E635', icon: 'home' },
  { name: 'College', color: '#38BDF8', icon: 'book' },
  { name: 'Development', color: '#A78BFA', icon: 'code' },
  { name: 'Research', color: '#FBBF24', icon: 'compass' },
  { name: 'Career', color: '#FB7185', icon: 'briefcase' },
];

const DEFAULT_AI_PERFORMANCE_PROFILES: AiPerformanceProfileConfig[] = [
  {
    id: 'eco',
    label: 'Eco Mode',
    description: 'Lower RAM/CPU load, 2048 context, quick idle unload after 2 min.',
    maxConcurrent: 1,
    contextLength: 2048,
    maxOutputTokens: 256,
    cpuThreads: 4,
    gpuLayers: 'auto',
    idleUnloadMinutes: 2,
    keepAliveSeconds: 120,
    enableThinking: false,
    memoryBudgetMB: 1536,
  },
  {
    id: 'balanced',
    label: 'Balanced Mode',
    description: 'Adaptive CPU/GPU resource limits, 4096 context, 5 min idle unload.',
    maxConcurrent: 1,
    contextLength: 4096,
    maxOutputTokens: 512,
    cpuThreads: 6,
    gpuLayers: 'auto',
    idleUnloadMinutes: 5,
    keepAliveSeconds: 300,
    enableThinking: false,
    memoryBudgetMB: 3072,
  },
  {
    id: 'performance',
    label: 'Performance Mode',
    description: 'Higher thread/context budget (8192) and 15 min warm retention.',
    maxConcurrent: 1,
    contextLength: 8192,
    maxOutputTokens: 1024,
    cpuThreads: 8,
    gpuLayers: 'auto',
    idleUnloadMinutes: 15,
    keepAliveSeconds: 900,
    enableThinking: false,
    memoryBudgetMB: 6144,
  },
];

export class VerbDatabase {
  public readonly db: DatabaseSync;
  public readonly dbPath: string;
  private closed = false;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    if (dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 3000;');
  }

  async init(): Promise<{ appliedMigrations: number[]; integrityOk: boolean }> {
    // Ensure profiles table exists first (before any other operations)
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        color TEXT NOT NULL,
        icon TEXT NOT NULL,
        partition TEXT NOT NULL UNIQUE,
        is_default INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
    `);
    const appliedMigrations = await runMigrations(this.db);
    const integrity = this.checkIntegrity();
    if (!integrity.ok) {
      throw new Error(`SQLite integrity check failed: ${integrity.detail}`);
    }
    await this.seedDefaultsIfEmpty();
    this.closed = false;
    return { appliedMigrations: Array.isArray(appliedMigrations) ? appliedMigrations : (appliedMigrations ? [1] : []), integrityOk: integrity.ok };
  }

  checkIntegrity(): { ok: boolean; detail: string } {
    const row = this.db.prepare('PRAGMA quick_check').get() as { quick_check?: string } | undefined;
    const detail = row?.quick_check || 'unknown';
    return { ok: detail.toLowerCase() === 'ok', detail };
  }

  runInTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure.
      }
      throw err;
    }
  }

  backupTo(destFilePath: string): void {
    fs.mkdirSync(path.dirname(destFilePath), { recursive: true });
    if (fs.existsSync(destFilePath)) {
      fs.unlinkSync(destFilePath);
    }
    const escaped = destFilePath.replace(/'/g, "''");
    this.db.exec(`VACUUM INTO '${escaped}'`);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }

  private async seedDefaultsIfEmpty(): Promise<void> {
      const MAX_RETRIES = 5;
  const DELAY_MS = 50;

  const checkProfiles = async (): Promise<boolean> => {
    try {
      const { cnt } = this.db.prepare('SELECT COUNT(*) as cnt FROM profiles').get() as { cnt: number };
      return cnt > 0;
    } catch (error) {
      console.error("Error checking profiles table, retrying...", error);
      return false;
    }
  };

  let attempt = 0;
  while (!await checkProfiles() && attempt < MAX_RETRIES) {
    attempt++;
    await new Promise(resolve => setTimeout(resolve, DELAY_MS));
  }

  if (await checkProfiles()) {
    return;
  }

  this.runInTransaction(() => {
    const now = Date.now();
    const defaultProfileId = 'prof-personal';
    this.db
      .prepare(
        'INSERT INTO profiles (id, name, color, icon, partition, is_default, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)'
      )
      .run(defaultProfileId, 'Personal', '#A3E635', 'user', 'persist:verb-default', now);

    this.seedDefaultWorkspaces(defaultProfileId, now);
  });
  const countRow = await this.db
    .prepare('SELECT COUNT(*) as cnt FROM profiles')
    .get() as { cnt: number };
  if (countRow.cnt === 0) {
      this.runInTransaction(() => {
        const now = Date.now();
        const defaultProfileId = 'prof-personal';
        this.db
          .prepare(
            'INSERT INTO profiles (id, name, color, icon, partition, is_default, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)'
          )
          .run(defaultProfileId, 'Personal', '#A3E635', 'user', 'persist:verb-default', now);

        this.seedDefaultWorkspaces(defaultProfileId, now);
      });
    }

    const perfCount = this.db
      .prepare('SELECT COUNT(*) as cnt FROM ai_performance_profiles')
      .get() as { cnt: number };
    if (perfCount.cnt === 0) {
      const insertPerf = this.db.prepare(
        'INSERT OR IGNORE INTO ai_performance_profiles (id, label, description, config_json, updated_at) VALUES (?, ?, ?, ?, ?)'
      );
      const now = Date.now();
      for (const p of DEFAULT_AI_PERFORMANCE_PROFILES) {
        insertPerf.run(p.id, p.label, p.description, JSON.stringify(p), now);
      }
    }
  }

  private seedDefaultWorkspaces(profileId: string, now = Date.now()): void {
    const insertWs = this.db.prepare(
      'INSERT INTO workspaces (id, profile_id, name, color, icon, position, shortcuts_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    DEFAULT_SPACES_TEMPLATE.forEach((tpl, idx) => {
      const wsId = idx === 0 && profileId === 'prof-personal' ? 'ws-personal' : `ws-${crypto.randomUUID().slice(0, 8)}`;
      insertWs.run(
        wsId,
        profileId,
        tpl.name,
        tpl.color,
        tpl.icon,
        idx,
        JSON.stringify(DEFAULT_SHORTCUTS),
        now
      );
    });
  }

  // ==================== PROFILES ====================

  listProfiles(): ProfileRecord[] {
    const rows = this.db
      .prepare('SELECT id, name, color, icon, partition, is_default, created_at FROM profiles ORDER BY is_default DESC, created_at ASC')
      .all() as Array<{
      id: string;
      name: string;
      color: string;
      icon: string;
      partition: string;
      is_default: number;
      created_at: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      icon: r.icon,
      partition: r.partition,
      isDefault: r.is_default === 1,
      createdAt: r.created_at,
    }));
  }

  getProfile(profileId: string): ProfileRecord | null {
    const r = this.db
      .prepare('SELECT id, name, color, icon, partition, is_default, created_at FROM profiles WHERE id = ?')
      .get(profileId) as
      | {
          id: string;
          name: string;
          color: string;
          icon: string;
          partition: string;
          is_default: number;
          created_at: number;
        }
      | undefined;
    if (!r) return null;
    return {
      id: r.id,
      name: r.name,
      color: r.color,
      icon: r.icon,
      partition: r.partition,
      isDefault: r.is_default === 1,
      createdAt: r.created_at,
    };
  }

  createProfile(input: { name: string; color: string; icon: string }): ProfileRecord {
    const id = `prof-${crypto.randomUUID().slice(0, 8)}`;
    const partition = `persist:verb-profile-${id}`;
    const now = Date.now();
    this.runInTransaction(() => {
      this.db
        .prepare(
          'INSERT INTO profiles (id, name, color, icon, partition, is_default, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)'
        )
        .run(id, input.name.trim().slice(0, 48), input.color, input.icon.slice(0, 32), partition, now);
      this.seedDefaultWorkspaces(id, now);
    });
    return this.getProfile(id)!;
  }

  updateProfile(input: { id: string; name?: string; color?: string; icon?: string }): ProfileRecord | null {
    const existing = this.getProfile(input.id);
    if (!existing) return null;
    this.db
      .prepare('UPDATE profiles SET name = ?, color = ?, icon = ? WHERE id = ?')
      .run(
        input.name ? input.name.trim().slice(0, 48) : existing.name,
        input.color ?? existing.color,
        input.icon ? input.icon.slice(0, 32) : existing.icon,
        input.id
      );
    return this.getProfile(input.id);
  }

  deleteProfile(profileId: string): { deleted: boolean; reason?: string } {
    const all = this.listProfiles();
    if (all.length <= 1) {
      return { deleted: false, reason: 'Cannot delete the last remaining browser profile.' };
    }
    const target = all.find((p) => p.id === profileId);
    if (!target) {
      return { deleted: false, reason: 'Profile not found.' };
    }

    this.runInTransaction(() => {
      if (target.isDefault) {
        const replacement = all.find((p) => p.id !== profileId);
        if (replacement) {
          this.db.prepare('UPDATE profiles SET is_default = 1 WHERE id = ?').run(replacement.id);
        }
      }
      this.db.prepare('DELETE FROM profiles WHERE id = ?').run(profileId);
    });
    return { deleted: true };
  }

  clearProfileBrowsingData(profileId: string): void {
    this.runInTransaction(() => {
      this.db.prepare('DELETE FROM history_entries WHERE profile_id = ?').run(profileId);
      this.db.prepare('DELETE FROM download_records WHERE profile_id = ?').run(profileId);
      this.db.prepare('DELETE FROM closed_tabs WHERE profile_id = ?').run(profileId);
      this.db.prepare('DELETE FROM site_preferences WHERE profile_id = ?').run(profileId);
      this.db.prepare('DELETE FROM site_permissions WHERE profile_id = ?').run(profileId);
      this.db.prepare('DELETE FROM browser_sessions WHERE profile_id = ?').run(profileId);
    });
  }

  // ==================== WORKSPACES ====================

  listWorkspaces(profileId: string): WorkspaceRecord[] {
    const rows = this.db
      .prepare(
        'SELECT id, profile_id, name, color, icon, position, shortcuts_json, created_at FROM workspaces WHERE profile_id = ? ORDER BY position ASC, created_at ASC'
      )
      .all(profileId) as Array<{
      id: string;
      profile_id: string;
      name: string;
      color: string;
      icon: string;
      position: number;
      shortcuts_json: string;
      created_at: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      profileId: r.profile_id,
      name: r.name,
      color: r.color,
      icon: r.icon,
      position: r.position,
      shortcuts: safeParseJson<HomepageShortcut[]>(r.shortcuts_json, DEFAULT_SHORTCUTS),
      createdAt: r.created_at,
    }));
  }

  createWorkspace(profileId: string, input: { name: string; color: string; icon: string }): WorkspaceRecord {
    const id = `ws-${crypto.randomUUID().slice(0, 8)}`;
    const now = Date.now();
    const maxPos = this.db
      .prepare('SELECT COALESCE(MAX(position), -1) as m FROM workspaces WHERE profile_id = ?')
      .get(profileId) as { m: number };
    this.db
      .prepare(
        'INSERT INTO workspaces (id, profile_id, name, color, icon, position, shortcuts_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        id,
        profileId,
        input.name.trim().slice(0, 48),
        input.color,
        input.icon.slice(0, 32),
        maxPos.m + 1,
        JSON.stringify(DEFAULT_SHORTCUTS),
        now
      );
    return this.listWorkspaces(profileId).find((w) => w.id === id)!;
  }

  updateWorkspace(
    profileId: string,
    input: { id: string; name?: string; color?: string; icon?: string; shortcuts?: HomepageShortcut[] }
  ): WorkspaceRecord | null {
    const existing = this.listWorkspaces(profileId).find((w) => w.id === input.id);
    if (!existing) return null;
    this.db
      .prepare('UPDATE workspaces SET name = ?, color = ?, icon = ?, shortcuts_json = ? WHERE id = ? AND profile_id = ?')
      .run(
        input.name ? input.name.trim().slice(0, 48) : existing.name,
        input.color ?? existing.color,
        input.icon ? input.icon.slice(0, 32) : existing.icon,
        JSON.stringify(input.shortcuts ?? existing.shortcuts),
        input.id,
        profileId
      );
    return this.listWorkspaces(profileId).find((w) => w.id === input.id) ?? null;
  }

  duplicateWorkspace(profileId: string, workspaceId: string): WorkspaceRecord | null {
    const source = this.listWorkspaces(profileId).find((w) => w.id === workspaceId);
    if (!source) return null;
    const copy = this.createWorkspace(profileId, {
      name: `${source.name} Copy`.slice(0, 48),
      color: source.color,
      icon: source.icon,
    });
    const state = this.loadWorkspaceState(profileId, workspaceId);
    this.saveWorkspaceState(profileId, copy.id, state.tabs, state.groups);
    this.updateWorkspace(profileId, { id: copy.id, shortcuts: source.shortcuts });
    return this.listWorkspaces(profileId).find((w) => w.id === copy.id) ?? null;
  }

  deleteWorkspace(profileId: string, workspaceId: string): { deleted: boolean; reason?: string } {
    const list = this.listWorkspaces(profileId);
    if (list.length <= 1) {
      return { deleted: false, reason: 'Cannot delete the last remaining workspace in a profile.' };
    }
    const res = this.db
      .prepare('DELETE FROM workspaces WHERE id = ? AND profile_id = ?')
      .run(workspaceId, profileId);
    return { deleted: res.changes > 0 };
  }

  saveWorkspaceState(
    profileId: string,
    workspaceId: string,
    tabs: Array<
      Pick<TabSnapshot, 'id' | 'url' | 'title' | 'faviconUrl' | 'groupId' | 'zoomFactor'> & {
        isActive?: boolean;
        isPinned?: boolean;
        pinned?: boolean;
      }
    >,
    groups: TabGroup[],
    activeTabId?: string | null
  ): void {
    this.runInTransaction(() => {
      this.db
        .prepare('DELETE FROM workspace_tabs WHERE workspace_id = ? AND profile_id = ?')
        .run(workspaceId, profileId);
      this.db
        .prepare('DELETE FROM saved_tab_groups WHERE workspace_id = ? AND profile_id = ?')
        .run(workspaceId, profileId);

      const insertGroup = this.db.prepare(
        'INSERT INTO saved_tab_groups (id, workspace_id, profile_id, title, color, collapsed) VALUES (?, ?, ?, ?, ?, ?)'
      );
      for (const g of groups) {
        insertGroup.run(g.id, workspaceId, profileId, g.title.slice(0, 40), g.color, g.collapsed ? 1 : 0);
      }

      const insertTab = this.db.prepare(
        'INSERT INTO workspace_tabs (id, workspace_id, profile_id, url, title, favicon_url, pinned, group_id, position, zoom_factor, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      );
      tabs.forEach((t, idx) => {
        const valid = validateWebUrl(t.url);
        const safeUrl = valid.ok && valid.url ? valid.url : VERB_NEWTAB_URL;
        const isPinned = Boolean(t.isPinned ?? t.pinned);
        const isActive = activeTabId ? t.id === activeTabId : Boolean(t.isActive);
        insertTab.run(
          `${workspaceId}-${idx}-${crypto.randomUUID().slice(0, 6)}`,
          workspaceId,
          profileId,
          safeUrl,
          (t.title || 'New Tab').slice(0, 240),
          t.faviconUrl ?? null,
          isPinned ? 1 : 0,
          t.groupId ?? null,
          idx,
          t.zoomFactor || 1.0,
          isActive ? 1 : 0
        );
      });
    });
  }

  loadWorkspaceState(profileId: string, workspaceId: string): PersistedWorkspaceState {
    const groupRows = this.db
      .prepare('SELECT id, title, color, collapsed FROM saved_tab_groups WHERE workspace_id = ? AND profile_id = ?')
      .all(workspaceId, profileId) as Array<{
      id: string;
      title: string;
      color: TabGroup['color'];
      collapsed: number;
    }>;

    const tabRows = this.db
      .prepare(
        'SELECT id, url, title, favicon_url, pinned, group_id, position, zoom_factor, is_active FROM workspace_tabs WHERE workspace_id = ? AND profile_id = ? ORDER BY position ASC'
      )
      .all(workspaceId, profileId) as Array<{
      id: string;
      url: string;
      title: string;
      favicon_url: string | null;
      pinned: number;
      group_id: string | null;
      position: number;
      zoom_factor: number;
      is_active: number;
    }>;

    return {
      groups: groupRows.map((g) => ({
        id: g.id,
        title: g.title,
        color: g.color,
        collapsed: g.collapsed === 1,
      })),
      tabs: tabRows.map((t) => ({
        id: t.id,
        url: t.url,
        title: t.title,
        faviconUrl: t.favicon_url,
        pinned: t.pinned === 1,
        groupId: t.group_id,
        position: t.position,
        zoomFactor: t.zoom_factor,
        isActive: t.is_active === 1,
      })),
    };
  }

  // ==================== BOOKMARKS ====================

  listBookmarkFolders(profileId: string): BookmarkFolder[] {
    const rows = this.db
      .prepare(
        'SELECT id, profile_id, parent_id, title, position, created_at FROM bookmark_folders WHERE profile_id = ? ORDER BY position ASC, created_at ASC'
      )
      .all(profileId) as Array<{
      id: string;
      profile_id: string;
      parent_id: string | null;
      title: string;
      position: number;
      created_at: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      profileId: r.profile_id,
      parentId: r.parent_id,
      title: r.title,
      position: r.position,
      createdAt: r.created_at,
    }));
  }

  listBookmarks(profileId: string, search?: string): BookmarkItem[] {
    const q = search?.trim();
    const rows = (q
      ? this.db
          .prepare(
            'SELECT id, profile_id, folder_id, title, url, favicon_url, position, created_at FROM bookmarks WHERE profile_id = ? AND (LOWER(title) LIKE LOWER(?) OR LOWER(url) LIKE LOWER(?)) ORDER BY position ASC, created_at DESC'
          )
          .all(profileId, `%${q}%`, `%${q}%`)
      : this.db
          .prepare(
            'SELECT id, profile_id, folder_id, title, url, favicon_url, position, created_at FROM bookmarks WHERE profile_id = ? ORDER BY position ASC, created_at DESC'
          )
          .all(profileId)) as Array<{
      id: string;
      profile_id: string;
      folder_id: string | null;
      title: string;
      url: string;
      favicon_url: string | null;
      position: number;
      created_at: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      profileId: r.profile_id,
      folderId: r.folder_id,
      title: r.title,
      url: r.url,
      faviconUrl: r.favicon_url,
      position: r.position,
      createdAt: r.created_at,
    }));
  }

  findBookmarkByUrl(profileId: string, rawUrl: string): BookmarkItem | null {
    const valid = validateWebUrl(rawUrl);
    if (!valid.ok || !valid.url) return null;
    const r = this.db
      .prepare(
        'SELECT id, profile_id, folder_id, title, url, favicon_url, position, created_at FROM bookmarks WHERE profile_id = ? AND url = ? LIMIT 1'
      )
      .get(profileId, valid.url) as
      | {
          id: string;
          profile_id: string;
          folder_id: string | null;
          title: string;
          url: string;
          favicon_url: string | null;
          position: number;
          created_at: number;
        }
      | undefined;
    if (!r) return null;
    return {
      id: r.id,
      profileId: r.profile_id,
      folderId: r.folder_id,
      title: r.title,
      url: r.url,
      faviconUrl: r.favicon_url,
      position: r.position,
      createdAt: r.created_at,
    };
  }

  createBookmarkFolder(
    profileId: string,
    title: string,
    parentId: string | null = null
  ): BookmarkFolder {
    const id = `bf-${crypto.randomUUID().slice(0, 8)}`;
    const now = Date.now();
    const maxPos = this.db
      .prepare('SELECT COALESCE(MAX(position), -1) as m FROM bookmark_folders WHERE profile_id = ?')
      .get(profileId) as { m: number };
    this.db
      .prepare(
        'INSERT INTO bookmark_folders (id, profile_id, parent_id, title, position, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(id, profileId, parentId, title.trim().slice(0, 120) || 'Folder', maxPos.m + 1, now);
    return {
      id,
      profileId,
      parentId,
      title: title.trim().slice(0, 120) || 'Folder',
      position: maxPos.m + 1,
      createdAt: now,
    };
  }

  deleteBookmarkFolder(profileId: string, folderId: string): boolean {
    const res = this.db
      .prepare('DELETE FROM bookmark_folders WHERE id = ? AND profile_id = ?')
      .run(folderId, profileId);
    return res.changes > 0;
  }

  createBookmark(
    profileId: string,
    input: { title: string; url: string; folderId?: string | null; faviconUrl?: string | null }
  ): { bookmark: BookmarkItem; isDuplicate: boolean } {
    const valid = validateWebUrl(input.url);
    if (!valid.ok || !valid.url || valid.isInternalNewTab) {
      throw new Error(valid.reason || 'Only http/https URLs can be bookmarked.');
    }

    const existing = this.findBookmarkByUrl(profileId, valid.url);
    const id = `bm-${crypto.randomUUID().slice(0, 8)}`;
    const now = Date.now();
    const maxPos = this.db
      .prepare('SELECT COALESCE(MAX(position), -1) as m FROM bookmarks WHERE profile_id = ?')
      .get(profileId) as { m: number };
    const safeFavicon =
      input.faviconUrl && /^https?:\/\//i.test(input.faviconUrl) ? input.faviconUrl : null;
    const title = input.title.trim().slice(0, 240) || valid.url;
    const folderId = input.folderId ?? null;

    this.db
      .prepare(
        'INSERT INTO bookmarks (id, profile_id, folder_id, title, url, favicon_url, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(id, profileId, folderId, title, valid.url, safeFavicon, maxPos.m + 1, now);

    return {
      bookmark: {
        id,
        profileId,
        folderId,
        title,
        url: valid.url,
        faviconUrl: safeFavicon,
        position: maxPos.m + 1,
        createdAt: now,
      },
      isDuplicate: Boolean(existing),
    };
  }

  updateBookmark(
    profileId: string,
    input: { id: string; title?: string; url?: string; folderId?: string | null; position?: number }
  ): BookmarkItem | null {
    const current = this.listBookmarks(profileId).find((b) => b.id === input.id);
    if (!current) return null;

    let nextUrl = current.url;
    if (input.url !== undefined) {
      const valid = validateWebUrl(input.url);
      if (!valid.ok || !valid.url || valid.isInternalNewTab) {
        throw new Error(valid.reason || 'Invalid bookmark URL.');
      }
      nextUrl = valid.url;
    }

    const nextTitle = input.title !== undefined ? input.title.trim().slice(0, 240) : current.title;
    const nextFolder = input.folderId !== undefined ? input.folderId : current.folderId;
    const nextPos = input.position !== undefined ? input.position : current.position;

    this.db
      .prepare(
        'UPDATE bookmarks SET title = ?, url = ?, folder_id = ?, position = ? WHERE id = ? AND profile_id = ?'
      )
      .run(nextTitle, nextUrl, nextFolder, nextPos, input.id, profileId);

    return this.listBookmarks(profileId).find((b) => b.id === input.id) ?? null;
  }

  deleteBookmark(profileId: string, bookmarkId: string): boolean {
    const res = this.db
      .prepare('DELETE FROM bookmarks WHERE id = ? AND profile_id = ?')
      .run(bookmarkId, profileId);
    return res.changes > 0;
  }

  previewBookmarkHtmlImport(profileId: string, html: string): BookmarkImportPreview {
    const existingUrls = new Set(this.listBookmarks(profileId).map((b) => b.url));
    return parseBookmarksHtmlPreview(html, existingUrls);
  }

  importBookmarksFromHtml(
    profileId: string,
    html: string,
    skipDuplicates = true
  ): { importedCount: number; skippedDuplicates: number; rejectedUnsafeCount: number } {
    const preview = this.previewBookmarkHtmlImport(profileId, html);
    const folderCache = new Map<string, string>();
    for (const f of this.listBookmarkFolders(profileId)) {
      folderCache.set(f.title.toLowerCase(), f.id);
    }

    let importedCount = 0;
    let skippedDuplicates = 0;

    this.runInTransaction(() => {
      for (const entry of preview.entries) {
        if (skipDuplicates && entry.isDuplicate) {
          skippedDuplicates += 1;
          continue;
        }
        let folderId: string | null = null;
        if (entry.folderTitle) {
          const key = entry.folderTitle.toLowerCase();
          folderId = folderCache.get(key) ?? null;
          if (!folderId) {
            const createdFolder = this.createBookmarkFolder(profileId, entry.folderTitle, null);
            folderId = createdFolder.id;
            folderCache.set(key, folderId);
          }
        }
        this.createBookmark(profileId, {
          title: entry.title,
          url: entry.url,
          folderId,
        });
        importedCount += 1;
      }
    });

    return {
      importedCount,
      skippedDuplicates,
      rejectedUnsafeCount: preview.rejectedUnsafeCount,
    };
  }

  exportBookmarksHtml(profileId: string): string {
    return exportBookmarksToNetscapeHtml(
      this.listBookmarks(profileId),
      this.listBookmarkFolders(profileId)
    );
  }

  exportBookmarksJson(profileId: string): string {
    return exportBookmarksToJson(
      this.listBookmarks(profileId),
      this.listBookmarkFolders(profileId)
    );
  }

  // ==================== HISTORY ====================

  recordHistoryVisit(
    profileId: string,
    rawUrl: string,
    title: string,
    excludedDomains: string[] = []
  ): HistoryEntry | null {
    const sanitized = sanitizeHistoryUrl(rawUrl, excludedDomains);
    if (!sanitized.eligible || !sanitized.sanitizedUrl || !sanitized.domain) {
      return null;
    }

    const now = Date.now();
    const safeTitle = (title || sanitized.sanitizedUrl).slice(0, 240);
    const recentSame = this.db
      .prepare(
        'SELECT id, visit_count FROM history_entries WHERE profile_id = ? AND url = ? ORDER BY visited_at DESC LIMIT 1'
      )
      .get(profileId, sanitized.sanitizedUrl) as { id: string; visit_count: number } | undefined;

    if (recentSame) {
      const nextCount = recentSame.visit_count + 1;
      this.db
        .prepare('UPDATE history_entries SET title = ?, visit_count = ?, visited_at = ? WHERE id = ?')
        .run(safeTitle, nextCount, now, recentSame.id);
      return {
        id: recentSame.id,
        profileId,
        url: sanitized.sanitizedUrl,
        title: safeTitle,
        domain: sanitized.domain,
        visitCount: nextCount,
        visitedAt: now,
      };
    }

    const id = `hist-${crypto.randomUUID().slice(0, 10)}`;
    this.db
      .prepare(
        'INSERT INTO history_entries (id, profile_id, url, title, domain, visit_count, visited_at) VALUES (?, ?, ?, ?, ?, 1, ?)'
      )
      .run(id, profileId, sanitized.sanitizedUrl, safeTitle, sanitized.domain, now);

    return {
      id,
      profileId,
      url: sanitized.sanitizedUrl,
      title: safeTitle,
      domain: sanitized.domain,
      visitCount: 1,
      visitedAt: now,
    };
  }

  queryHistory(
    profileId: string,
    filter: {
      search?: string;
      domain?: string;
      startTime?: number;
      endTime?: number;
      limit?: number;
    } = {}
  ): HistoryEntry[] {
    const clauses: string[] = ['profile_id = ?'];
    const params: Array<string | number> = [profileId];

    if (filter.search?.trim()) {
      const like = `%${filter.search.trim()}%`;
      clauses.push('(LOWER(title) LIKE LOWER(?) OR LOWER(url) LIKE LOWER(?) OR LOWER(domain) LIKE LOWER(?))');
      params.push(like, like, like);
    }
    if (filter.domain?.trim()) {
      clauses.push('LOWER(domain) = LOWER(?)');
      params.push(filter.domain.trim());
    }
    if (typeof filter.startTime === 'number') {
      clauses.push('visited_at >= ?');
      params.push(filter.startTime);
    }
    if (typeof filter.endTime === 'number') {
      clauses.push('visited_at <= ?');
      params.push(filter.endTime);
    }

    const limit = Math.max(1, Math.min(1000, filter.limit ?? 300));
    params.push(limit);

    const rows = this.db
      .prepare(
        `SELECT id, profile_id, url, title, domain, visit_count, visited_at FROM history_entries WHERE ${clauses.join(
          ' AND '
        )} ORDER BY visited_at DESC LIMIT ?`
      )
      .all(...params) as Array<{
      id: string;
      profile_id: string;
      url: string;
      title: string;
      domain: string;
      visit_count: number;
      visited_at: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      profileId: r.profile_id,
      url: r.url,
      title: r.title,
      domain: r.domain,
      visitCount: r.visit_count,
      visitedAt: r.visited_at,
    }));
  }

  deleteHistoryEntries(profileId: string, ids: string[]): number {
    if (ids.length === 0) return 0;
    let deleted = 0;
    this.runInTransaction(() => {
      const stmt = this.db.prepare('DELETE FROM history_entries WHERE id = ? AND profile_id = ?');
      for (const id of ids) {
        deleted += Number(stmt.run(id, profileId).changes);
      }
    });
    return deleted;
  }

  deleteHistoryRange(profileId: string, startTime: number, endTime: number): number {
    const res = this.db
      .prepare('DELETE FROM history_entries WHERE profile_id = ? AND visited_at >= ? AND visited_at <= ?')
      .run(profileId, startTime, endTime);
    return Number(res.changes);
  }

  clearHistory(profileId: string): number {
    const res = this.db.prepare('DELETE FROM history_entries WHERE profile_id = ?').run(profileId);
    return Number(res.changes);
  }

  purgeOldHistory(profileId: string, retentionDays: number): number {
    if (retentionDays <= 0) return 0;
    const cutoff = Date.now() - retentionDays * 86_400_000;
    const res = this.db
      .prepare('DELETE FROM history_entries WHERE profile_id = ? AND visited_at < ?')
      .run(profileId, cutoff);
    return Number(res.changes);
  }

  exportHistoryJson(profileId: string): string {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        profileId,
        entries: this.queryHistory(profileId, { limit: 1000 }),
      },
      null,
      2
    );
  }

  // ==================== DOWNLOADS ====================

  upsertDownload(profileId: string, item: DownloadItemSnapshot): void {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO download_records (id, profile_id, filename, url, save_path, total_bytes, received_bytes, state, started_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           filename = excluded.filename,
           save_path = excluded.save_path,
           total_bytes = excluded.total_bytes,
           received_bytes = excluded.received_bytes,
           state = excluded.state,
           updated_at = excluded.updated_at`
      )
      .run(
        item.id,
        profileId,
        item.filename.slice(0, 240),
        item.url.slice(0, 4096),
        item.savePath.slice(0, 1024),
        item.totalBytes,
        item.receivedBytes,
        item.state,
        item.startedAt ?? now,
        now
      );
  }

  listDownloads(profileId: string, stateFilter?: string, search?: string): DownloadItemSnapshot[] {
    const clauses = ['profile_id = ?'];
    const params: Array<string | number> = [profileId];
    if (stateFilter && stateFilter !== 'all') {
      clauses.push('state = ?');
      params.push(stateFilter);
    }
    if (search?.trim()) {
      clauses.push('(LOWER(filename) LIKE LOWER(?) OR LOWER(url) LIKE LOWER(?))');
      const like = `%${search.trim()}%`;
      params.push(like, like);
    }
    const rows = this.db
      .prepare(
        `SELECT id, profile_id, filename, url, save_path, total_bytes, received_bytes, state, started_at, updated_at FROM download_records WHERE ${clauses.join(
          ' AND '
        )} ORDER BY updated_at DESC LIMIT 200`
      )
      .all(...params) as Array<{
      id: string;
      profile_id: string;
      filename: string;
      url: string;
      save_path: string;
      total_bytes: number;
      received_bytes: number;
      state: DownloadItemSnapshot['state'];
      started_at: number;
      updated_at: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      profileId: r.profile_id,
      filename: r.filename,
      url: r.url,
      savePath: r.save_path,
      totalBytes: r.total_bytes,
      receivedBytes: r.received_bytes,
      state: r.state,
      startedAt: r.started_at,
      updatedAt: r.updated_at,
    }));
  }

  removeDownloadRecord(profileId: string, downloadId: string): boolean {
    const res = this.db
      .prepare('DELETE FROM download_records WHERE id = ? AND profile_id = ?')
      .run(downloadId, profileId);
    return res.changes > 0;
  }

  // ==================== SESSIONS & CRASH RECOVERY ====================

  saveBrowserSession(snapshot: {
    profileId: string;
    windowBounds: { x?: number; y?: number; width: number; height: number } | null;
    activeWorkspaceId: string | null;
    splitState: SplitViewState | null;
    shutdownClean: boolean;
  }): void {
    const sessionId = `sess-${snapshot.profileId}`;
    this.db
      .prepare(
        `INSERT INTO browser_sessions (id, profile_id, window_bounds_json, active_workspace_id, split_state_json, shutdown_clean, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           window_bounds_json = excluded.window_bounds_json,
           active_workspace_id = excluded.active_workspace_id,
           split_state_json = excluded.split_state_json,
           shutdown_clean = excluded.shutdown_clean,
           updated_at = excluded.updated_at`
      )
      .run(
        sessionId,
        snapshot.profileId,
        JSON.stringify(snapshot.windowBounds ?? null),
        snapshot.activeWorkspaceId,
        JSON.stringify(snapshot.splitState ?? null),
        snapshot.shutdownClean ? 1 : 0,
        Date.now()
      );
  }

  loadBrowserSession(profileId: string): PersistedSessionSnapshot | null {
    const r = this.db
      .prepare(
        'SELECT id, profile_id, window_bounds_json, active_workspace_id, split_state_json, shutdown_clean, updated_at FROM browser_sessions WHERE profile_id = ? ORDER BY updated_at DESC LIMIT 1'
      )
      .get(profileId) as
      | {
          id: string;
          profile_id: string;
          window_bounds_json: string;
          active_workspace_id: string | null;
          split_state_json: string;
          shutdown_clean: number;
          updated_at: number;
        }
      | undefined;

    if (!r) return null;
    return {
      id: r.id,
      profileId: r.profile_id,
      windowBounds: safeParseJson(r.window_bounds_json, null),
      activeWorkspaceId: r.active_workspace_id,
      splitState: safeParseJson(r.split_state_json, null),
      shutdownClean: r.shutdown_clean === 1,
      updatedAt: r.updated_at,
    };
  }

  markSessionShutdownClean(profileId: string, clean: boolean): void {
    this.db
      .prepare('UPDATE browser_sessions SET shutdown_clean = ?, updated_at = ? WHERE profile_id = ?')
      .run(clean ? 1 : 0, Date.now(), profileId);
  }

  // ==================== SITE PREFERENCES, PERMISSIONS & SETTINGS ====================

  upsertReaderScroll(profileId: string, rawUrl: string, scrollRatio: number): void {
    const valid = validateWebUrl(rawUrl);
    if (!valid.ok || !valid.url) return;
    const origin = valid.origin || valid.url;
    const id = `sp-${profileId}-${crypto.createHash('sha256').update(origin).digest('hex').slice(0, 12)}`;
    const existing = this.db
      .prepare('SELECT reader_scroll_json FROM site_preferences WHERE profile_id = ? AND origin = ?')
      .get(profileId, origin) as { reader_scroll_json: string } | undefined;
    const map = safeParseJson<Record<string, number>>(existing?.reader_scroll_json ?? '{}', {});
    map[valid.url] = Math.max(0, Math.min(1, scrollRatio));

    this.db
      .prepare(
        `INSERT INTO site_preferences (id, profile_id, origin, zoom_factor, reader_scroll_json, updated_at)
         VALUES (?, ?, ?, 1.0, ?, ?)
         ON CONFLICT(profile_id, origin) DO UPDATE SET
           reader_scroll_json = excluded.reader_scroll_json,
           updated_at = excluded.updated_at`
      )
      .run(id, profileId, origin, JSON.stringify(map), Date.now());
  }

  getReaderScroll(profileId: string, rawUrl: string): number {
    const valid = validateWebUrl(rawUrl);
    if (!valid.ok || !valid.url) return 0;
    const origin = valid.origin || valid.url;
    const row = this.db
      .prepare('SELECT reader_scroll_json FROM site_preferences WHERE profile_id = ? AND origin = ?')
      .get(profileId, origin) as { reader_scroll_json: string } | undefined;
    if (!row) return 0;
    const map = safeParseJson<Record<string, number>>(row.reader_scroll_json, {});
    return map[valid.url] ?? 0;
  }

  listSitePermissions(profileId: string): SitePermissionRecord[] {
    const rows = this.db
      .prepare(
        'SELECT id, profile_id, origin, permission, decision, updated_at FROM site_permissions WHERE profile_id = ? ORDER BY updated_at DESC'
      )
      .all(profileId) as Array<{
      id: string;
      profile_id: string;
      origin: string;
      permission: string;
      decision: 'allow' | 'deny';
      updated_at: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      profileId: r.profile_id,
      origin: r.origin,
      permission: r.permission,
      decision: r.decision,
      updatedAt: r.updated_at,
    }));
  }

  setSitePermission(
    profileId: string,
    origin: string,
    permission: string,
    decision: 'allow' | 'deny'
  ): void {
    const id = `perm-${crypto.randomUUID().slice(0, 8)}`;
    this.db
      .prepare(
        `INSERT INTO site_permissions (id, profile_id, origin, permission, decision, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(profile_id, origin, permission) DO UPDATE SET
           decision = excluded.decision,
           updated_at = excluded.updated_at`
      )
      .run(id, profileId, origin, permission, decision, Date.now());
  }

  revokeSitePermission(profileId: string, origin: string, permission: string): boolean {
    const res = this.db
      .prepare('DELETE FROM site_permissions WHERE profile_id = ? AND origin = ? AND permission = ?')
      .run(profileId, origin, permission);
    return res.changes > 0;
  }

  getSetting<T>(profileId: string, key: string, fallback: T): T {
    const row = this.db
      .prepare('SELECT value_json FROM settings WHERE key = ? AND profile_id = ?')
      .get(key, profileId) as { value_json: string } | undefined;
    if (!row) return fallback;
    return safeParseJson<T>(row.value_json, fallback);
  }

  setSetting<T>(profileId: string, key: string, value: T): void {
    this.db
      .prepare(
        `INSERT INTO settings (key, profile_id, value_json, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(key, profile_id) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = excluded.updated_at`
      )
      .run(key, profileId, JSON.stringify(value), Date.now());
  }

  getProfileSettings(profileId: string, defaultSettings: BrowserSettings): BrowserSettings {
    return this.getSetting<BrowserSettings>(profileId, 'browser_settings', defaultSettings);
  }

  saveProfileSettings(profileId: string, settings: BrowserSettings): void {
    this.setSetting(profileId, 'browser_settings', settings);
  }

  // ==================== PHASE 3: LOCAL AI & VERB PULSE ====================

  syncModelRegistry(entries: ModelRegistryEntry[]): void {
    this.runInTransaction(() => {
      const stmt = this.db.prepare(
        `INSERT INTO model_registry (id, manifest_json, verified_date, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           manifest_json = excluded.manifest_json,
           verified_date = excluded.verified_date,
           updated_at = excluded.updated_at`
      );
      const now = Date.now();
      for (const e of entries) {
        stmt.run(e.id, JSON.stringify(e), e.verifiedDate, now);
      }
    });
  }

  listModelRegistry(): ModelRegistryEntry[] {
    const rows = this.db
      .prepare('SELECT manifest_json FROM model_registry ORDER BY id ASC')
      .all() as Array<{ manifest_json: string }>;
    return rows
      .map((r) => safeParseJson<ModelRegistryEntry | null>(r.manifest_json, null))
      .filter((x): x is ModelRegistryEntry => Boolean(x));
  }

  upsertInstalledModel(model: InstalledModelRecord): void {
    this.db
      .prepare(
        `INSERT INTO installed_models (
           id, registry_id, provider, display_name, family, parameter_count,
           quantization, format, file_path, size_bytes, sha256, license,
           context_length, capabilities_json, installed_at, last_used_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           registry_id = excluded.registry_id,
           provider = excluded.provider,
           display_name = excluded.display_name,
           family = excluded.family,
           parameter_count = excluded.parameter_count,
           quantization = excluded.quantization,
           format = excluded.format,
           file_path = excluded.file_path,
           size_bytes = excluded.size_bytes,
           sha256 = excluded.sha256,
           license = excluded.license,
           context_length = excluded.context_length,
           capabilities_json = excluded.capabilities_json,
           installed_at = excluded.installed_at,
           last_used_at = excluded.last_used_at`
      )
      .run(
        model.id,
        model.registryId,
        model.provider,
        model.displayName,
        model.family,
        model.parameterCount,
        model.quantization,
        model.format,
        model.filePath,
        model.sizeBytes,
        model.sha256,
        model.license,
        model.contextLength,
        JSON.stringify(model.capabilities),
        model.installedAt,
        model.lastUsedAt
      );
  }

  listInstalledModels(): InstalledModelRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM installed_models ORDER BY installed_at DESC')
      .all() as Array<{
      id: string;
      registry_id: string | null;
      provider: AiProviderId;
      display_name: string;
      family: string;
      parameter_count: string;
      quantization: string;
      format: string;
      file_path: string;
      size_bytes: number;
      sha256: string;
      license: string;
      context_length: number;
      capabilities_json: string;
      installed_at: number;
      last_used_at: number | null;
    }>;
    return rows.map((r) => ({
      id: r.id,
      registryId: r.registry_id,
      provider: r.provider,
      displayName: r.display_name,
      family: r.family,
      parameterCount: r.parameter_count,
      quantization: r.quantization,
      format: r.format,
      filePath: r.file_path,
      sizeBytes: r.size_bytes,
      sha256: r.sha256,
      license: r.license,
      contextLength: r.context_length,
      capabilities: safeParseJson<AiCapability[]>(r.capabilities_json, ['chat']),
      installedAt: r.installed_at,
      lastUsedAt: r.last_used_at,
    }));
  }

  getInstalledModel(id: string): InstalledModelRecord | null {
    return this.listInstalledModels().find((m) => m.id === id) ?? null;
  }

  touchInstalledModelLastUsed(id: string): void {
    this.db.prepare('UPDATE installed_models SET last_used_at = ? WHERE id = ?').run(Date.now(), id);
  }

  deleteInstalledModel(id: string): boolean {
    const res = this.db.prepare('DELETE FROM installed_models WHERE id = ?').run(id);
    return res.changes > 0;
  }

  upsertModelDownload(dl: ModelDownloadState): void {
    this.db
      .prepare(
        `INSERT INTO model_downloads (
           id, model_id, display_name, source_url, dest_path, total_bytes,
           received_bytes, status, error, started_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           total_bytes = excluded.total_bytes,
           received_bytes = excluded.received_bytes,
           status = excluded.status,
           error = excluded.error,
           updated_at = excluded.updated_at`
      )
      .run(
        dl.id,
        dl.modelId,
        dl.displayName,
        dl.sourceUrl,
        dl.destPath,
        dl.totalBytes,
        dl.receivedBytes,
        dl.status,
        dl.error,
        dl.startedAt,
        dl.updatedAt
      );
  }

  listModelDownloads(): ModelDownloadState[] {
    const rows = this.db
      .prepare('SELECT * FROM model_downloads ORDER BY updated_at DESC LIMIT 50')
      .all() as Array<{
      id: string;
      model_id: string;
      display_name: string;
      source_url: string;
      dest_path: string;
      total_bytes: number;
      received_bytes: number;
      status: ModelDownloadState['status'];
      error: string | null;
      started_at: number;
      updated_at: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      modelId: r.model_id,
      displayName: r.display_name,
      sourceUrl: r.source_url,
      destPath: r.dest_path,
      totalBytes: r.total_bytes,
      receivedBytes: r.received_bytes,
      speedBytesPerSec: 0,
      etaSeconds: null,
      status: r.status,
      error: r.error,
      startedAt: r.started_at,
      updatedAt: r.updated_at,
    }));
  }

  deleteModelDownload(id: string): boolean {
    return this.db.prepare('DELETE FROM model_downloads WHERE id = ?').run(id).changes > 0;
  }

  listAiPerformanceProfiles(): AiPerformanceProfileConfig[] {
    const rows = this.db
      .prepare('SELECT config_json FROM ai_performance_profiles ORDER BY id ASC')
      .all() as Array<{ config_json: string }>;
    const parsed = rows
      .map((r) => safeParseJson<AiPerformanceProfileConfig | null>(r.config_json, null))
      .filter((x): x is AiPerformanceProfileConfig => Boolean(x));
    return parsed.length > 0 ? parsed : DEFAULT_AI_PERFORMANCE_PROFILES;
  }

  getAiRuntimeSettings(profileId: string): AiRuntimeSettings {
    const row = this.db
      .prepare('SELECT * FROM ai_runtime_settings WHERE profile_id = ?')
      .get(profileId) as
      | {
          profile_id: string;
          ai_enabled: number;
          setup_completed: number;
          setup_skipped: number;
          selected_provider: AiProviderId;
          selected_model_id: string | null;
          operating_mode: AiOperatingMode;
          custom_context_length: number | null;
          custom_max_output_tokens: number | null;
          custom_cpu_threads: number | null;
          enable_thinking: number;
          updated_at: number;
        }
      | undefined;
    if (!row) {
      return {
        profileId,
        aiEnabled: false,
        setupCompleted: false,
        setupSkipped: false,
        selectedProvider: 'embedded',
        selectedModelId: null,
        operatingMode: 'balanced',
        customContextLength: null,
        customMaxOutputTokens: null,
        customCpuThreads: null,
        enableThinking: false,
        updatedAt: Date.now(),
      };
    }
    return {
      profileId: row.profile_id,
      aiEnabled: Boolean(row.ai_enabled),
      setupCompleted: Boolean(row.setup_completed),
      setupSkipped: Boolean(row.setup_skipped),
      selectedProvider: row.selected_provider,
      selectedModelId: row.selected_model_id,
      operatingMode: row.operating_mode,
      customContextLength: row.custom_context_length,
      customMaxOutputTokens: row.custom_max_output_tokens,
      customCpuThreads: row.custom_cpu_threads,
      enableThinking: Boolean(row.enable_thinking),
      updatedAt: row.updated_at,
    };
  }

  updateAiRuntimeSettings(
    profileId: string,
    patch: Partial<Omit<AiRuntimeSettings, 'profileId' | 'updatedAt'>>
  ): AiRuntimeSettings {
    const current = this.getAiRuntimeSettings(profileId);
    const next: AiRuntimeSettings = {
      ...current,
      ...patch,
      profileId,
      updatedAt: Date.now(),
    };
    this.db
      .prepare(
        `INSERT INTO ai_runtime_settings (
           profile_id, ai_enabled, setup_completed, setup_skipped, selected_provider,
           selected_model_id, operating_mode, custom_context_length, custom_max_output_tokens,
           custom_cpu_threads, enable_thinking, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(profile_id) DO UPDATE SET
           ai_enabled = excluded.ai_enabled,
           setup_completed = excluded.setup_completed,
           setup_skipped = excluded.setup_skipped,
           selected_provider = excluded.selected_provider,
           selected_model_id = excluded.selected_model_id,
           operating_mode = excluded.operating_mode,
           custom_context_length = excluded.custom_context_length,
           custom_max_output_tokens = excluded.custom_max_output_tokens,
           custom_cpu_threads = excluded.custom_cpu_threads,
           enable_thinking = excluded.enable_thinking,
           updated_at = excluded.updated_at`
      )
      .run(
        profileId,
        next.aiEnabled ? 1 : 0,
        next.setupCompleted ? 1 : 0,
        next.setupSkipped ? 1 : 0,
        next.selectedProvider,
        next.selectedModelId,
        next.operatingMode,
        next.customContextLength,
        next.customMaxOutputTokens,
        next.customCpuThreads,
        next.enableThinking ? 1 : 0,
        next.updatedAt
      );
    return next;
  }

  // ==================== PHASE 4: VERB INTELLIGENCE & CONVERSATIONS ====================

  getAssistantPreferences(profileId: string): AssistantPreferences {
    const pref = this.db
      .prepare('SELECT * FROM conversation_preferences WHERE profile_id = ?')
      .get(profileId) as
      | {
          default_language: AssistantLanguage;
          explain_depth: ExplainDepth;
          summary_length: SummaryLength;
          write_tone: WriteTone;
          retention_days: number;
          ephemeral_by_default: number;
          updated_at: number;
        }
      | undefined;

    const settings = this.db
      .prepare('SELECT * FROM assistant_settings WHERE profile_id = ?')
      .get(profileId) as
      | {
          sidebar_open: number;
          sidebar_width: number;
          locked_model_id: string | null;
          updated_at: number;
        }
      | undefined;

    return {
      profileId,
      defaultLanguage: pref?.default_language ?? 'en',
      explainDepth: pref?.explain_depth ?? 'detailed',
      summaryLength: pref?.summary_length ?? 'bullets',
      writeTone: pref?.write_tone ?? 'professional',
      retentionDays: pref?.retention_days ?? 90,
      ephemeralByDefault: Boolean(pref?.ephemeral_by_default ?? 0),
      sidebarOpen: Boolean(settings?.sidebar_open ?? 0),
      sidebarWidth: settings?.sidebar_width ?? 380,
      lockedModelId: settings?.locked_model_id ?? null,
      updatedAt: Math.max(pref?.updated_at ?? 0, settings?.updated_at ?? 0) || Date.now(),
    };
  }

  updateAssistantPreferences(
    profileId: string,
    patch: Partial<Omit<AssistantPreferences, 'profileId' | 'updatedAt'>>
  ): AssistantPreferences {
    const cur = this.getAssistantPreferences(profileId);
    const next: AssistantPreferences = {
      ...cur,
      ...patch,
      profileId,
      sidebarWidth: Math.max(280, Math.min(620, patch.sidebarWidth ?? cur.sidebarWidth)),
      updatedAt: Date.now(),
    };

    this.runInTransaction(() => {
      this.db
        .prepare(
          `INSERT INTO conversation_preferences (
             profile_id, default_language, explain_depth, summary_length, write_tone,
             retention_days, ephemeral_by_default, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(profile_id) DO UPDATE SET
             default_language = excluded.default_language,
             explain_depth = excluded.explain_depth,
             summary_length = excluded.summary_length,
             write_tone = excluded.write_tone,
             retention_days = excluded.retention_days,
             ephemeral_by_default = excluded.ephemeral_by_default,
             updated_at = excluded.updated_at`
        )
        .run(
          profileId,
          next.defaultLanguage,
          next.explainDepth,
          next.summaryLength,
          next.writeTone,
          next.retentionDays,
          next.ephemeralByDefault ? 1 : 0,
          next.updatedAt
        );

      this.db
        .prepare(
          `INSERT INTO assistant_settings (
             profile_id, sidebar_open, sidebar_width, locked_model_id, updated_at
           ) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(profile_id) DO UPDATE SET
             sidebar_open = excluded.sidebar_open,
             sidebar_width = excluded.sidebar_width,
             locked_model_id = excluded.locked_model_id,
             updated_at = excluded.updated_at`
        )
        .run(
          profileId,
          next.sidebarOpen ? 1 : 0,
          next.sidebarWidth,
          next.lockedModelId,
          next.updatedAt
        );
    });
    return next;
  }

  createConversation(
    profileId: string,
    input: {
      id?: string;
      title?: string;
      isEphemeral?: boolean;
      taskMode?: IntelligenceTaskMode;
      languagePref?: AssistantLanguage;
    } = {}
  ): ConversationRecord {
    const now = Date.now();
    const record: ConversationRecord = {
      id: input.id || `conv-${crypto.randomUUID().slice(0, 10)}`,
      profileId,
      title: (input.title || 'New conversation').trim().slice(0, 120) || 'New conversation',
      isEphemeral: Boolean(input.isEphemeral),
      taskMode: input.taskMode ?? 'chat',
      languagePref: input.languagePref ?? 'en',
      createdAt: now,
      updatedAt: now,
    };
    if (!record.isEphemeral) {
      this.db
        .prepare(
          'INSERT INTO conversations (id, profile_id, title, is_ephemeral, task_mode, language_pref, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?)'
        )
        .run(
          record.id,
          profileId,
          record.title,
          record.taskMode,
          record.languagePref,
          record.createdAt,
          record.updatedAt
        );
    }
    return record;
  }

  listConversations(profileId: string, search?: string): ConversationRecord[] {
    const trimmedSearch = search?.trim().toLowerCase() || '';
    const rows = (
      trimmedSearch
        ? this.db
            .prepare(
              'SELECT * FROM conversations WHERE profile_id = ? AND LOWER(title) LIKE ? ORDER BY updated_at DESC LIMIT 100'
            )
            .all(profileId, `%${trimmedSearch}%`)
        : this.db
            .prepare('SELECT * FROM conversations WHERE profile_id = ? ORDER BY updated_at DESC LIMIT 100')
            .all(profileId)
    ) as Array<{
      id: string;
      profile_id: string;
      title: string;
      is_ephemeral: number;
      task_mode: IntelligenceTaskMode;
      language_pref: AssistantLanguage;
      created_at: number;
      updated_at: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      profileId: r.profile_id,
      title: r.title,
      isEphemeral: Boolean(r.is_ephemeral),
      taskMode: r.task_mode,
      languagePref: r.language_pref,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  renameConversation(profileId: string, conversationId: string, title: string): boolean {
    const clean = title.trim().slice(0, 120);
    if (!clean) return false;
    const res = this.db
      .prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ? AND profile_id = ?')
      .run(clean, Date.now(), conversationId, profileId);
    return res.changes > 0;
  }

  deleteConversation(profileId: string, conversationId: string): boolean {
    const res = this.db
      .prepare('DELETE FROM conversations WHERE id = ? AND profile_id = ?')
      .run(conversationId, profileId);
    return res.changes > 0;
  }

  clearConversations(profileId: string): number {
    const res = this.db.prepare('DELETE FROM conversations WHERE profile_id = ?').run(profileId);
    return Number(res.changes);
  }

  purgeExpiredConversations(profileId: string, retentionDays: number): number {
    if (retentionDays <= 0) return 0;
    const cutoff = Date.now() - retentionDays * 86_400_000;
    const res = this.db
      .prepare('DELETE FROM conversations WHERE profile_id = ? AND updated_at < ?')
      .run(profileId, cutoff);
    return Number(res.changes);
  }

  upsertConversationMessage(msg: ConversationMessageRecord): void {
    this.runInTransaction(() => {
      this.db
        .prepare(
          `INSERT INTO conversation_messages (
             id, conversation_id, profile_id, role, content, status, task_mode,
             citations_json, grounding_note, model_id, provider, stats_json, error, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             content = excluded.content,
             status = excluded.status,
             citations_json = excluded.citations_json,
             grounding_note = excluded.grounding_note,
             model_id = excluded.model_id,
             provider = excluded.provider,
             stats_json = excluded.stats_json,
             error = excluded.error`
        )
        .run(
          msg.id,
          msg.conversationId,
          msg.profileId,
          msg.role,
          msg.content,
          msg.status,
          msg.taskMode,
          JSON.stringify(msg.citations),
          msg.groundingNote,
          msg.modelId,
          msg.provider,
          msg.stats ? JSON.stringify(msg.stats) : null,
          msg.error,
          msg.createdAt
        );
      this.db
        .prepare('UPDATE conversations SET updated_at = ? WHERE id = ? AND profile_id = ?')
        .run(Date.now(), msg.conversationId, msg.profileId);
    });
  }

  listConversationMessages(profileId: string, conversationId: string): ConversationMessageRecord[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM conversation_messages WHERE profile_id = ? AND conversation_id = ? ORDER BY created_at ASC'
      )
      .all(profileId, conversationId) as Array<{
      id: string;
      conversation_id: string;
      profile_id: string;
      role: 'user' | 'assistant';
      content: string;
      status: ConversationMessageRecord['status'];
      task_mode: IntelligenceTaskMode;
      citations_json: string;
      grounding_note: string | null;
      model_id: string | null;
      provider: AiProviderId | null;
      stats_json: string | null;
      error: string | null;
      created_at: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      conversationId: r.conversation_id,
      profileId: r.profile_id,
      role: r.role,
      content: r.content,
      status: r.status,
      taskMode: r.task_mode,
      citations: safeParseJson<ValidatedCitation[]>(r.citations_json, []),
      groundingNote: r.grounding_note,
      modelId: r.model_id,
      provider: r.provider,
      stats: r.stats_json ? safeParseJson<AiGenerationStats | null>(r.stats_json, null) : null,
      error: r.error,
      createdAt: r.created_at,
    }));
  }

  deleteMessagesFromCreatedAt(
    profileId: string,
    conversationId: string,
    fromCreatedAt: number
  ): number {
    const res = this.db
      .prepare(
        'DELETE FROM conversation_messages WHERE profile_id = ? AND conversation_id = ? AND created_at >= ?'
      )
      .run(profileId, conversationId, fromCreatedAt);
    return Number(res.changes);
  }

  upsertConversationSource(conversationId: string, src: ContextSourceRecord): void {
    this.db
      .prepare(
        `INSERT INTO conversation_sources (
           id, conversation_id, profile_id, source_label, source_type, tab_id,
           navigation_epoch, url, title, excerpt, char_count, original_char_count,
           truncated, coverage_pct, redacted_count, trust_level, stale, stale_reason,
           metadata_json, extracted_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           source_label = excluded.source_label,
           excerpt = excluded.excerpt,
           char_count = excluded.char_count,
           original_char_count = excluded.original_char_count,
           truncated = excluded.truncated,
           coverage_pct = excluded.coverage_pct,
           redacted_count = excluded.redacted_count,
           stale = excluded.stale,
           stale_reason = excluded.stale_reason,
           metadata_json = excluded.metadata_json,
           extracted_at = excluded.extracted_at`
      )
      .run(
        src.id,
        conversationId,
        src.profileId,
        src.sourceLabel,
        src.sourceType,
        src.tabId,
        src.navigationEpoch,
        src.url,
        src.title,
        src.excerpt,
        src.charCount,
        src.originalCharCount,
        src.truncated ? 1 : 0,
        src.coveragePct,
        src.redactedCount,
        src.trustLevel,
        src.stale ? 1 : 0,
        src.staleReason ?? null,
        JSON.stringify(src.metadata ?? {}),
        src.extractedAt
      );
  }

  listConversationSources(profileId: string, conversationId: string): ContextSourceRecord[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM conversation_sources WHERE profile_id = ? AND conversation_id = ? ORDER BY extracted_at ASC'
      )
      .all(profileId, conversationId) as Array<{
      id: string;
      profile_id: string;
      source_label: string;
      source_type: ContextSourceRecord['sourceType'];
      tab_id: string | null;
      navigation_epoch: number | null;
      url: string | null;
      title: string;
      excerpt: string;
      char_count: number;
      original_char_count: number;
      truncated: number;
      coverage_pct: number;
      redacted_count: number;
      trust_level: ContextSourceRecord['trustLevel'];
      stale: number;
      stale_reason: string | null;
      metadata_json: string;
      extracted_at: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      sourceLabel: r.source_label,
      sourceType: r.source_type,
      profileId: r.profile_id,
      tabId: r.tab_id,
      navigationEpoch: r.navigation_epoch,
      url: r.url,
      title: r.title,
      excerpt: r.excerpt,
      charCount: r.char_count,
      originalCharCount: r.original_char_count,
      truncated: Boolean(r.truncated),
      coveragePct: r.coverage_pct,
      redactedCount: r.redacted_count,
      trustLevel: r.trust_level,
      stale: Boolean(r.stale),
      staleReason: r.stale_reason ?? undefined,
      metadata: safeParseJson<ContextSourceRecord['metadata']>(r.metadata_json, {}),
      extractedAt: r.extracted_at,
    }));
  }

  deleteConversationSource(profileId: string, sourceId: string): boolean {
    return (
      this.db
        .prepare('DELETE FROM conversation_sources WHERE profile_id = ? AND id = ?')
        .run(profileId, sourceId).changes > 0
    );
  }

  // ==================== PHASE 5: VERB AUTOPILOT PERSISTENCE ====================

  getAgentSettings(profileId: string): AgentSettings {
    const row = this.db
      .prepare('SELECT * FROM agent_settings WHERE profile_id = ?')
      .get(profileId) as
      | {
          profile_id: string;
          autopilot_enabled: number;
          default_max_steps: number;
          default_max_duration_ms: number;
          default_max_retries: number;
          require_plan_review_complex: number;
          retention_days: number;
          updated_at: number;
        }
      | undefined;

    if (!row) {
      return {
        profileId,
        autopilotEnabled: true,
        defaultMaxSteps: 12,
        defaultMaxDurationMs: 120_000,
        defaultMaxRetries: 2,
        requirePlanReviewForComplex: true,
        retentionDays: 30,
        updatedAt: Date.now(),
      };
    }

    return {
      profileId: row.profile_id,
      autopilotEnabled: Boolean(row.autopilot_enabled),
      defaultMaxSteps: row.default_max_steps,
      defaultMaxDurationMs: row.default_max_duration_ms,
      defaultMaxRetries: row.default_max_retries,
      requirePlanReviewForComplex: Boolean(row.require_plan_review_complex),
      retentionDays: row.retention_days,
      updatedAt: row.updated_at,
    };
  }

  updateAgentSettings(
    profileId: string,
    patch: Partial<Omit<AgentSettings, 'profileId' | 'updatedAt'>>
  ): AgentSettings {
    const cur = this.getAgentSettings(profileId);
    const next: AgentSettings = {
      ...cur,
      ...patch,
      profileId,
      updatedAt: Date.now(),
    };
    this.db
      .prepare(
        `INSERT INTO agent_settings (
           profile_id, autopilot_enabled, default_max_steps, default_max_duration_ms,
           default_max_retries, require_plan_review_complex, retention_days, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(profile_id) DO UPDATE SET
           autopilot_enabled = excluded.autopilot_enabled,
           default_max_steps = excluded.default_max_steps,
           default_max_duration_ms = excluded.default_max_duration_ms,
           default_max_retries = excluded.default_max_retries,
           require_plan_review_complex = excluded.require_plan_review_complex,
           retention_days = excluded.retention_days,
           updated_at = excluded.updated_at`
      )
      .run(
        profileId,
        next.autopilotEnabled ? 1 : 0,
        next.defaultMaxSteps,
        next.defaultMaxDurationMs,
        next.defaultMaxRetries,
        next.requirePlanReviewForComplex ? 1 : 0,
        next.retentionDays,
        next.updatedAt
      );
    return next;
  }

  upsertAgentTask(task: AgentTaskRecord, envelope?: AgentAuthorizationEnvelope): void {
    this.runInTransaction(() => {
      this.db
        .prepare(
          `INSERT INTO agent_tasks (
             task_id, profile_id, workspace_id, workflow_kind, objective, state,
             step_count, max_steps, retry_count, current_tab_id, current_url,
             current_action_label, status_message, result_summary, extracted_items_json,
             error, created_at, started_at, ended_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(task_id) DO UPDATE SET
             objective = excluded.objective,
             state = excluded.state,
             step_count = excluded.step_count,
             max_steps = excluded.max_steps,
             retry_count = excluded.retry_count,
             current_tab_id = excluded.current_tab_id,
             current_url = excluded.current_url,
             current_action_label = excluded.current_action_label,
             status_message = excluded.status_message,
             result_summary = excluded.result_summary,
             extracted_items_json = excluded.extracted_items_json,
             error = excluded.error,
             started_at = excluded.started_at,
             ended_at = excluded.ended_at,
             updated_at = excluded.updated_at`
        )
        .run(
          task.taskId,
          task.profileId,
          task.workspaceId,
          task.workflowKind,
          task.objective,
          task.state,
          task.stepCount,
          task.maxSteps,
          task.retryCount,
          task.currentTabId,
          task.currentUrl,
          task.currentActionLabel,
          task.statusMessage,
          task.resultSummary,
          JSON.stringify(task.extractedItems),
          task.error,
          task.createdAt,
          task.startedAt,
          task.endedAt,
          task.updatedAt
        );

      if (envelope) {
        this.db
          .prepare(
            `INSERT INTO agent_task_scopes (task_id, profile_id, envelope_json, updated_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(task_id) DO UPDATE SET
               envelope_json = excluded.envelope_json,
               updated_at = excluded.updated_at`
          )
          .run(task.taskId, task.profileId, JSON.stringify(envelope), Date.now());
      }
    });
  }

  listAgentTasks(profileId: string, limit = 50): AgentTaskRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM agent_tasks WHERE profile_id = ? ORDER BY updated_at DESC LIMIT ?')
      .all(profileId, Math.max(1, Math.min(200, limit))) as Array<{
      task_id: string;
      profile_id: string;
      workspace_id: string;
      workflow_kind: AgentTaskRecord['workflowKind'];
      objective: string;
      state: AgentTaskRecord['state'];
      step_count: number;
      max_steps: number;
      retry_count: number;
      current_tab_id: string | null;
      current_url: string | null;
      current_action_label: string | null;
      status_message: string;
      result_summary: string | null;
      extracted_items_json: string;
      error: string | null;
      created_at: number;
      started_at: number | null;
      ended_at: number | null;
      updated_at: number;
    }>;

    return rows.map((r) => ({
      taskId: r.task_id,
      profileId: r.profile_id,
      workspaceId: r.workspace_id,
      workflowKind: r.workflow_kind,
      objective: r.objective,
      state: r.state,
      stepCount: r.step_count,
      maxSteps: r.max_steps,
      retryCount: r.retry_count,
      currentTabId: r.current_tab_id,
      currentUrl: r.current_url,
      currentActionLabel: r.current_action_label,
      statusMessage: r.status_message,
      resultSummary: r.result_summary,
      extractedItems: safeParseJson<AgentExtractedDataItem[]>(r.extracted_items_json, []),
      error: r.error,
      createdAt: r.created_at,
      startedAt: r.started_at,
      endedAt: r.ended_at,
      updatedAt: r.updated_at,
    }));
  }

  getAgentEnvelope(profileId: string, taskId: string): AgentAuthorizationEnvelope | null {
    const row = this.db
      .prepare('SELECT envelope_json FROM agent_task_scopes WHERE profile_id = ? AND task_id = ?')
      .get(profileId, taskId) as { envelope_json: string } | undefined;
    return row ? safeParseJson<AgentAuthorizationEnvelope | null>(row.envelope_json, null) : null;
  }

  saveAgentPlan(profileId: string, taskId: string, plan: AgentPlan): void {
    this.db
      .prepare(
        `INSERT INTO agent_plans (plan_id, task_id, profile_id, revision, plan_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(plan_id) DO UPDATE SET
           revision = excluded.revision,
           plan_json = excluded.plan_json`
      )
      .run(plan.planId, taskId, profileId, plan.revision, JSON.stringify(plan), plan.createdAt);
  }

  getLatestAgentPlan(profileId: string, taskId: string): AgentPlan | null {
    const row = this.db
      .prepare(
        'SELECT plan_json FROM agent_plans WHERE profile_id = ? AND task_id = ? ORDER BY created_at DESC, revision DESC LIMIT 1'
      )
      .get(profileId, taskId) as { plan_json: string } | undefined;
    return row ? safeParseJson<AgentPlan | null>(row.plan_json, null) : null;
  }

  insertAgentAction(profileId: string, action: AgentActionLog): void {
    this.db
      .prepare(
        `INSERT INTO agent_actions (
           action_id, task_id, profile_id, step_number, tool_name, args_redacted_json,
           capability_id, risk_class, policy_decision, policy_reason, status, tab_id,
           origin, navigation_epoch, duration_ms, error, evidence_summary, executed_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(action_id) DO NOTHING`
      )
      .run(
        action.actionId,
        action.taskId,
        profileId,
        action.stepNumber,
        action.toolName,
        action.argsRedactedJson,
        action.capabilityId,
        action.riskClass,
        action.policyDecision,
        action.policyReason,
        action.status,
        action.tabId,
        action.origin,
        action.navigationEpoch,
        action.durationMs,
        action.error,
        action.evidenceSummary,
        action.executedAt
      );
  }

  listAgentActions(profileId: string, taskId: string): AgentActionLog[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM agent_actions WHERE profile_id = ? AND task_id = ? ORDER BY step_number ASC, executed_at ASC'
      )
      .all(profileId, taskId) as Array<{
      action_id: string;
      task_id: string;
      step_number: number;
      tool_name: AgentActionLog['toolName'];
      args_redacted_json: string;
      capability_id: string;
      risk_class: AgentActionLog['riskClass'];
      policy_decision: AgentActionLog['policyDecision'];
      policy_reason: string;
      status: AgentActionLog['status'];
      tab_id: string | null;
      origin: string | null;
      navigation_epoch: number | null;
      duration_ms: number;
      error: string | null;
      evidence_summary: string;
      executed_at: number;
    }>;

    return rows.map((r) => ({
      actionId: r.action_id,
      taskId: r.task_id,
      stepNumber: r.step_number,
      toolName: r.tool_name,
      argsRedactedJson: r.args_redacted_json,
      capabilityId: r.capability_id,
      riskClass: r.risk_class,
      policyDecision: r.policy_decision,
      policyReason: r.policy_reason,
      status: r.status,
      tabId: r.tab_id,
      origin: r.origin,
      navigationEpoch: r.navigation_epoch,
      durationMs: r.duration_ms,
      error: r.error,
      evidenceSummary: r.evidence_summary,
      executedAt: r.executed_at,
    }));
  }

  insertAgentObservationSummary(
    profileId: string,
    taskId: string,
    obs: AgentPageObservation
  ): void {
    this.db
      .prepare(
        `INSERT INTO agent_observations (
           observation_id, task_id, profile_id, tab_id, origin, url, title,
           navigation_epoch, observation_gen, element_count, observed_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(observation_id) DO NOTHING`
      )
      .run(
        obs.observationId,
        taskId,
        profileId,
        obs.tabId,
        obs.origin,
        obs.url,
        obs.title,
        obs.navigationEpoch,
        obs.observationGen,
        obs.elements.length,
        obs.observedAt
      );
  }

  upsertAgentApproval(profileId: string, approval: AgentApprovalRequest): void {
    this.db
      .prepare(
        `INSERT INTO agent_approvals (
           approval_id, task_id, profile_id, action_type, tool_name, destination_origin,
           target_identity, payload_preview, payload_sha256, navigation_epoch, reason,
           status, created_at, expires_at, resolved_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(approval_id) DO UPDATE SET
           status = excluded.status,
           resolved_at = excluded.resolved_at`
      )
      .run(
        approval.approvalId,
        approval.taskId,
        profileId,
        approval.actionType,
        approval.toolName,
        approval.destinationOrigin,
        approval.targetIdentity,
        approval.payloadPreview,
        approval.payloadSha256,
        approval.navigationEpoch,
        approval.reason,
        approval.status,
        approval.createdAt,
        approval.expiresAt,
        approval.resolvedAt
      );
  }

  listAgentApprovals(profileId: string, taskId: string): AgentApprovalRequest[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM agent_approvals WHERE profile_id = ? AND task_id = ? ORDER BY created_at ASC'
      )
      .all(profileId, taskId) as Array<{
      approval_id: string;
      task_id: string;
      action_type: string;
      tool_name: AgentApprovalRequest['toolName'];
      destination_origin: string;
      target_identity: string;
      payload_preview: string;
      payload_sha256: string;
      navigation_epoch: number;
      reason: string;
      status: AgentApprovalRequest['status'];
      created_at: number;
      expires_at: number;
      resolved_at: number | null;
    }>;

    return rows.map((r) => ({
      approvalId: r.approval_id,
      taskId: r.task_id,
      actionType: r.action_type,
      toolName: r.tool_name,
      destinationOrigin: r.destination_origin,
      targetIdentity: r.target_identity,
      payloadPreview: r.payload_preview,
      payloadSha256: r.payload_sha256,
      navigationEpoch: r.navigation_epoch,
      reason: r.reason,
      status: r.status,
      singleUse: true,
      createdAt: r.created_at,
      expiresAt: r.expires_at,
      resolvedAt: r.resolved_at,
    }));
  }

  insertAgentEvidence(profileId: string, receipt: AgentProofReceipt): void {
    this.db
      .prepare(
        `INSERT INTO agent_evidence (receipt_id, task_id, profile_id, final_status, receipt_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(receipt_id) DO NOTHING`
      )
      .run(
        receipt.receiptId,
        receipt.taskId,
        profileId,
        receipt.finalStatus,
        JSON.stringify(receipt),
        Date.now()
      );
  }

  getLatestAgentEvidence(profileId: string, taskId: string): AgentProofReceipt | null {
    const row = this.db
      .prepare(
        'SELECT receipt_json FROM agent_evidence WHERE profile_id = ? AND task_id = ? ORDER BY created_at DESC LIMIT 1'
      )
      .get(profileId, taskId) as { receipt_json: string } | undefined;
    return row ? safeParseJson<AgentProofReceipt | null>(row.receipt_json, null) : null;
  }

  insertAgentCheckpoint(
    profileId: string,
    taskId: string,
    state: AgentTaskRecord['state'],
    stepCount: number,
    note: string
  ): void {
    this.db
      .prepare(
        'INSERT INTO agent_checkpoints (checkpoint_id, task_id, profile_id, state, step_count, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(`chk-${crypto.randomUUID().slice(0, 8)}`, taskId, profileId, state, stepCount, note, Date.now());
  }

  insertAgentTaskEvent(profileId: string, ev: AgentTaskEvent): void {
    this.db
      .prepare(
        'INSERT INTO agent_task_events (event_id, task_id, profile_id, state, message, timestamp) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(ev.eventId, ev.taskId, profileId, ev.state, ev.message, ev.timestamp);
  }

  listAgentTaskEvents(profileId: string, taskId: string): AgentTaskEvent[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM agent_task_events WHERE profile_id = ? AND task_id = ? ORDER BY timestamp ASC'
      )
      .all(profileId, taskId) as Array<{
      event_id: string;
      task_id: string;
      state: AgentTaskEvent['state'];
      message: string;
      timestamp: number;
    }>;
    return rows.map((r) => ({
      eventId: r.event_id,
      taskId: r.task_id,
      state: r.state,
      message: r.message,
      timestamp: r.timestamp,
    }));
  }

  deleteAgentTask(profileId: string, taskId: string): boolean {
    return (
      this.db
        .prepare('DELETE FROM agent_tasks WHERE profile_id = ? AND task_id = ?')
        .run(profileId, taskId).changes > 0
    );
  }

  clearAgentTasks(profileId: string): number {
    return Number(
      this.db.prepare('DELETE FROM agent_tasks WHERE profile_id = ?').run(profileId).changes
    );
  }

  purgeExpiredAgentTasks(profileId: string, retentionDays: number): number {
    if (retentionDays <= 0) return 0;
    const cutoff = Date.now() - retentionDays * 86_400_000;
    return Number(
      this.db
        .prepare('DELETE FROM agent_tasks WHERE profile_id = ? AND updated_at < ?')
        .run(profileId, cutoff).changes
    );
  }

  // ---- Phase 6: Verb Trust (site_ai_policies) & Verb Audit (security_audit_events) ----

  upsertSiteAiPolicy(rule: {
    profileId: string;
    origin: string;
    accessLevel: SiteAiAccessLevel;
    grantAccountAccess: boolean;
    allowFormPrep: boolean;
    note?: string;
  }): SiteAiPolicyRule {
    const cleanOrigin = new URL(rule.origin).origin;
    const now = Date.now();
    const safeNote = redactAuditSecrets(rule.note ?? '').slice(0, 240);
    this.db
      .prepare(
        `INSERT INTO site_ai_policies (profile_id, origin, access_level, grant_account_access, allow_form_prep, note, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(profile_id, origin) DO UPDATE SET
           access_level = excluded.access_level,
           grant_account_access = excluded.grant_account_access,
           allow_form_prep = excluded.allow_form_prep,
           note = excluded.note,
           updated_at = excluded.updated_at`
      )
      .run(
        rule.profileId,
        cleanOrigin,
        rule.accessLevel,
        rule.grantAccountAccess ? 1 : 0,
        rule.allowFormPrep ? 1 : 0,
        safeNote,
        now
      );

    return {
      profileId: rule.profileId,
      origin: cleanOrigin,
      accessLevel: rule.accessLevel,
      grantAccountAccess: rule.grantAccountAccess,
      allowFormPrep: rule.allowFormPrep,
      note: safeNote,
      updatedAt: now,
    };
  }

  listSiteAiPolicies(profileId: string): SiteAiPolicyRule[] {
    const rows = this.db
      .prepare('SELECT * FROM site_ai_policies WHERE profile_id = ? ORDER BY updated_at DESC')
      .all(profileId) as Array<{
      profile_id: string;
      origin: string;
      access_level: SiteAiAccessLevel;
      grant_account_access: number;
      allow_form_prep: number;
      note: string;
      updated_at: number;
    }>;

    return rows.map((r) => ({
      profileId: r.profile_id,
      origin: r.origin,
      accessLevel: r.access_level,
      grantAccountAccess: Boolean(r.grant_account_access),
      allowFormPrep: Boolean(r.allow_form_prep),
      note: r.note,
      updatedAt: r.updated_at,
    }));
  }

  deleteSiteAiPolicy(profileId: string, origin: string): boolean {
    let cleanOrigin = origin;
    try {
      cleanOrigin = new URL(origin).origin;
    } catch {
      // ignore
    }
    return (
      this.db
        .prepare('DELETE FROM site_ai_policies WHERE profile_id = ? AND origin = ?')
        .run(profileId, cleanOrigin).changes > 0
    );
  }

  insertSecurityAuditEvent(ev: SecurityAuditEvent): void {
    const redactedReason = redactAuditSecrets(ev.reason).slice(0, 500);
    this.db
      .prepare(
        `INSERT INTO security_audit_events (
          event_id, profile_id, task_id, category, severity, origin,
          action_category, policy_decision, reason, verification_result,
          approval_status, automated_response, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        ev.eventId,
        ev.profileId,
        ev.taskId,
        ev.category,
        ev.severity,
        ev.origin,
        ev.actionCategory,
        ev.policyDecision,
        redactedReason,
        ev.verificationResult,
        ev.approvalStatus,
        ev.automatedResponse,
        ev.createdAt
      );

    // Enforce hard upper audit cap per profile (keep latest 2,000 events)
    this.db
      .prepare(
        `DELETE FROM security_audit_events
         WHERE profile_id = ? AND event_id NOT IN (
           SELECT event_id FROM security_audit_events WHERE profile_id = ? ORDER BY created_at DESC LIMIT 2000
         )`
      )
      .run(ev.profileId, ev.profileId);
  }

  querySecurityAuditEvents(
    profileId: string,
    opts?: {
      query?: string;
      severity?: SecuritySeverity;
      category?: SecurityEventCategory;
      taskId?: string;
      daysBack?: number;
      limit?: number;
    }
  ): SecurityAuditEvent[] {
    const clauses: string[] = ['profile_id = ?'];
    const params: Array<string | number> = [profileId];

    if (opts?.severity) {
      clauses.push('severity = ?');
      params.push(opts.severity);
    }
    if (opts?.category) {
      clauses.push('category = ?');
      params.push(opts.category);
    }
    if (opts?.taskId) {
      clauses.push('task_id = ?');
      params.push(opts.taskId);
    }
    if (opts?.daysBack && opts.daysBack > 0) {
      clauses.push('created_at >= ?');
      params.push(Date.now() - opts.daysBack * 86_400_000);
    }
    if (opts?.query && opts.query.trim()) {
      const q = `%${opts.query.trim()}%`;
      clauses.push('(reason LIKE ? OR origin LIKE ? OR category LIKE ? OR action_category LIKE ?)');
      params.push(q, q, q, q);
    }

    const limit = Math.max(1, Math.min(1000, opts?.limit ?? 150));
    params.push(limit);

    const rows = this.db
      .prepare(
        `SELECT * FROM security_audit_events WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT ?`
      )
      .all(...params) as Array<{
      event_id: string;
      profile_id: string;
      task_id: string | null;
      category: SecurityEventCategory;
      severity: SecuritySeverity;
      origin: string | null;
      action_category: string;
      policy_decision: string;
      reason: string;
      verification_result: string | null;
      approval_status: string | null;
      automated_response: string | null;
      created_at: number;
    }>;

    return rows.map((r) => ({
      eventId: r.event_id,
      profileId: r.profile_id,
      taskId: r.task_id,
      category: r.category,
      severity: r.severity,
      origin: r.origin,
      actionCategory: r.action_category,
      policyDecision: r.policy_decision,
      reason: r.reason,
      verificationResult: r.verification_result,
      approvalStatus: r.approval_status,
      automatedResponse: r.automated_response,
      createdAt: r.created_at,
    }));
  }

  clearSecurityAuditEvents(profileId: string): number {
    return Number(
      this.db.prepare('DELETE FROM security_audit_events WHERE profile_id = ?').run(profileId).changes
    );
  }

  purgeExpiredSecurityAuditEvents(profileId: string, retentionDays: number): number {
    if (retentionDays <= 0) return 0;
    const cutoff = Date.now() - retentionDays * 86_400_000;
    return Number(
      this.db
        .prepare('DELETE FROM security_audit_events WHERE profile_id = ? AND created_at < ?')
        .run(profileId, cutoff).changes
    );
  }

  // --------------------------------------------------------------------------
  // Phase 7 — Voice settings, sessions, transcripts, notes and models
  // --------------------------------------------------------------------------

  getVoiceSettings(profileId: string): VoiceSettings | null {
    const row = this.db
      .prepare('SELECT settings_json FROM voice_settings WHERE profile_id = ?')
      .get(profileId) as { settings_json: string } | undefined;
    if (!row) return null;
    const parsed = safeParseJson<Partial<VoiceSettings> | null>(row.settings_json, null);
    return parsed && typeof parsed === 'object' ? (parsed as VoiceSettings) : null;
  }

  saveVoiceSettings(profileId: string, settings: VoiceSettings): VoiceSettings {
    const updatedAt = Date.now();
    this.db
      .prepare(
        `INSERT INTO voice_settings (profile_id, settings_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(profile_id) DO UPDATE SET settings_json = excluded.settings_json, updated_at = excluded.updated_at`
      )
      .run(profileId, JSON.stringify(settings), updatedAt);
    return settings;
  }

  createVoiceSession(record: VoiceSessionRecord): VoiceSessionRecord {
    this.db
      .prepare(
        `INSERT INTO voice_sessions (id, profile_id, mode, language, state, started_at, ended_at, turn_count, error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.id,
        record.profileId,
        record.mode,
        record.language,
        record.state,
        record.startedAt,
        record.endedAt,
        record.turnCount,
        record.error
      );
    return record;
  }

  updateVoiceSession(
    id: string,
    profileId: string,
    patch: {
      state?: VoiceSessionState;
      endedAt?: number | null;
      turnCount?: number;
      error?: string | null;
    }
  ): void {
    const row = this.db
      .prepare('SELECT * FROM voice_sessions WHERE id = ? AND profile_id = ?')
      .get(id, profileId) as
      | {
          state: VoiceSessionState;
          ended_at: number | null;
          turn_count: number;
          error: string | null;
        }
      | undefined;
    if (!row) return;
    this.db
      .prepare(
        `UPDATE voice_sessions SET state = ?, ended_at = ?, turn_count = ?, error = ?
         WHERE id = ? AND profile_id = ?`
      )
      .run(
        patch.state ?? row.state,
        patch.endedAt === undefined ? row.ended_at : patch.endedAt,
        patch.turnCount ?? row.turn_count,
        patch.error === undefined ? row.error : patch.error,
        id,
        profileId
      );
  }

  listVoiceSessions(profileId: string, limit = 30): VoiceSessionRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM voice_sessions WHERE profile_id = ? ORDER BY started_at DESC LIMIT ?`
      )
      .all(profileId, Math.max(1, Math.min(200, limit))) as Array<{
      id: string;
      profile_id: string;
      mode: VoiceSessionMode;
      language: VoiceSessionRecord['language'];
      state: VoiceSessionState;
      started_at: number;
      ended_at: number | null;
      turn_count: number;
      error: string | null;
    }>;
    return rows.map((r) => ({
      id: r.id,
      profileId: r.profile_id,
      mode: r.mode,
      language: r.language,
      state: r.state,
      startedAt: r.started_at,
      endedAt: r.ended_at,
      turnCount: r.turn_count,
      error: r.error,
    }));
  }

  addVoiceTranscript(turn: VoiceTurnRecord): VoiceTurnRecord {
    this.db
      .prepare(
        `INSERT INTO voice_transcripts
          (id, session_id, profile_id, role, text, language, status, route_kind, route_label, latency_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        turn.id,
        turn.sessionId,
        turn.profileId,
        turn.role,
        turn.text,
        turn.language,
        turn.status,
        turn.routeKind ?? null,
        turn.routeLabel ?? null,
        turn.latencyMs ?? null,
        turn.createdAt
      );
    return turn;
  }

  listVoiceTurns(profileId: string, opts?: { sessionId?: string; limit?: number }): VoiceTurnRecord[] {
    const limit = Math.max(1, Math.min(200, opts?.limit ?? 80));
    const rows = opts?.sessionId
      ? (this.db
          .prepare(
            `SELECT * FROM voice_transcripts WHERE profile_id = ? AND session_id = ? ORDER BY created_at DESC LIMIT ?`
          )
          .all(profileId, opts.sessionId, limit) as unknown as Array<VoiceTranscriptRow>)
      : (this.db
          .prepare(
            `SELECT * FROM voice_transcripts WHERE profile_id = ? ORDER BY created_at DESC LIMIT ?`
          )
          .all(profileId, limit) as unknown as Array<VoiceTranscriptRow>);
    return rows.reverse().map((r) => ({
      id: r.id,
      sessionId: r.session_id,
      profileId: r.profile_id,
      role: r.role as VoiceTurnRecord['role'],
      text: r.text,
      language: r.language as VoiceTurnRecord['language'],
      status: r.status as VoiceTurnRecord['status'],
      routeKind: (r.route_kind ?? undefined) as VoiceTurnRecord['routeKind'],
      routeLabel: r.route_label ?? undefined,
      latencyMs: r.latency_ms ?? undefined,
      createdAt: r.created_at,
    }));
  }

  purgeVoiceHistory(profileId: string, opts?: { before?: number; includeSessions?: boolean }): {
    transcripts: number;
    sessions: number;
  } {
    const before = opts?.before ?? Date.now() + 1;
    const transcripts = Number(
      this.db
        .prepare('DELETE FROM voice_transcripts WHERE profile_id = ? AND created_at < ?')
        .run(profileId, before).changes
    );
    let sessions = 0;
    if (opts?.includeSessions) {
      sessions = Number(
        this.db
          .prepare('DELETE FROM voice_sessions WHERE profile_id = ? AND started_at < ?')
          .run(profileId, before).changes
      );
    }
    return { transcripts, sessions };
  }

  createVoiceNote(record: VoiceNoteRecord, audioFilePath: string | null): VoiceNoteRecord {
    this.db
      .prepare(
        `INSERT INTO voice_notes
          (id, profile_id, title, transcript, language, duration_ms, source_url, audio_file_path, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.id,
        record.profileId,
        record.title,
        record.transcript,
        record.language,
        record.durationMs,
        record.sourceUrl,
        audioFilePath,
        record.createdAt,
        record.updatedAt
      );
    this.replaceVoiceNoteTags(record.id, record.tags);
    return record;
  }

  private replaceVoiceNoteTags(noteId: string, tags: string[]): void {
    this.db.prepare('DELETE FROM voice_note_tags WHERE note_id = ?').run(noteId);
    const insert = this.db.prepare('INSERT OR IGNORE INTO voice_note_tags (note_id, tag) VALUES (?, ?)');
    for (const raw of tags) {
      const tag = raw.trim().toLowerCase();
      if (!tag) continue;
      insert.run(noteId, tag);
    }
  }

  private voiceTagsByNote(noteIds: string[]): Map<string, string[]> {
    const map = new Map<string, string[]>();
    if (noteIds.length === 0) return map;
    const placeholders = noteIds.map(() => '?').join(',');
    const rows = this.db
      .prepare(
        `SELECT note_id, tag FROM voice_note_tags WHERE note_id IN (${placeholders}) ORDER BY tag ASC`
      )
      .all(...noteIds) as Array<{ note_id: string; tag: string }>;
    for (const r of rows) {
      const list = map.get(r.note_id) ?? [];
      list.push(r.tag);
      map.set(r.note_id, list);
    }
    return map;
  }

  private mapVoiceNoteRow(
    row: VoiceNoteRow,
    tags: string[]
  ): VoiceNoteRecord & { audioFilePath?: string | null } {
    return {
      id: row.id,
      profileId: row.profile_id,
      title: row.title,
      transcript: row.transcript,
      language: row.language as VoiceNoteRecord['language'],
      durationMs: row.duration_ms,
      tags,
      audioSaved: Boolean(row.audio_file_path),
      audioAvailable: Boolean(row.audio_file_path && fs.existsSync(row.audio_file_path)),
      sourceUrl: row.source_url,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  listVoiceNotes(
    profileId: string,
    opts?: { query?: string; tag?: string; limit?: number }
  ): VoiceNoteRecord[] {
    const limit = Math.max(1, Math.min(200, opts?.limit ?? 100));
    const clauses = ['n.profile_id = ?'];
    const params: Array<string | number> = [profileId];
    if (opts?.query && opts.query.trim()) {
      const q = `%${opts.query.trim()}%`;
      clauses.push('(n.title LIKE ? OR n.transcript LIKE ?)');
      params.push(q, q);
    }
    if (opts?.tag && opts.tag.trim()) {
      clauses.push(
        'EXISTS (SELECT 1 FROM voice_note_tags t WHERE t.note_id = n.id AND t.tag = ?)'
      );
      params.push(opts.tag.trim().toLowerCase());
    }
    params.push(limit);
    const rows = this.db
      .prepare(
        `SELECT n.* FROM voice_notes n WHERE ${clauses.join(' AND ')} ORDER BY n.updated_at DESC LIMIT ?`
      )
      .all(...params) as unknown as VoiceNoteRow[];
    const tags = this.voiceTagsByNote(rows.map((r) => r.id));
    return rows.map((r) => this.mapVoiceNoteRow(r, tags.get(r.id) ?? []));
  }

  getVoiceNote(profileId: string, noteId: string): VoiceNoteRecord | null {
    const row = this.db
      .prepare('SELECT * FROM voice_notes WHERE id = ? AND profile_id = ?')
      .get(noteId, profileId) as VoiceNoteRow | undefined;
    if (!row) return null;
    return this.mapVoiceNoteRow(row, this.voiceTagsByNote([noteId]).get(noteId) ?? []);
  }

  getVoiceNoteAudioPath(profileId: string, noteId: string): string | null {
    const row = this.db
      .prepare('SELECT audio_file_path FROM voice_notes WHERE id = ? AND profile_id = ?')
      .get(noteId, profileId) as { audio_file_path: string | null } | undefined;
    return row?.audio_file_path ?? null;
  }

  updateVoiceNote(
    profileId: string,
    noteId: string,
    patch: { title?: string; transcript?: string; tags?: string[] }
  ): VoiceNoteRecord | null {
    const existing = this.db
      .prepare('SELECT * FROM voice_notes WHERE id = ? AND profile_id = ?')
      .get(noteId, profileId) as VoiceNoteRow | undefined;
    if (!existing) return null;
    this.db
      .prepare(
        `UPDATE voice_notes SET title = ?, transcript = ?, updated_at = ? WHERE id = ? AND profile_id = ?`
      )
      .run(
        patch.title ?? existing.title,
        patch.transcript ?? existing.transcript,
        Date.now(),
        noteId,
        profileId
      );
    if (patch.tags) this.replaceVoiceNoteTags(noteId, patch.tags);
    return this.getVoiceNote(profileId, noteId);
  }

  setVoiceNoteAudioPath(profileId: string, noteId: string, filePath: string | null): void {
    this.db
      .prepare(
        'UPDATE voice_notes SET audio_file_path = ?, updated_at = ? WHERE id = ? AND profile_id = ?'
      )
      .run(filePath, Date.now(), noteId, profileId);
  }

  deleteVoiceNote(profileId: string, noteId: string): { deleted: boolean; audioFilePath: string | null } {
    const row = this.db
      .prepare('SELECT audio_file_path FROM voice_notes WHERE id = ? AND profile_id = ?')
      .get(noteId, profileId) as { audio_file_path: string | null } | undefined;
    if (!row) return { deleted: false, audioFilePath: null };
    this.db.prepare('DELETE FROM voice_notes WHERE id = ? AND profile_id = ?').run(noteId, profileId);
    return { deleted: true, audioFilePath: row.audio_file_path };
  }

  deleteAllVoiceNotes(profileId: string): string[] {
    const rows = this.db
      .prepare('SELECT audio_file_path FROM voice_notes WHERE profile_id = ? AND audio_file_path IS NOT NULL')
      .all(profileId) as Array<{ audio_file_path: string }>;
    this.db.prepare('DELETE FROM voice_notes WHERE profile_id = ?').run(profileId);
    return rows.map((r) => r.audio_file_path);
  }

  upsertInstalledVoiceModel(record: InstalledVoiceModelRecord): InstalledVoiceModelRecord {
    this.db
      .prepare(
        `INSERT INTO installed_voice_models
          (profile_id, model_id, file_path, size_bytes, sha256, installed_at, verified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(profile_id, model_id) DO UPDATE SET
           file_path = excluded.file_path,
           size_bytes = excluded.size_bytes,
           sha256 = excluded.sha256,
           verified_at = excluded.verified_at`
      )
      .run(
        record.profileId,
        record.modelId,
        record.filePath,
        record.sizeBytes,
        record.sha256,
        record.installedAt,
        record.verifiedAt
      );
    return record;
  }

  listInstalledVoiceModels(profileId: string): InstalledVoiceModelRecord[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM installed_voice_models WHERE profile_id = ? ORDER BY installed_at DESC'
      )
      .all(profileId) as Array<{
      profile_id: string;
      model_id: string;
      file_path: string;
      size_bytes: number;
      sha256: string;
      installed_at: number;
      verified_at: number;
    }>;
    return rows.map((r) => ({
      id: `${r.profile_id}:${r.model_id}`,
      profileId: r.profile_id,
      modelId: r.model_id,
      filePath: r.file_path,
      sizeBytes: r.size_bytes,
      sha256: r.sha256,
      installedAt: r.installed_at,
      verifiedAt: r.verified_at,
    }));
  }

  deleteInstalledVoiceModel(profileId: string, modelId: string): boolean {
    const res = this.db
      .prepare('DELETE FROM installed_voice_models WHERE profile_id = ? AND model_id = ?')
      .run(profileId, modelId);
    return Number(res.changes) > 0;
  }
}

interface VoiceTranscriptRow {
  id: string;
  session_id: string;
  profile_id: string;
  role: string;
  text: string;
  language: string;
  status: string;
  route_kind: string | null;
  route_label: string | null;
  latency_ms: number | null;
  created_at: number;
}

interface VoiceNoteRow {
  id: string;
  profile_id: string;
  title: string;
  transcript: string;
  language: string;
  duration_ms: number;
  source_url: string | null;
  audio_file_path: string | null;
  created_at: number;
  updated_at: number;
}

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
