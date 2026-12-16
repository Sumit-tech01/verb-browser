# Profile & Workspace Isolation Architecture

## 1. Distinction Between Profiles, Spaces, and Private Windows

| Construct | Scope | Chromium Partition | History / Bookmarks / Downloads | Typical Use |
| :--- | :--- | :--- | :--- | :--- |
| **Profile** | Independent browser identity | `persist:verb-profile-<id>` (`Personal` default uses `persist:verb-default`) | Isolated `profile_id` rows in `@verb/database` | Personal, Work, College, Development, Research separation |
| **Space (Workspace)** | Tab & shortcut container inside one Profile | Shared with its parent Profile | Shared with its parent Profile (`workspace_tabs` & `saved_tab_groups` per `workspace_id`) | Separating open tabs by project/context without logging out |
| **Private Window** | Ephemeral incognito window | `verb-private-<windowId>` via `buildPrivatePartitionId` (non-persistent in-memory partition) | Excluded from SQLite persistence; session cookies cleared when views close | Sensitive/throwaway sessions |

Switching workspaces within a profile **does not** alter cookies, authenticated login state, or Chromium partition identity. Switching profiles switches both the active Chromium `session.fromPartition(...)` for newly created/restored tabs and the `profile_id` query filter in `@verb/database`.

---

## 2. Profile Lifecycle & Safe Deletion

- `VerbDatabase.seedDefaultsIfEmpty()` creates the default **Personal** profile (`id = 'prof-personal'`, `is_default = 1`, `partition = 'persist:verb-default'`) plus five default Spaces (`Personal`, `College`, `Development`, `Research`, `Career`).
- Creating a new profile assigns a unique UUID and partition (`persist:verb-profile-<id>`), plus an initial `Personal` workspace and default privacy settings.
- `BrowserWindowController.switchProfile(profileId)`:
  1. Persists the current profile's active workspace tabs and window session.
  2. Clears active `tabManager` views and tears down split view / reader overlay cleanly.
  3. Loads the target profile, its active workspace, and profile settings.
  4. Restores the target profile's workspace tabs (lazily suspending non-active tabs).
- **Safe Profile Deletion (`deleteProfile(profileId)`):**
  - Default profiles (`is_default = 1`) cannot be deleted.
  - Any open desktop `BrowserWindowController` using the target profile is verified/closed or switched away cleanly before database cascade deletion removes `profiles` and child rows, and Chromium partition storage (`session.fromPartition(partition).clearStorageData()`) is cleared on explicit deletion/clear-data.

---

## 3. Private Session Isolation Guarantees

When `isPrivate = true` or inside a Private Window:
1. `BrowserViewHost` attaches `WebContentsView` instances to a non-persistent Chromium partition (`verb-private-*`).
2. `BrowserWindowController` short-circuits `onVisitedUrl`, `onDownloadUpdate`, `savePersistedPermission`, and `schedulePersistSession` / `persistSessionNow` so zero history entries, download rows, permission grants, or open tabs touch SQLite.
3. No session recovery file or `browser_sessions` row is created for private windows.

---

## 4. Honest OS Threat Boundary

Browser profiles isolate cookies, storage, permissions, bookmarks, history, downloads metadata, and workspaces within Verb's Chromium partitions and SQLite records. Verb **does not claim** that ordinary browser profiles defend against another program or process running under the same OS user account (`uid`), which has direct OS filesystem read permissions under `<userData>`.
