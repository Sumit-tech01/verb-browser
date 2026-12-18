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
        title TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS bookmark_items (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        folder_id TEXT REFERENCES bookmark_folders(id) ON DELETE SET NULL,
        url TEXT NOT NULL,
        title TEXT NOT NULL,
        tags TEXT NOT NULL DEFAULT '[]',
        favorite INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS history_entries (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        title TEXT NOT NULL,
        visit_count INTEGER NOT NULL DEFAULT 0,
        last_visited_at INTEGER NOT NULL,
        title_hash TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS download_records (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        suggested_filename TEXT,
        mime_type TEXT,
        content_length INTEGER,
        status TEXT NOT NULL DEFAULT 'pending',
        danger_level INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        completed_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at INTEGER NOT NULL
      );
    `,
    downSql: `
      DROP TABLE IF EXISTS download_records;
      DROP TABLE IF EXISTS history_entries;
      DROP TABLE IF EXISTS bookmark_items;
      DROP TABLE IF EXISTS bookmark_folders;
      DROP TABLE IF EXISTS schema_migrations;
    `
  },
  {
    version: 2,
    name: '002_add_settings',
    upSql: `
      CREATE TABLE IF NOT EXISTS assistant_settings (
        profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
        sidebar_open INTEGER NOT NULL DEFAULT 0,
        sidebar_width INTEGER NOT NULL DEFAULT 380,
        locked_model_id TEXT,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS conversation_preferences (
        profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
        default_language TEXT NOT NULL DEFAULT 'en',
        explain_depth TEXT NOT NULL DEFAULT 'detailed',
        summary_length TEXT NOT NULL DEFAULT 'bullets',
        write_tone TEXT NOT NULL DEFAULT 'professional',
        retention_days INTEGER NOT NULL DEFAULT 90,
        ephemeral_by_default INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );
    `,
    downSql: `
      DROP TABLE IF EXISTS conversation_preferences;
      DROP TABLE IF EXISTS assistant_settings;
    `
  },
  {
    version: 3,
    name: '003_add_intelligence',
    upSql: `
      CREATE TABLE IF NOT EXISTS intelligence_context (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        context_type TEXT NOT NULL,
        context_key TEXT NOT NULL,
        context_value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `,
    downSql: `
      DROP TABLE IF EXISTS intelligence_context;
    `
  },
  {
    version: 4,
    name: '004_add_reader',
    upSql: `
      CREATE TABLE IF NOT EXISTS reader_articles (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        title TEXT NOT NULL,
        article_text TEXT,
        summary_text TEXT,
        read_progress INTEGER NOT NULL DEFAULT 0,
        total_length INTEGER NOT NULL DEFAULT 0,
        read_at INTEGER,
        created_at INTEGER NOT NULL
      );
    `,
    downSql: `
      DROP TABLE IF EXISTS reader_articles;
    `
  },
  {
    version: 5,
    name: '005_add_autopilot',
    upSql: `
      CREATE TABLE IF NOT EXISTS agent_tasks (
        task_id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        workspace_id TEXT,
        workflow_kind TEXT,
        objective TEXT,
        state TEXT,
        step_count INTEGER,
        max_steps INTEGER,
        retry_count INTEGER,
        current_tab_id TEXT,
        current_url TEXT,
        current_action_label TEXT,
        status_message TEXT,
        result_summary TEXT,
        extracted_items_json TEXT,
        error TEXT,
        created_at INTEGER,
        started_at INTEGER,
        ended_at INTEGER,
        updated_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS agent_approvals (
        approval_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES agent_tasks(task_id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        action_type TEXT NOT NULL,
        tool_name TEXT,
        destination_origin TEXT,
        target_identity TEXT,
        payload_preview TEXT,
        payload_sha256 TEXT,
        navigation_epoch INTEGER,
        reason TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER,
        expires_at INTEGER,
        resolved_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS agent_plans (
        plan_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES agent_tasks(task_id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        revision INTEGER NOT NULL DEFAULT 0,
        plan_json TEXT NOT NULL,
        created_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS agent_actions (
        action_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES agent_tasks(task_id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        step_number INTEGER,
        tool_name TEXT,
        args_redacted_json TEXT,
        capability_id TEXT,
        risk_class TEXT,
        policy_decision TEXT,
        policy_reason TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        tab_id TEXT,
        origin TEXT,
        navigation_epoch INTEGER,
        duration_ms INTEGER,
        error TEXT,
        evidence_summary TEXT,
        executed_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS agent_evidence (
        receipt_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES agent_tasks(task_id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        final_status TEXT NOT NULL,
        receipt_json TEXT NOT NULL,
        created_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS agent_checkpoints (
        checkpoint_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES agent_tasks(task_id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        state TEXT,
        step_count INTEGER,
        note TEXT,
        created_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS agent_task_events (
        event_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES agent_tasks(task_id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        state TEXT,
        message TEXT,
        timestamp INTEGER
      );
    `,
    downSql: `
      DROP TABLE IF EXISTS agent_task_events;
      DROP TABLE IF EXISTS agent_checkpoints;
      DROP TABLE IF EXISTS agent_evidence;
      DROP TABLE IF EXISTS agent_actions;
      DROP TABLE IF EXISTS agent_plans;
      DROP TABLE IF EXISTS agent_approvals;
      DROP TABLE IF EXISTS agent_tasks;
    `
  },
  {
    version: 6,
    name: '006_local_voice',
    upSql: `
      CREATE TABLE IF NOT EXISTS voice_settings (
        profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
        settings_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS voice_sessions (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        mode TEXT NOT NULL,
        language TEXT NOT NULL,
        state TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        ended_at INTEGER,
        turn_count INTEGER NOT NULL DEFAULT 0,
        error TEXT
      );

      CREATE TABLE IF NOT EXISTS voice_transcripts (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES voice_sessions(id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        text TEXT NOT NULL,
        language TEXT NOT NULL,
        status TEXT NOT NULL,
        route_kind TEXT,
        route_label TEXT,
        latency_ms INTEGER,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS voice_notes (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        transcript TEXT,
        language TEXT NOT NULL,
        duration_ms INTEGER,
        source_url TEXT,
        audio_file_path TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS voice_note_tags (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        note_id TEXT NOT NULL REFERENCES voice_notes(id) ON DELETE CASCADE,
        tag TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS installed_voice_models (
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        model_id TEXT NOT NULL,
        file_path TEXT,
        size_bytes INTEGER,
        sha256 TEXT,
        installed_at INTEGER NOT NULL,
        verified_at INTEGER,
        PRIMARY KEY (profile_id, model_id)
      );
    `,
    downSql: `
      DROP TABLE IF EXISTS installed_voice_models;
      DROP TABLE IF EXISTS voice_note_tags;
      DROP TABLE IF EXISTS voice_notes;
      DROP TABLE IF EXISTS voice_transcripts;
      DROP TABLE IF EXISTS voice_sessions;
      DROP TABLE IF EXISTS voice_settings;
    `
  },
  {
    version: 7,
    name: '007_knowledge_engine',
    upSql: `
      CREATE TABLE IF NOT EXISTS knowledge_items (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        item_type TEXT NOT NULL,
        title TEXT NOT NULL,
        transcript TEXT,
        source_url TEXT,
        source_title TEXT,
        collection_ids TEXT NOT NULL DEFAULT '[]',
        tags TEXT NOT NULL DEFAULT '[]',
        favorite INTEGER NOT NULL DEFAULT 0,
        archived INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}'
      );

      CREATE TABLE IF NOT EXISTS knowledge_documents (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        item_id TEXT NOT NULL REFERENCES knowledge_items(id) ON DELETE CASCADE,
        source_url TEXT NOT NULL,
        title TEXT NOT NULL,
        page_count INTEGER,
        extraction_status TEXT NOT NULL DEFAULT 'pending',
        text_content TEXT,
        extracted_at INTEGER,
        content_hash TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}'
      );

      CREATE TABLE IF NOT EXISTS knowledge_chunks (
        id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
        chunk_index INTEGER NOT NULL,
        text TEXT NOT NULL,
        page_number INTEGER,
        char_offset INTEGER NOT NULL,
        char_length INTEGER NOT NULL,
        hash TEXT NOT NULL,
        embedding_id TEXT REFERENCES knowledge_embeddings(id) ON DELETE SET NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}'
      );

      CREATE TABLE IF NOT EXISTS knowledge_embeddings (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        chunk_id TEXT NOT NULL REFERENCES knowledge_chunks(id) ON DELETE CASCADE,
        model_id TEXT NOT NULL,
        dimensions INTEGER NOT NULL,
        vector_blob TEXT NOT NULL,
        model_version TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS knowledge_collections (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT,
        item_ids TEXT NOT NULL DEFAULT '[]',
        tag_ids TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS knowledge_collection_items (
        id TEXT PRIMARY KEY,
        collection_id TEXT NOT NULL REFERENCES knowledge_collections(id) ON DELETE CASCADE,
        item_id TEXT NOT NULL REFERENCES knowledge_items(id) ON DELETE CASCADE,
        added_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS knowledge_tags (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        name TEXT NOT NULL UNIQUE,
        color TEXT NOT NULL DEFAULT '#A3E635',
        item_count INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS ingestion_jobs (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        source_url TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        item_count INTEGER NOT NULL DEFAULT 0,
        started_at INTEGER,
        completed_at INTEGER,
        error_message TEXT
      );

      CREATE TABLE IF NOT EXISTS indexing_jobs (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        job_type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        progress INTEGER NOT NULL DEFAULT 0,
        total_items INTEGER NOT NULL DEFAULT 0,
        started_at INTEGER,
        completed_at INTEGER,
        error_message TEXT
      );

      CREATE TABLE IF NOT EXISTS knowledge_settings (
        profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
        auto_extract INTEGER NOT NULL DEFAULT 0,
        auto_chunk INTEGER NOT NULL DEFAULT 1,
        chunk_size INTEGER NOT NULL DEFAULT 512,
        chunk_overlap INTEGER NOT NULL DEFAULT 64,
        embedding_model_id TEXT REFERENCES installed_voice_models(model_id),
        embedding_dimensions INTEGER NOT NULL DEFAULT 768,
        fts5_enabled INTEGER NOT NULL DEFAULT 1,
        semantic_search_enabled INTEGER NOT NULL DEFAULT 1,
        retention_days INTEGER NOT NULL DEFAULT 365
      );
    `,
    downSql: `
      DROP TABLE IF EXISTS knowledge_settings;
      DROP TABLE IF EXISTS indexing_jobs;
      DROP TABLE IF EXISTS ingestion_jobs;
      DROP TABLE IF EXISTS knowledge_tags;
      DROP TABLE IF EXISTS knowledge_collection_items;
      DROP TABLE IF EXISTS knowledge_collections;
      DROP TABLE IF EXISTS knowledge_embeddings;
      DROP TABLE IF EXISTS knowledge_chunks;
      DROP TABLE IF EXISTS knowledge_documents;
      DROP TABLE IF EXISTS knowledge_items;
    `
  }
];

export function runMigrations(db: DatabaseSync, fromVersion = 0): number[] {
  const tableCheck = db.prepare('SELECT name FROM sqlite_master WHERE type=\'table\' AND name=\'schema_migrations\'');
  const exists = tableCheck.get() !== undefined;
  
  let appliedRows: Array<{ version: number }> = exists ? db.prepare('SELECT version FROM schema_migrations').all() : [];
  const appliedSet = new Set(appliedRows.map((r) => r.version));
  const migrationsToRun = [...MIGRATIONS].sort((a, b) => a.version - b.version).filter(mig => !appliedSet.has(mig.version) && mig.version > fromVersion);

  const newlyApplied: number[] = [];

  for (const mig of migrationsToRun) {
    try {
      db.prepare('BEGIN TRANSACTION').run();
      db.prepare(mig.upSql).run();
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        mig.version,
        mig.name,
        Date.now()
      );
      db.prepare('COMMIT').run();
      newlyApplied.push(mig.version);
    } catch (e) {
      db.prepare('ROLLBACK').run();
      console.error(`Migration v${mig.version} (${mig.name}) failed and was rolled back:`, e);
    }
  }
  return newlyApplied;
}

export function rollbackLastMigration(db: DatabaseSync): void {
  const appliedRows = db.prepare('SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1').get() as { version: number } | undefined;
  if (!appliedRows) return;

  const mig = MIGRATIONS.find(m => m.version === appliedRows.version);
  if (!mig) return;

  try {
    db.prepare('BEGIN TRANSACTION').run();
    db.prepare(mig.downSql).run();
    db.prepare('DELETE FROM schema_migrations WHERE version = ?').run(appliedRows.version);
    db.prepare('COMMIT').run();
  } catch (e) {
    db.prepare('ROLLBACK').run();
    console.error(`Rollback of migration v${mig.version} failed:`, e);
  }
}
