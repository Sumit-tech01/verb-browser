# Verb Database Schema (`@verb/database`)

**Engine Decision:** [ADR-006](../decisions/ADR-006-sqlite-engine.md) (`node:sqlite` `DatabaseSync` built into Electron 45 / Node 24.23.0).  
**File location:** `<userData>/verb-browser.sqlite` (with WAL mode enabled on disk, `PRAGMA foreign_keys = ON`, `PRAGMA busy_timeout = 3000`, and `PRAGMA quick_check` verified at startup).  
**Strict boundary:** Browser authentication cookies, HTTP session state, localStorage, and IndexedDB stay exclusively inside Chromium `session.fromPartition(...)` storage. No passwords, OTPs, cookies, or auth tokens are stored in SQLite.

---

## Tables (`001_initial_schema`)

| Table | Primary Key | Profile Scoping | Responsibility |
| :--- | :--- | :--- | :--- |
| `schema_migrations` | `version` | Global | Tracks applied migration version, name, and `applied_at` timestamp |
| `profiles` | `id` | Root entity | Profile metadata (`name`, `color`, `icon`, unique `partition` string, `is_default`, `created_at`) |
| `workspaces` | `id` | `profile_id` CASCADE | Workspace metadata (`name`, `color`, `icon`, `position`, `shortcuts_json`, `created_at`) |
| `saved_tab_groups` | `id` | `profile_id`, `workspace_id` CASCADE | Tab group title, color, collapsed state per workspace |
| `workspace_tabs` | `id` | `profile_id`, `workspace_id` CASCADE | Ordered workspace tabs (`url`, `title`, `favicon_url`, `pinned`, `group_id`, `position`, `zoom_factor`, `is_active`) |
| `closed_tabs` | `id` | `profile_id` CASCADE | Recently closed regular tabs (`workspace_id`, `url`, `title`, `pinned`, `group_id`, `closed_at`) |
| `bookmark_folders` | `id` | `profile_id` CASCADE | Nested bookmark folder hierarchy (`parent_id` self-FK CASCADE, `title`, `position`, `created_at`) |
| `bookmarks` | `id` | `profile_id` CASCADE | Bookmarks (`folder_id` SET NULL, `title`, `url`, `favicon_url`, `position`, `created_at`) |
| `history_entries` | `id` | `profile_id` CASCADE | Regular-session browsing history (`url`, `title`, `domain`, `visit_count`, `visited_at`) |
| `download_records` | `id` | `profile_id` CASCADE | Persistent regular download records (`filename`, `url`, `save_path`, `total_bytes`, `received_bytes`, `state`, timestamps) |
| `browser_sessions` | `id` | `profile_id` CASCADE | Latest window bounds, `active_workspace_id`, `split_state_json`, `shutdown_clean` (`0` active / `1` clean close) |
| `site_preferences` | `id` | `profile_id` CASCADE | Per-profile per-origin `zoom_factor` and `reader_scroll_json` (`UNIQUE(profile_id, origin)`) |
| `site_permissions` | `id` | `profile_id` CASCADE | Persisted site permissions (`origin`, `permission`, `decision`, `UNIQUE(profile_id, origin, permission)`) |
| `settings` | `(key, profile_id)` | Profile / `'global'` | JSON-serialized application and profile privacy settings |

---

## Indexes

- `idx_workspaces_profile_pos` on `workspaces(profile_id, position)`
- `idx_workspace_tabs_ws_pos` on `workspace_tabs(workspace_id, position)`
- `idx_bookmarks_profile_folder` on `bookmarks(profile_id, folder_id, position)`
- `idx_bookmarks_profile_url` on `bookmarks(profile_id, url)`
- `idx_history_profile_visited` on `history_entries(profile_id, visited_at DESC)`
- `idx_history_profile_domain` on `history_entries(profile_id, domain)`
- `idx_downloads_profile_updated` on `download_records(profile_id, updated_at DESC)`
- `idx_permissions_profile_origin` on `site_permissions(profile_id, origin, permission)`

---

## Migrations, Integrity & Backup Strategy

- Forward migrations run inside `BEGIN IMMEDIATE ... COMMIT` transactions in [migrations.ts](file:///Users/apple/verb%20browser/packages/database/src/migrations.ts). Any SQL error executes `ROLLBACK` before rethrowing.
- `rollbackLastMigration` reverses the latest version via its paired `downSql` inside a transaction.
- `VerbDatabase.init()` executes `PRAGMA quick_check` before applying migrations or seeding defaults.
- `VerbDatabase.backupTo(destFilePath)` writes a consistent online SQLite snapshot using `VACUUM INTO '...'` after escaping single quotes, enabling pre-upgrade or user-initiated local backups.
- `VerbDatabase.runInTransaction(fn)` wraps multi-statement mutations cleanly in `BEGIN IMMEDIATE ... COMMIT` / `ROLLBACK`.

---

## Migration `005_verb_guard_audit` (Phase 6)

| Table | Primary Key | Profile Scoping | Responsibility |
| :--- | :--- | :--- | :--- |
| `site_ai_policies` | `(profile_id, origin)` | `profile_id` CASCADE | `Verb Trust` per-site AI rules (`access_level`, `grant_account_access`, `allow_form_prep`, `note`, `updated_at`) |
| `security_audit_events` | `event_id` | `profile_id` CASCADE | Redacted local security audit log (`task_id`, `category`, `severity`, `origin`, `action_category`, `policy_decision`, `reason`, `verification_result`, `approval_status`, `automated_response`, `created_at`) |

Indexes: `idx_site_ai_policies_profile(profile_id, updated_at DESC)`, `idx_security_audit_profile_time(profile_id, created_at DESC)`, `idx_security_audit_task(profile_id, task_id)`. Both tables roll back cleanly via the paired `downSql`.
