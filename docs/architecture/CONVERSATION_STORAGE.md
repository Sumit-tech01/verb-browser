# Conversation & Context Persistence Architecture (SQLite Migration v3)

**Version:** 0.4  
**Modules:** `packages/database/src/migrations.ts`, `packages/database/src/database.ts`, `packages/intelligence/src/source-registry.ts`, `packages/intelligence/src/conversation-manager.ts`

---

## 1. Schema Migration v3 (`003_verb_intelligence`)

Migration `v3` extends `@verb/database` (`node:sqlite` + WAL + foreign keys) with five profile-scoped tables, all linked to `profiles(id) ON DELETE CASCADE`:

| Table | Purpose | Retention & Privacy |
| :--- | :--- | :--- |
| `conversations` | Thread metadata (`id`, `profile_id`, `title`, `is_ephemeral`, `task_mode`, `language_pref`, `created_at`, `updated_at`) | Purged automatically when `updated_at` exceeds `retention_days` (`purgeExpiredConversations`) |
| `conversation_messages` | Turn history (`role`, `content`, `status` [`completed` \| `interrupted` \| `error` \| `streaming`], `citations_json`, `grounding_note`, `model_id`, `provider`, `stats_json`, `error`) | Cascade-deleted with conversation/profile; never stores auth secrets |
| `conversation_sources` | Minimal attached source excerpts (`source_label`, `source_type`, `tab_id`, `navigation_epoch`, `url`, `title`, `excerpt` capped, `coverage_pct`, `redacted_count`, `trust_level`, `stale`) | Excerpts bounded (`<= 16,000` chars); full raw DOM HTML is never persisted |
| `conversation_preferences` | Reserved per-conversation overrides (`conversation_id`, `model_id`, `temperature`, `max_context_tokens`) | Cascade-deleted with conversation |
| `assistant_settings` | Per-profile preferences (`default_language`, `explain_depth`, `summary_length`, `write_tone`, `retention_days`, `ephemeral_by_default`, `sidebar_open`, `sidebar_width`, `locked_model_id`) | Profile-isolated defaults (`retention_days: 30`, `sidebar_width: 380`) |

---

## 2. Private Window & Ephemeral Isolation

`SourceAndConversationStore` (`packages/intelligence/src/source-registry.ts`) keeps two strict volatility guarantees:
1. **Private Windows (`isPrivateWindow === true`):** All `createConversation`, `upsertMessage`, and `upsertSource` calls route exclusively to volatile in-memory `Map<profileId, Map<conversationId, ...>>`. `VerbDatabase` writes zero rows, and existing regular conversations are hidden in Private Windows. Closing the private window invokes `clearPrivateWindowMemory(profileId)`, discarding volatile records.
2. **Ephemeral Regular Chats (`isEphemeral === true`):** Users can start an ephemeral thread in a regular window; it behaves identically to volatile memory and leaves zero rows in `conversations` or `conversation_messages`.
