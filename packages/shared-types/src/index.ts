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
  filename: string;
  url: string;
  savePath: string;
  receivedBytes: number;
  totalBytes: number;
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted';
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

export interface BrowserSettings {
  theme: ThemeMode;
  tabLayout: TabLayoutMode;
  searchEngine: SearchEngineId;
  reducedMotion: boolean;
  shortcuts: HomepageShortcut[];
  recentSites: RecentSiteEntry[];
}

export interface SecureStorageReport {
  isEncryptionAvailable: boolean;
  backend: string;
  platform: string;
  safeToPersistSecrets: boolean;
  warning: string | null;
}

export interface BrowserWindowState {
  windowId: number;
  isPrivateWindow: boolean;
  isFullscreen: boolean;
  activeTabId: string | null;
  tabs: TabSnapshot[];
  groups: TabGroup[];
  canReopenClosedTab: boolean;
  pendingPermission: PermissionPrompt | null;
  downloads: DownloadItemSnapshot[];
  settings: BrowserSettings;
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
  | 'focus_find';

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

export const UpdateSettingsSchema = z.object({
  theme: ThemeModeSchema.optional(),
  tabLayout: TabLayoutModeSchema.optional(),
  searchEngine: SearchEngineIdSchema.optional(),
  reducedMotion: z.boolean().optional(),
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
});

export const OverlayBoundsInputSchema = z.object({
  topOffset: z.number().int().min(0).max(400),
  leftOffset: z.number().int().min(0).max(600),
  rightOffset: z.number().int().min(0).max(600),
  modalOpen: z.boolean(),
});
