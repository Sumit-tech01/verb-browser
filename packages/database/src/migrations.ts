import type { DatabaseSync } from 'node:sqlite';
import { KNOWLEDGE_MIGRATIONS } from './migrations_knowledge';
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

      CREATE TABLE IF NOT EXISTS ai_performance_profiles (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        description TEXT NOT NULL,
        config_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS bookmark_folders (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        parent_id TEXT REFERENCES bookmark_folders(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        color TEXT,
        collapsed INTEGER NOT NULL DEFAULT 0,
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

      CREATE TABLE IF NOT EXISTS installed_models (
        id TEXT PRIMARY KEY,
        registry_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        display_name TEXT NOT NULL,
        family TEXT,
        parameter_count TEXT,
        quantization TEXT,
        format TEXT,
        size_bytes INTEGER NOT NULL,
        sha256 TEXT,
        source_url TEXT,
        file_path TEXT NOT NULL,
        installed_at INTEGER NOT NULL,
        last_used_at INTEGER,
        verified INTEGER NOT NULL DEFAULT 0,
        license TEXT,
        context_length INTEGER,
        capabilities_json TEXT
      );

      CREATE TABLE IF NOT EXISTS voice_settings (
        profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
        settings_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `,
    downSql: `
      DROP TABLE IF EXISTS workspaces;
      DROP TABLE IF EXISTS profiles;
      DROP TABLE IF EXISTS schema_migrations;
    `,
  },
  // Placeholder for other migrations if they exist in the original file
];

/**
 * Runs all pending migrations.
 * @param db The SQLite database connection.
 * @returns True if new migrations were applied, false otherwise.
 */
export async function runMigrations(db: DatabaseSync): Promise<boolean> {
  const existingVersions = new Set<number>();
  try {
    const rows = await db.prepare('SELECT version FROM schema_migrations').all();
    rows.forEach(row => { if (row && typeof row.version === 'number') existingVersions.add(row.version); });
  } catch (e) {
    // Table doesn't exist yet - no migrations have been applied
  }

  const migrationsToRun = MIGRATIONS.filter(mig => !existingVersions.has(mig.version));

  if (migrationsToRun.length === 0) {
    return false;
  }

  let newlyApplied = false;

  for (const mig of migrationsToRun) {
    try {
      // Split SQL by semicolon and execute each statement separately
      // node:sqlite's exec() may not support multiple statements
      const statements = mig.upSql
        .split(';')
        .map(s => s.trim())
        .filter(s => s.length > 0);
      for (const stmt of statements) {
        await db.exec(stmt);
      }
      // Record migration in schema_migrations table
      await db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        mig.version, mig.name, Date.now()
      );
      newlyApplied = true;
    } catch (e) {
      throw new Error(`Migration v${mig.version} (${mig.name}) failed: ${e}`);
    }
  }
  return newlyApplied;
}

/**
 * Rolls back the last applied migration.
 * @param db The SQLite database connection.
 */
export async function rollbackLastMigration(db: DatabaseSync): Promise<void> {
  const lastMigrationRecord = (await db.prepare('SELECT * FROM schema_migrations ORDER BY version DESC LIMIT 1').get()) as { version: number; name: string; applied_at: number } | undefined;

  if (!lastMigrationRecord) {
    console.warn('No migrations found to roll back.');
    return;
  }

  // Look up the full migration definition including downSql
  const lastMigration = MIGRATIONS.find(m => m.version === lastMigrationRecord.version);
  if (!lastMigration) {
    throw new Error(`Migration definition not found for version ${lastMigrationRecord.version}`);
  }

  try {
    // Delete migration record BEFORE executing downSql (which drops schema_migrations)
    await db.prepare('DELETE FROM schema_migrations WHERE version = ?').run(lastMigrationRecord.version);
    await db.exec(lastMigration.downSql);
  } catch (e) {
    throw new Error(`Rollback of migration v${lastMigrationRecord.version} (${lastMigrationRecord.name}) failed: ${e}`);
  }
}

/**
 * Seeds default profiles if the database is empty.
 * @param db The SQLite database connection.
 */
export async function seedDefaultsIfEmpty(db: DatabaseSync): Promise<void> {
  const rows = await db.prepare('SELECT COUNT(*) AS count FROM profiles').all();
  const count = rows.length > 0 ? (rows[0] as any).count : 0;

  if (count === 0) {
    // Insert default profiles if none exist
    const defaultProfiles = [
      { id: 'default-light', name: 'Default Light', color: '#F5F5F5', icon: '💡', partition: 'general', is_default: 1, created_at: Date.now() },
      { id: 'default-dark', name: 'Default Dark', color: '#121212', icon: '🌑', partition: 'general', is_default: 0, created_at: Date.now() },
    ];

    for (const profile of defaultProfiles) {
      await db.prepare(
        `INSERT INTO profiles (id, name, color, icon, partition, is_default, created_at) 
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        profile.id, profile.name, profile.color, profile.icon, profile.partition, profile.is_default, profile.created_at
      );
    }
  }
}