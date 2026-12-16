import { z } from 'zod';

export const VERB_NEWTAB_URL = 'verb://newtab';

export const ThemeModeSchema = z.enum(['dark', 'light']);
export type ThemeMode = z.infer<typeof ThemeModeSchema>;

export const TabLayoutModeSchema = z.enum(['horizontal', 'vertical']);
export type TabLayoutMode = z.infer<typeof TabLayoutModeSchema>;

export const SearchEngineIdSchema = z.enum(['duckduckgo', 'google', 'bing', 'startpage']);
export type SearchEngineId = z.infer<typeof SearchEngineIdSchema>;

export const TabGroupColorSchema = z.enum(['lime', 'blue', 'amber', 'rose', 'neutral']);
export type TabGroupColor = z.infer<typeof TabGroupColorSchema>;

export const ReaderThemeSchema = z.enum(['light', 'dark', 'sepia']);
export type ReaderTheme = z.infer<typeof ReaderThemeSchema>;

export const StartupBehaviorSchema = z.enum(['restore', 'newtab', 'urls']);
export type StartupBehavior = z.infer<typeof StartupBehaviorSchema>;

export interface TabGroup {
  id: string;
  title: string;
  color: TabGroupColor;
  collapsed: boolean;
}

export interface WebsiteErrorInfo {
  errorCode: number;
  errorDescription: string;
  validatedURL: string;
}

export interface TabSnapshot {
  id: string;
  title: string;
  url: string;
  faviconUrl: string | null;
  isPrivate: boolean;
  isPinned: boolean;
  isLoading: boolean;
  isAudioPlaying: boolean;
  isMuted: boolean;
  isSuspended: boolean;
  isAgentLocked?: boolean;
  groupId: string | null;
  zoomFactor: number;
  canGoBack: boolean;
  canGoForward: boolean;
  navigationEpoch: number;
  lastError: WebsiteErrorInfo | null;
}

export interface ClosedTabEntry {
  title: string;
  url: string;
  isPrivate: boolean;
  pinned: boolean;
  groupId: string | null;
  closedAt: number;
}

export interface PermissionPrompt {
  id: string;
  tabId: string;
  origin: string;
  permission: string;
  createdAt: number;
}

export interface DownloadItemSnapshot {
  id: string;
  profileId?: string;
  filename: string;
  url: string;
  savePath: string;
  receivedBytes: number;
  totalBytes: number;
  speedBytesPerSec?: number;
  etaSeconds?: number | null;
  canResume?: boolean;
  isPaused?: boolean;
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted';
  startedAt?: number;
  updatedAt?: number;
}

export interface HomepageShortcut {
  id: string;
  title: string;
  url: string;
}

export interface RecentSiteEntry {
  url: string;
  title: string;
  visitedAt: number;
}

export interface ReaderSettings {
  theme: ReaderTheme;
  fontSizePx: number;
  lineHeight: number;
  maxWidthPx: number;
}

export interface ReaderArticle {
  available: boolean;
  url: string;
  title: string;
  byline: string | null;
  publishedTime: string | null;
  siteName: string | null;
  excerpt: string | null;
  contentHtml: string;
  scrollRatio: number;
  reason?: string;
}

export interface SplitViewState {
  enabled: boolean;
  leftTabId: string | null;
  rightTabId: string | null;
  ratio: number;
  focusedPane: 'left' | 'right';
}

export interface ProfileRecord {
  id: string;
  name: string;
  color: string;
  icon: string;
  partition: string;
  isDefault: boolean;
  createdAt: number;
}

export interface WorkspaceRecord {
  id: string;
  profileId: string;
  name: string;
  color: string;
  icon: string;
  position: number;
  shortcuts: HomepageShortcut[];
  createdAt: number;
}

export interface BookmarkFolder {
  id: string;
  profileId: string;
  parentId: string | null;
  title: string;
  position: number;
  createdAt: number;
}

export interface BookmarkItem {
  id: string;
  profileId: string;
  folderId: string | null;
  title: string;
  url: string;
  faviconUrl: string | null;
  position: number;
  createdAt: number;
}

export interface BookmarkImportEntry {
  title: string;
  url: string;
  folderTitle: string | null;
  isDuplicate: boolean;
}

export interface BookmarkImportPreview {
  totalFound: number;
  validCount: number;
  duplicateCount: number;
  rejectedUnsafeCount: number;
  entries: BookmarkImportEntry[];
}

export interface HistoryEntry {
  id: string;
  profileId: string;
  url: string;
  title: string;
  domain: string;
  visitCount: number;
  visitedAt: number;
}

export interface SitePermissionRecord {
  id: string;
  profileId: string;
  origin: string;
  permission: string;
  decision: 'allow' | 'deny';
  updatedAt: number;
}

export interface PrivacySettings {
  historyRetentionDays: number; // 0 = never delete automatically
  excludedDomains: string[];
  blockThirdPartyCookies: boolean;
  trackingProtectionEnabled: boolean;
  askBeforeDownload: boolean;
  downloadDirectory: string;
  tabSleepMinutes: number; // 0 = disabled
  startupBehavior: StartupBehavior;
  startupUrls: string[];
}

export interface BrowserSettings {
  theme: ThemeMode;
  tabLayout: TabLayoutMode;
  searchEngine: SearchEngineId;
  reducedMotion: boolean;
  showBookmarksBar: boolean;
  shortcuts: HomepageShortcut[];
  recentSites: RecentSiteEntry[];
  reader: ReaderSettings;
  privacy: PrivacySettings;
}

export interface SecureStorageReport {
  isEncryptionAvailable: boolean;
  backend: string;
  platform: string;
  safeToPersistSecrets: boolean;
  warning: string | null;
}

export type ActivePanelId =
  | null
  | 'history'
  | 'bookmarks'
  | 'downloads'
  | 'profiles'
  | 'spaces'
  | 'privacy'
  | 'settings';

export interface BrowserWindowState {
  windowId: number;
  isPrivateWindow: boolean;
  isFullscreen: boolean;
  activeProfile: ProfileRecord;
  profiles: ProfileRecord[];
  activeWorkspace: WorkspaceRecord;
  workspaces: WorkspaceRecord[];
  activeTabId: string | null;
  tabs: TabSnapshot[];
  groups: TabGroup[];
  splitView: SplitViewState;
  readerArticle: ReaderArticle | null;
  bookmarks: BookmarkItem[];
  bookmarkFolders: BookmarkFolder[];
  canReopenClosedTab: boolean;
  pendingPermission: PermissionPrompt | null;
  downloads: DownloadItemSnapshot[];
  settings: BrowserSettings;
  crashRecoveryAvailable: boolean;
  findState: {
    isOpen: boolean;
    query: string;
    activeMatchOrdinal: number;
    matches: number;
  };
  secureStorage: SecureStorageReport;
  ollamaStatus: {
    checked: boolean;
    available: boolean;
    models: string[];
  };
}

export type DeterministicCommandType =
  | 'new_tab'
  | 'close_tab'
  | 'close_other_tabs'
  | 'reopen_closed_tab'
  | 'next_tab'
  | 'prev_tab'
  | 'go_back'
  | 'go_forward'
  | 'reload_page'
  | 'stop_loading'
  | 'enable_dark_mode'
  | 'enable_light_mode'
  | 'open_private_window'
  | 'zoom_in'
  | 'zoom_out'
  | 'zoom_reset'
  | 'toggle_vertical_tabs'
  | 'toggle_horizontal_tabs'
  | 'toggle_pin_tab'
  | 'duplicate_tab'
  | 'toggle_fullscreen'
  | 'focus_find'
  // Phase 2 Deterministic Commands
  | 'show_history'
  | 'open_bookmarks'
  | 'bookmark_page'
  | 'show_downloads'
  | 'switch_workspace'
  | 'create_workspace'
  | 'switch_profile'
  | 'open_reader_mode'
  | 'close_reader_mode'
  | 'split_window'
  | 'close_split'
  | 'restore_session'
  | 'open_privacy_settings';

export type IntentResult =
  | {
      kind: 'url';
      rawInput: string;
      normalizedUrl: string;
      label: string;
    }
  | {
      kind: 'search';
      rawInput: string;
      query: string;
      searchUrl: string;
      engine: SearchEngineId;
      label: string;
    }
  | {
      kind: 'command';
      rawInput: string;
      command: DeterministicCommandType;
      targetName?: string;
      label: string;
    }
  | {
      kind: 'unsupported_ai';
      rawInput: string;
      reason: string;
      label: string;
    };

// Strict Zod schemas for IPC payload validation across Main <-> Preload boundary.
export const CreateTabInputSchema = z.object({
  url: z.string().max(4096).optional(),
  isPrivate: z.boolean().optional(),
  pinned: z.boolean().optional(),
  groupId: z.string().max(64).nullable().optional(),
  activate: z.boolean().optional(),
});

export const TabIdInputSchema = z.object({
  tabId: z.string().min(1).max(64),
});

export const ReorderTabInputSchema = z.object({
  tabId: z.string().min(1).max(64),
  targetIndex: z.number().int().min(0).max(500),
});

export const CreateGroupInputSchema = z.object({
  title: z.string().trim().min(1).max(40),
  color: TabGroupColorSchema.default('lime'),
  tabId: z.string().min(1).max(64).optional(),
});

export const AssignGroupInputSchema = z.object({
  tabId: z.string().min(1).max(64),
  groupId: z.string().min(1).max(64).nullable(),
});

export const ToggleGroupCollapseSchema = z.object({
  groupId: z.string().min(1).max(64),
});

export const NavigateInputSchema = z.object({
  input: z.string().min(1).max(4096),
  tabId: z.string().min(1).max(64).optional(),
});

export const ZoomActionSchema = z.object({
  direction: z.enum(['in', 'out', 'reset']),
});

export const FindInputSchema = z.object({
  query: z.string().max(512),
  forward: z.boolean().optional(),
  findNext: z.boolean().optional(),
});

export const PermissionDecisionSchema = z.object({
  promptId: z.string().min(1).max(64),
  allow: z.boolean(),
});

export const ReaderSettingsPatchSchema = z.object({
  theme: ReaderThemeSchema.optional(),
  fontSizePx: z.number().int().min(12).max(32).optional(),
  lineHeight: z.number().min(1.2).max(2.4).optional(),
  maxWidthPx: z.number().int().min(480).max(1100).optional(),
});

export const PrivacySettingsPatchSchema = z.object({
  historyRetentionDays: z.number().int().min(0).max(3650).optional(),
  excludedDomains: z.array(z.string().trim().min(1).max(253)).max(200).optional(),
  blockThirdPartyCookies: z.boolean().optional(),
  trackingProtectionEnabled: z.boolean().optional(),
  askBeforeDownload: z.boolean().optional(),
  downloadDirectory: z.string().max(1024).optional(),
  tabSleepMinutes: z.number().int().min(0).max(1440).optional(),
  startupBehavior: StartupBehaviorSchema.optional(),
  startupUrls: z.array(z.string().max(2048)).max(20).optional(),
});

export const UpdateSettingsSchema = z.object({
  theme: ThemeModeSchema.optional(),
  tabLayout: TabLayoutModeSchema.optional(),
  searchEngine: SearchEngineIdSchema.optional(),
  reducedMotion: z.boolean().optional(),
  showBookmarksBar: z.boolean().optional(),
  shortcuts: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        title: z.string().trim().min(1).max(60),
        url: z.string().min(1).max(2048),
      })
    )
    .max(24)
    .optional(),
  reader: ReaderSettingsPatchSchema.optional(),
  privacy: PrivacySettingsPatchSchema.optional(),
});

export const OverlayBoundsInputSchema = z.object({
  topOffset: z.number().int().min(0).max(400),
  leftOffset: z.number().int().min(0).max(600),
  rightOffset: z.number().int().min(0).max(600),
  modalOpen: z.boolean(),
});

// Phase 2 IPC Schemas
export const HistoryQuerySchema = z.object({
  search: z.string().max(256).optional(),
  domain: z.string().max(253).optional(),
  startTime: z.number().int().min(0).optional(),
  endTime: z.number().int().min(0).optional(),
  limit: z.number().int().min(1).max(1000).optional(),
});

export const HistoryDeleteIdsSchema = z.object({
  ids: z.array(z.string().min(1).max(64)).min(1).max(500),
});

export const HistoryClearRangeSchema = z.object({
  startTime: z.number().int().min(0),
  endTime: z.number().int().min(0),
});

export const BookmarkCreateSchema = z.object({
  title: z.string().trim().min(1).max(240),
  url: z.string().trim().min(1).max(4096),
  folderId: z.string().max(64).nullable().optional(),
  faviconUrl: z.string().max(2048).nullable().optional(),
});

export const BookmarkUpdateSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(240).optional(),
  url: z.string().trim().min(1).max(4096).optional(),
  folderId: z.string().max(64).nullable().optional(),
  position: z.number().int().min(0).max(10000).optional(),
});

export const BookmarkFolderCreateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  parentId: z.string().max(64).nullable().optional(),
});

export const BookmarkIdSchema = z.object({
  id: z.string().min(1).max(64),
});

export const BookmarkImportHtmlSchema = z.object({
  html: z.string().max(5_000_000),
  skipDuplicates: z.boolean().optional(),
});

export const ProfileCreateSchema = z.object({
  name: z.string().trim().min(1).max(48),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#A3E635'),
  icon: z.string().trim().min(1).max(32).default('user'),
});

export const ProfileUpdateSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(48).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  icon: z.string().trim().min(1).max(32).optional(),
});

export const ProfileIdSchema = z.object({
  profileId: z.string().min(1).max(64),
});

export const WorkspaceCreateSchema = z.object({
  name: z.string().trim().min(1).max(48),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#A3E635'),
  icon: z.string().trim().min(1).max(32).default('layers'),
});

export const WorkspaceUpdateSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(48).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  icon: z.string().trim().min(1).max(32).optional(),
});

export const WorkspaceIdSchema = z.object({
  workspaceId: z.string().min(1).max(64),
});

export const MoveTabWorkspaceSchema = z.object({
  tabId: z.string().min(1).max(64),
  targetWorkspaceId: z.string().min(1).max(64),
});

export const SplitRatioSchema = z.object({
  ratio: z.number().min(0.2).max(0.8),
});

export const SplitOpenSchema = z.object({
  rightTabId: z.string().min(1).max(64).optional(),
  rightUrl: z.string().max(4096).optional(),
});

export const SplitFocusSchema = z.object({
  pane: z.enum(['left', 'right']),
});

export const SplitAssignTabSchema = z.object({
  pane: z.enum(['left', 'right']),
  tabId: z.string().min(1).max(64),
});

export const DownloadActionSchema = z.object({
  id: z.string().min(1).max(64),
  action: z.enum(['pause', 'resume', 'cancel', 'retry', 'open', 'reveal', 'remove']),
});

export const ReaderScrollSchema = z.object({
  url: z.string().min(1).max(4096),
  scrollRatio: z.number().min(0).max(1),
});

export const SiteOriginSchema = z.object({
  origin: z.string().min(1).max(512),
});

export const RevokePermissionSchema = z.object({
  origin: z.string().min(1).max(512),
  permission: z.string().min(1).max(64),
});
