import type { DatabaseSync } from 'node:sqlite';

export interface Migration {
  version: number;
  name: string;
  upSql: string;
  downSql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: '001_initial_schema',
    upSql: `
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        color TEXT NOT NULL,
        icon TEXT NOT NULL,
        partition TEXT NOT NULL UNIQUE,
        is_default INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS workspaces (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        color TEXT NOT NULL,
        icon TEXT NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        shortcuts_json TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS saved_tab_groups (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        color TEXT NOT NULL,
        collapsed INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS workspace_tabs (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        title TEXT NOT NULL,
        favicon_url TEXT,
        pinned INTEGER NOT NULL DEFAULT 0,
        group_id TEXT,
        position INTEGER NOT NULL DEFAULT 0,
        zoom_factor REAL NOT NULL DEFAULT 1.0,
        is_active INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS closed_tabs (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        workspace_id TEXT,
        url TEXT NOT NULL,
        title TEXT NOT NULL,
        pinned INTEGER NOT NULL DEFAULT 0,
        group_id TEXT,
        closed_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS bookmark_folders (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        parent_id TEXT REFERENCES bookmark_folders(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS bookmarks (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        folder_id TEXT REFERENCES bookmark_folders(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        favicon_url TEXT,
        position INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS history_entries (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        title TEXT NOT NULL,
        domain TEXT NOT NULL,
        visit_count INTEGER NOT NULL DEFAULT 1,
        visited_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS download_records (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        filename TEXT NOT NULL,
        url TEXT NOT NULL,
        save_path TEXT NOT NULL,
        total_bytes INTEGER NOT NULL DEFAULT 0,
        received_bytes INTEGER NOT NULL DEFAULT 0,
        state TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS browser_sessions (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        window_bounds_json TEXT NOT NULL,
        active_workspace_id TEXT,
        split_state_json TEXT NOT NULL,
        shutdown_clean INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS site_preferences (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        origin TEXT NOT NULL,
        zoom_factor REAL NOT NULL DEFAULT 1.0,
        reader_scroll_json TEXT NOT NULL DEFAULT '{}',
        updated_at INTEGER NOT NULL,
        UNIQUE(profile_id, origin)
      );

      CREATE TABLE IF NOT EXISTS site_permissions (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        origin TEXT NOT NULL,
        permission TEXT NOT NULL,
        decision TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE(profile_id, origin, permission)
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (key, profile_id)
      );

      CREATE INDEX IF NOT EXISTS idx_workspaces_profile_pos ON workspaces(profile_id, position);
      CREATE INDEX IF NOT EXISTS idx_workspace_tabs_ws_pos ON workspace_tabs(workspace_id, position);
      CREATE INDEX IF NOT EXISTS idx_bookmarks_profile_folder ON bookmarks(profile_id, folder_id, position);
      CREATE INDEX IF NOT EXISTS idx_bookmarks_profile_url ON bookmarks(profile_id, url);
      CREATE INDEX IF NOT EXISTS idx_history_profile_visited ON history_entries(profile_id, visited_at DESC);
      CREATE INDEX IF NOT EXISTS idx_history_profile_domain ON history_entries(profile_id, domain);
      CREATE INDEX IF NOT EXISTS idx_downloads_profile_updated ON download_records(profile_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_permissions_profile_origin ON site_permissions(profile_id, origin, permission);
    `,
    downSql: `
      DROP TABLE IF EXISTS settings;
      DROP TABLE IF EXISTS site_permissions;
      DROP TABLE IF EXISTS site_preferences;
      DROP TABLE IF EXISTS browser_sessions;
      DROP TABLE IF EXISTS download_records;
      DROP TABLE IF EXISTS history_entries;
      DROP TABLE IF EXISTS bookmarks;
      DROP TABLE IF EXISTS bookmark_folders;
      DROP TABLE IF EXISTS closed_tabs;
      DROP TABLE IF EXISTS workspace_tabs;
      DROP TABLE IF EXISTS saved_tab_groups;
      DROP TABLE IF EXISTS workspaces;
      DROP TABLE IF EXISTS profiles;
    `,
  },
];

export function runMigrations(db: DatabaseSync, migrations: Migration[] = MIGRATIONS): number[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all() as Array<{
    version: number;
  }>;
  const appliedSet = new Set(appliedRows.map((r) => r.version));
  const newlyApplied: number[] = [];

  const sorted = [...migrations].sort((a, b) => a.version - b.version);
  for (const mig of sorted) {
    if (appliedSet.has(mig.version)) continue;

    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(mig.upSql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        mig.version,
        mig.name,
        Date.now()
      );
      db.exec('COMMIT');
      newlyApplied.push(mig.version);
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure if already rolled back.
      }
      throw new Error(
        `Migration v${mig.version} (${mig.name}) failed and was rolled back: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  }

  return newlyApplied;
}

export function rollbackLastMigration(db: DatabaseSync, migrations: Migration[] = MIGRATIONS): number | null {
  const row = db
    .prepare('SELECT version, name FROM schema_migrations ORDER BY version DESC LIMIT 1')
    .get() as { version: number; name: string } | undefined;
  if (!row) return null;

  const mig = migrations.find((m) => m.version === row.version);
  if (!mig) {
    throw new Error(`No rollback definition found for migration v${row.version}.`);
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(mig.downSql);
    db.prepare('DELETE FROM schema_migrations WHERE version = ?').run(row.version);
    db.exec('COMMIT');
    return row.version;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback failure.
    }
    throw err;
  }
}
