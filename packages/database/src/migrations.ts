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
  {
    version: 2,
    name: '002_local_ai_pulse',
    upSql: `
      CREATE TABLE IF NOT EXISTS model_registry (
        id TEXT PRIMARY KEY,
        manifest_json TEXT NOT NULL,
        verified_date TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS installed_models (
        id TEXT PRIMARY KEY,
        registry_id TEXT,
        provider TEXT NOT NULL,
        display_name TEXT NOT NULL,
        family TEXT NOT NULL,
        parameter_count TEXT NOT NULL,
        quantization TEXT NOT NULL,
        format TEXT NOT NULL,
        file_path TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        license TEXT NOT NULL,
        context_length INTEGER NOT NULL,
        capabilities_json TEXT NOT NULL,
        installed_at INTEGER NOT NULL,
        last_used_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS model_downloads (
        id TEXT PRIMARY KEY,
        model_id TEXT NOT NULL,
        display_name TEXT NOT NULL,
        source_url TEXT NOT NULL,
        dest_path TEXT NOT NULL,
        total_bytes INTEGER NOT NULL DEFAULT 0,
        received_bytes INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        error TEXT,
        started_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ai_performance_profiles (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        description TEXT NOT NULL,
        config_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ai_runtime_settings (
        profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
        ai_enabled INTEGER NOT NULL DEFAULT 0,
        setup_completed INTEGER NOT NULL DEFAULT 0,
        setup_skipped INTEGER NOT NULL DEFAULT 0,
        selected_provider TEXT NOT NULL DEFAULT 'embedded',
        selected_model_id TEXT,
        operating_mode TEXT NOT NULL DEFAULT 'balanced',
        custom_context_length INTEGER,
        custom_max_output_tokens INTEGER,
        custom_cpu_threads INTEGER,
        enable_thinking INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_installed_models_provider ON installed_models(provider);
      CREATE INDEX IF NOT EXISTS idx_model_downloads_status ON model_downloads(status, updated_at DESC);
    `,
    downSql: `
      DROP TABLE IF EXISTS ai_runtime_settings;
      DROP TABLE IF EXISTS ai_performance_profiles;
      DROP TABLE IF EXISTS model_downloads;
      DROP TABLE IF EXISTS installed_models;
      DROP TABLE IF EXISTS model_registry;
    `,
  },
  {
    version: 3,
    name: '003_verb_intelligence',
    upSql: `
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        is_ephemeral INTEGER NOT NULL DEFAULT 0,
        task_mode TEXT NOT NULL DEFAULT 'chat',
        language_pref TEXT NOT NULL DEFAULT 'en',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS conversation_messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        status TEXT NOT NULL,
        task_mode TEXT NOT NULL DEFAULT 'chat',
        citations_json TEXT NOT NULL DEFAULT '[]',
        grounding_note TEXT,
        model_id TEXT,
        provider TEXT,
        stats_json TEXT,
        error TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS conversation_sources (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        source_label TEXT NOT NULL,
        source_type TEXT NOT NULL,
        tab_id TEXT,
        navigation_epoch INTEGER,
        url TEXT,
        title TEXT NOT NULL,
        excerpt TEXT NOT NULL,
        char_count INTEGER NOT NULL,
        original_char_count INTEGER NOT NULL,
        truncated INTEGER NOT NULL DEFAULT 0,
        coverage_pct INTEGER NOT NULL DEFAULT 100,
        redacted_count INTEGER NOT NULL DEFAULT 0,
        trust_level TEXT NOT NULL DEFAULT 'untrusted_web',
        stale INTEGER NOT NULL DEFAULT 0,
        stale_reason TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        extracted_at INTEGER NOT NULL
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

      CREATE TABLE IF NOT EXISTS assistant_settings (
        profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
        sidebar_open INTEGER NOT NULL DEFAULT 0,
        sidebar_width INTEGER NOT NULL DEFAULT 380,
        locked_model_id TEXT,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_conversations_profile_updated ON conversations(profile_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_conv_messages_conv_created ON conversation_messages(conversation_id, created_at ASC);
      CREATE INDEX IF NOT EXISTS idx_conv_sources_conv ON conversation_sources(conversation_id, extracted_at ASC);
    `,
    downSql: `
      DROP TABLE IF EXISTS assistant_settings;
      DROP TABLE IF EXISTS conversation_preferences;
      DROP TABLE IF EXISTS conversation_sources;
      DROP TABLE IF EXISTS conversation_messages;
      DROP TABLE IF EXISTS conversations;
    `,
  },
  {
    version: 4,
    name: '004_verb_autopilot',
    upSql: `
      CREATE TABLE IF NOT EXISTS agent_tasks (
        task_id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        workspace_id TEXT NOT NULL,
        workflow_kind TEXT NOT NULL DEFAULT 'general_task',
        objective TEXT NOT NULL,
        state TEXT NOT NULL,
        step_count INTEGER NOT NULL DEFAULT 0,
        max_steps INTEGER NOT NULL DEFAULT 12,
        retry_count INTEGER NOT NULL DEFAULT 0,
        current_tab_id TEXT,
        current_url TEXT,
        current_action_label TEXT,
        status_message TEXT NOT NULL DEFAULT '',
        result_summary TEXT,
        extracted_items_json TEXT NOT NULL DEFAULT '[]',
        error TEXT,
        created_at INTEGER NOT NULL,
        started_at INTEGER,
        ended_at INTEGER,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS agent_task_scopes (
        task_id TEXT PRIMARY KEY REFERENCES agent_tasks(task_id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        envelope_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS agent_plans (
        plan_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES agent_tasks(task_id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        revision INTEGER NOT NULL DEFAULT 1,
        plan_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS agent_actions (
        action_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES agent_tasks(task_id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        step_number INTEGER NOT NULL,
        tool_name TEXT NOT NULL,
        args_redacted_json TEXT NOT NULL,
        capability_id TEXT NOT NULL,
        risk_class TEXT NOT NULL,
        policy_decision TEXT NOT NULL,
        policy_reason TEXT NOT NULL,
        status TEXT NOT NULL,
        tab_id TEXT,
        origin TEXT,
        navigation_epoch INTEGER,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        evidence_summary TEXT NOT NULL DEFAULT '',
        executed_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS agent_observations (
        observation_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES agent_tasks(task_id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        tab_id TEXT NOT NULL,
        origin TEXT NOT NULL,
        url TEXT NOT NULL,
        title TEXT NOT NULL,
        navigation_epoch INTEGER NOT NULL,
        observation_gen INTEGER NOT NULL,
        element_count INTEGER NOT NULL DEFAULT 0,
        observed_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS agent_approvals (
        approval_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES agent_tasks(task_id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        action_type TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        destination_origin TEXT NOT NULL,
        target_identity TEXT NOT NULL,
        payload_preview TEXT NOT NULL,
        payload_sha256 TEXT NOT NULL,
        navigation_epoch INTEGER NOT NULL,
        reason TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        resolved_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS agent_evidence (
        receipt_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES agent_tasks(task_id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        final_status TEXT NOT NULL,
        receipt_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS agent_checkpoints (
        checkpoint_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES agent_tasks(task_id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        state TEXT NOT NULL,
        step_count INTEGER NOT NULL,
        note TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS agent_task_events (
        event_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES agent_tasks(task_id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        state TEXT NOT NULL,
        message TEXT NOT NULL,
        timestamp INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS agent_settings (
        profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
        autopilot_enabled INTEGER NOT NULL DEFAULT 1,
        default_max_steps INTEGER NOT NULL DEFAULT 12,
        default_max_duration_ms INTEGER NOT NULL DEFAULT 120000,
        default_max_retries INTEGER NOT NULL DEFAULT 2,
        require_plan_review_complex INTEGER NOT NULL DEFAULT 1,
        retention_days INTEGER NOT NULL DEFAULT 30,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_agent_tasks_profile_updated ON agent_tasks(profile_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_actions_task_step ON agent_actions(task_id, step_number ASC);
      CREATE INDEX IF NOT EXISTS idx_agent_events_task_ts ON agent_task_events(task_id, timestamp ASC);
    `,
    downSql: `
      DROP TABLE IF EXISTS agent_settings;
      DROP TABLE IF EXISTS agent_task_events;
      DROP TABLE IF EXISTS agent_checkpoints;
      DROP TABLE IF EXISTS agent_evidence;
      DROP TABLE IF EXISTS agent_approvals;
      DROP TABLE IF EXISTS agent_observations;
      DROP TABLE IF EXISTS agent_actions;
      DROP TABLE IF EXISTS agent_plans;
      DROP TABLE IF EXISTS agent_task_scopes;
      DROP TABLE IF EXISTS agent_tasks;
    `,
  },
  {
    version: 5,
    name: '005_verb_guard_audit',
    upSql: `
      CREATE TABLE IF NOT EXISTS site_ai_policies (
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        origin TEXT NOT NULL,
        access_level TEXT NOT NULL DEFAULT 'scoped_agent',
        grant_account_access INTEGER NOT NULL DEFAULT 0,
        allow_form_prep INTEGER NOT NULL DEFAULT 1,
        note TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (profile_id, origin)
      );

      CREATE TABLE IF NOT EXISTS security_audit_events (
        event_id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        task_id TEXT,
        category TEXT NOT NULL,
        severity TEXT NOT NULL,
        origin TEXT,
        action_category TEXT NOT NULL,
        policy_decision TEXT NOT NULL,
        reason TEXT NOT NULL,
        verification_result TEXT,
        approval_status TEXT,
        automated_response TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_site_ai_policies_profile ON site_ai_policies(profile_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_security_audit_profile_time ON security_audit_events(profile_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_security_audit_task ON security_audit_events(profile_id, task_id);
    `,
    downSql: `
      DROP INDEX IF EXISTS idx_security_audit_task;
      DROP INDEX IF EXISTS idx_security_audit_profile_time;
      DROP INDEX IF EXISTS idx_site_ai_policies_profile;
      DROP TABLE IF EXISTS security_audit_events;
      DROP TABLE IF EXISTS site_ai_policies;
    `,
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
        transcript TEXT NOT NULL,
        language TEXT NOT NULL,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        source_url TEXT,
        audio_file_path TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS voice_note_tags (
        note_id TEXT NOT NULL REFERENCES voice_notes(id) ON DELETE CASCADE,
        tag TEXT NOT NULL,
        PRIMARY KEY (note_id, tag)
      );

      CREATE TABLE IF NOT EXISTS installed_voice_models (
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        model_id TEXT NOT NULL,
        file_path TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        installed_at INTEGER NOT NULL,
        verified_at INTEGER NOT NULL,
        PRIMARY KEY (profile_id, model_id)
      );

      CREATE INDEX IF NOT EXISTS idx_voice_sessions_profile_time ON voice_sessions(profile_id, started_at DESC);
      CREATE INDEX IF NOT EXISTS idx_voice_transcripts_session ON voice_transcripts(session_id, created_at ASC);
      CREATE INDEX IF NOT EXISTS idx_voice_transcripts_profile_time ON voice_transcripts(profile_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_voice_notes_profile_time ON voice_notes(profile_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_voice_note_tags_tag ON voice_note_tags(tag, note_id);
    `,
    downSql: `
      DROP INDEX IF EXISTS idx_voice_note_tags_tag;
      DROP INDEX IF EXISTS idx_voice_notes_profile_time;
      DROP INDEX IF EXISTS idx_voice_transcripts_profile_time;
      DROP INDEX IF EXISTS idx_voice_transcripts_session;
      DROP INDEX IF EXISTS idx_voice_sessions_profile_time;
      DROP TABLE IF EXISTS installed_voice_models;
      DROP TABLE IF EXISTS voice_note_tags;
      DROP TABLE IF EXISTS voice_notes;
      DROP TABLE IF EXISTS voice_transcripts;
      DROP TABLE IF EXISTS voice_sessions;
      DROP TABLE IF EXISTS voice_settings;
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
