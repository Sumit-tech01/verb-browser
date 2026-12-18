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
  | 'guard'
  | 'pulse'
  | 'settings'
  | 'voice';

export interface BrowserWindowState {
  windowId: number;
  isPrivateWindow: boolean;
  isFullscreen: boolean;
  safeMode?: boolean;
  lockdownActive?: boolean;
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
  | 'open_privacy_settings'
  | 'open_pulse'
  | 'toggle_intelligence'
  | 'toggle_autopilot';

export type VerbIntentMode = 'auto' | 'navigate' | 'search' | 'ask' | 'act';

export type IntelligenceTaskMode =
  | 'chat'
  | 'explain'
  | 'summarize'
  | 'translate'
  | 'compare'
  | 'study'
  | 'write';

export type AutopilotWorkflowKind =
  | 'documentation_research'
  | 'internship_discovery'
  | 'product_comparison'
  | 'form_preparation'
  | 'dynamic_interaction'
  | 'general_task';

export type IntentResult =
  | {
      kind: 'url';
      mode: 'navigate';
      rawInput: string;
      normalizedUrl: string;
      label: string;
    }
  | {
      kind: 'search';
      mode: 'search';
      rawInput: string;
      query: string;
      searchUrl: string;
      engine: SearchEngineId;
      label: string;
    }
  | {
      kind: 'command';
      mode: 'command';
      rawInput: string;
      command: DeterministicCommandType;
      targetName?: string;
      label: string;
    }
  | {
      kind: 'ask';
      mode: 'ask';
      rawInput: string;
      prompt: string;
      suggestedTaskMode: IntelligenceTaskMode;
      suggestAttachCurrentPage: boolean;
      suggestCompareTabs: boolean;
      label: string;
    }
  | {
      kind: 'act';
      mode: 'act';
      rawInput: string;
      objective: string;
      suggestedWorkflow: AutopilotWorkflowKind;
      label: string;
    }
  | {
      kind: 'act_unavailable';
      mode: 'act';
      rawInput: string;
      reason: string;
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
  mode: z.enum(['auto', 'navigate', 'search', 'ask', 'act']).optional(),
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

// ---- Phase 3: Local AI Engine, Model Manager & Verb Pulse Types ----

export const AiProviderIdSchema = z.enum(['embedded', 'ollama']);
export type AiProviderId = z.infer<typeof AiProviderIdSchema>;

export const AiOperatingModeSchema = z.enum(['eco', 'balanced', 'performance']);
export type AiOperatingMode = z.infer<typeof AiOperatingModeSchema>;

export const AiCapabilitySchema = z.enum([
  'chat',
  'summarization',
  'extraction',
  'structured_json',
  'tool_proposals',
  'thinking',
  'multilingual',
  'vision',
]);
export type AiCapability = z.infer<typeof AiCapabilitySchema>;

export interface ModelRegistryEntry {
  id: string;
  displayName: string;
  family: string;
  version: string;
  publisher: string;
  parameterCount: string;
  quantization: string;
  format: 'gguf';
  tier: 'tier2' | 'tier3';
  downloadSizeBytes: number;
  filename: string;
  sourceUrl: string;
  sha256: string;
  license: string;
  requiredNotice: string;
  capabilities: AiCapability[];
  supportedLanguages: string[];
  recommendedMinRamGB: number;
  recommendedMinDiskGB: number;
  contextLength: number;
  runtimeCompatibility: AiProviderId[];
  verifiedDate: string;
}

export interface InstalledModelRecord {
  id: string;
  registryId: string | null;
  provider: AiProviderId;
  displayName: string;
  family: string;
  parameterCount: string;
  quantization: string;
  format: string;
  filePath: string;
  sizeBytes: number;
  sha256: string;
  license: string;
  contextLength: number;
  capabilities: AiCapability[];
  installedAt: number;
  lastUsedAt: number | null;
}

export type ModelDownloadStatus =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'verifying'
  | 'completed'
  | 'cancelled'
  | 'failed';

export interface ModelDownloadState {
  id: string;
  modelId: string;
  displayName: string;
  sourceUrl: string;
  destPath: string;
  totalBytes: number;
  receivedBytes: number;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  status: ModelDownloadStatus;
  error: string | null;
  startedAt: number;
  updatedAt: number;
}

export interface DetectedGpuInfo {
  name: string;
  vendor: string;
  vramMB: number | null;
  metalSupported?: boolean;
  driverVersion?: string;
}

export interface VerbPulseHardwareReport {
  detectedAt: number;
  platform: string;
  arch: string;
  osRelease: string;
  cpuModel: string;
  logicalCores: number;
  physicalCores: number | null;
  totalMemoryBytes: number;
  freeMemoryBytes: number;
  diskAvailableBytes: number | null;
  gpus: DetectedGpuInfo[];
  embeddedBackend: {
    available: boolean;
    runtime: 'node-llama-cpp' | 'unavailable';
    gpuBackend: string | false;
    supportsGpuOffloading: boolean;
    vramTotalBytes: number;
    vramFreeBytes: number;
    accelerationSummary: string;
    blockerReason: string | null;
  };
  ollamaBackend: {
    available: boolean;
    endpoint: string;
    models: Array<{
      name: string;
      sizeBytes: number;
      quantization: string | null;
      parameterSize: string | null;
      family: string | null;
      vramBytes: number;
    }>;
    error: string | null;
  };
  powerState: {
    onBattery: boolean | null;
    source: string;
  };
  recommendedModelId: string | null;
  compatibilityNotes: string[];
}

export interface AiPerformanceProfileConfig {
  id: AiOperatingMode;
  label: string;
  description: string;
  maxConcurrent: number;
  contextLength: number;
  maxOutputTokens: number;
  cpuThreads: number;
  gpuLayers: number | 'auto';
  idleUnloadMinutes: number;
  keepAliveSeconds: number;
  enableThinking: boolean;
  memoryBudgetMB: number;
}

export interface AiRuntimeSettings {
  profileId: string;
  aiEnabled: boolean;
  setupCompleted: boolean;
  setupSkipped: boolean;
  selectedProvider: AiProviderId;
  selectedModelId: string | null;
  operatingMode: AiOperatingMode;
  customContextLength: number | null;
  customMaxOutputTokens: number | null;
  customCpuThreads: number | null;
  enableThinking: boolean;
  updatedAt: number;
}

export interface AiGenerationStats {
  requestId: string;
  provider: AiProviderId;
  modelId: string;
  coldLoadMs: number;
  ttftMs: number | null;
  promptEvalTokens: number;
  promptEvalMs: number;
  generatedTokens: number;
  generationMs: number;
  tokensPerSec: number | null;
  totalDurationMs: number;
  cancelled: boolean;
  finishedAt: number;
  error: string | null;
}

export interface VerbPulseRuntimeStatus {
  workerState: 'stopped' | 'starting' | 'ready' | 'error';
  workerCrashCount: number;
  lastWorkerError: string | null;
  activeProvider: AiProviderId;
  loadedModelId: string | null;
  modelLoadingState: 'idle' | 'loading' | 'loaded' | 'unloading' | 'error';
  activeRequestId: string | null;
  queuedRequests: number;
  lastStats: AiGenerationStats | null;
  storageUsedBytes: number;
}

export interface VerbPulseSnapshot {
  hardware: VerbPulseHardwareReport | null;
  settings: AiRuntimeSettings;
  performanceProfiles: AiPerformanceProfileConfig[];
  registry: ModelRegistryEntry[];
  installedModels: InstalledModelRecord[];
  downloads: ModelDownloadState[];
  runtimeStatus: VerbPulseRuntimeStatus;
}

export const AiUpdateSettingsSchema = z.object({
  aiEnabled: z.boolean().optional(),
  setupCompleted: z.boolean().optional(),
  setupSkipped: z.boolean().optional(),
  selectedProvider: AiProviderIdSchema.optional(),
  selectedModelId: z.string().min(1).max(160).nullable().optional(),
  operatingMode: AiOperatingModeSchema.optional(),
  customContextLength: z.number().int().min(512).max(32768).nullable().optional(),
  customMaxOutputTokens: z.number().int().min(32).max(4096).nullable().optional(),
  customCpuThreads: z.number().int().min(1).max(64).nullable().optional(),
  enableThinking: z.boolean().optional(),
});

export const AiModelIdSchema = z.object({
  modelId: z.string().min(1).max(160),
  provider: AiProviderIdSchema.optional(),
});

export const AiDownloadActionSchema = z.object({
  downloadId: z.string().min(1).max(80),
  action: z.enum(['pause', 'resume', 'cancel', 'retry', 'dismiss']),
});

export const AiDiagnosticPromptSchema = z.object({
  prompt: z.string().trim().min(1).max(4000),
  modelId: z.string().min(1).max(160).optional(),
  provider: AiProviderIdSchema.optional(),
  structuredMode: z.enum(['text', 'intent', 'summary', 'extraction', 'action_proposal', 'task_plan']).optional(),
});

export const AiRequestIdSchema = z.object({
  requestId: z.string().min(1).max(80),
});

// Phase 3 Structured Output Proposal Schemas (Proposals ONLY — never executed automatically)
export const StructuredIntentSchema = z.object({
  category: z.enum(['navigation', 'search', 'browser_command', 'question', 'task_request']),
  confidence: z.number().min(0).max(1),
  summary: z.string().min(1).max(300),
});

export const StructuredSummarySchema = z.object({
  title: z.string().min(1).max(200),
  keyPoints: z.array(z.string().min(1).max(400)).min(1).max(8),
  readingLevel: z.enum(['brief', 'standard', 'technical']).default('standard'),
});

export const StructuredExtractionSchema = z.object({
  topic: z.string().min(1).max(200),
  facts: z.array(
    z.object({
      label: z.string().min(1).max(120),
      value: z.string().min(1).max(400),
    })
  ).max(20),
});

export const StructuredBrowserActionProposalSchema = z.object({
  proposalOnly: z.literal(true).default(true),
  tool: z.enum([
    'navigate',
    'search',
    'observePage',
    'clickElement',
    'typeText',
    'scrollPage',
    'extractText',
    'finishTask',
  ]),
  args: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  rationale: z.string().min(1).max(500),
});

export const StructuredTaskPlanProposalSchema = z.object({
  proposalOnly: z.literal(true).default(true),
  objective: z.string().min(1).max(300),
  steps: z.array(
    z.object({
      stepNumber: z.number().int().min(1).max(20),
      action: z.string().min(1).max(250),
      requiresApproval: z.boolean(),
    })
  ).min(1).max(12),
});

// ---- Phase 4: Verb Intelligence & Context Engine Types ----

export const IntelligenceTaskModeSchema = z.enum([
  'chat',
  'explain',
  'summarize',
  'translate',
  'compare',
  'study',
  'write',
]);

export const ExplainDepthSchema = z.enum([
  'simple',
  'detailed',
  'technical',
  'beginner',
  'educational',
]);
export type ExplainDepth = z.infer<typeof ExplainDepthSchema>;

export const SummaryLengthSchema = z.enum(['brief', 'bullets', 'detailed']);
export type SummaryLength = z.infer<typeof SummaryLengthSchema>;

export const AssistantLanguageSchema = z.enum(['en', 'hi', 'mr']);
export type AssistantLanguage = z.infer<typeof AssistantLanguageSchema>;

export const WriteToneSchema = z.enum(['professional', 'friendly', 'concise', 'academic']);
export type WriteTone = z.infer<typeof WriteToneSchema>;

export const ContextSourceTypeSchema = z.enum([
  'webpage',
  'selection',
  'tab_comparison',
  'reader_article',
  'user_text',
]);
export type ContextSourceType = z.infer<typeof ContextSourceTypeSchema>;

export type ContextTrustLevel = 'untrusted_web' | 'user_input';

export interface ContextSourceRecord {
  id: string;
  sourceLabel: string; // e.g. "Source 1"
  sourceType: ContextSourceType;
  profileId: string;
  tabId: string | null;
  navigationEpoch: number | null;
  url: string | null;
  title: string;
  excerpt: string;
  charCount: number;
  originalCharCount: number;
  truncated: boolean;
  coveragePct: number;
  redactedCount: number;
  trustLevel: ContextTrustLevel;
  stale: boolean;
  staleReason?: string;
  extractedAt: number;
  metadata?: {
    headings?: string[];
    links?: Array<{ text: string; url: string }>;
    byline?: string | null;
    siteName?: string | null;
  };
}

export interface ValidatedCitation {
  sourceLabel: string;
  sourceId: string | null;
  title: string;
  url: string | null;
  excerpt: string;
  coveragePct: number;
  extractedAt: number;
  groundingStatus: 'verified_source_id' | 'uncertain_grounding';
}

export interface ConversationMessageRecord {
  id: string;
  conversationId: string;
  profileId: string;
  role: 'user' | 'assistant';
  content: string;
  status: 'completed' | 'interrupted' | 'error' | 'streaming';
  taskMode: IntelligenceTaskMode;
  citations: ValidatedCitation[];
  groundingNote: string | null;
  modelId: string | null;
  provider: AiProviderId | null;
  stats: AiGenerationStats | null;
  error: string | null;
  createdAt: number;
}

export interface ConversationRecord {
  id: string;
  profileId: string;
  title: string;
  isEphemeral: boolean;
  taskMode: IntelligenceTaskMode;
  languagePref: AssistantLanguage;
  createdAt: number;
  updatedAt: number;
}

export interface AssistantPreferences {
  profileId: string;
  defaultLanguage: AssistantLanguage;
  explainDepth: ExplainDepth;
  summaryLength: SummaryLength;
  writeTone: WriteTone;
  retentionDays: number;
  ephemeralByDefault: boolean;
  sidebarOpen: boolean;
  sidebarWidth: number;
  lockedModelId: string | null;
  updatedAt: number;
}

export interface AssistantModelRecommendation {
  modelId: string;
  provider: AiProviderId;
  tierLabel: 'fast' | 'quality';
  reason: string;
  warning: string | null;
}

export interface AssistantSnapshot {
  profileId: string;
  isPrivateWindow: boolean;
  preferences: AssistantPreferences;
  conversations: ConversationRecord[];
  activeConversationId: string | null;
  messages: ConversationMessageRecord[];
  attachedSources: ContextSourceRecord[];
  budgetSummary: {
    contextLimitTokens: number;
    reservedOutputTokens: number;
    estimatedPromptTokens: number;
    truncatedSources: number;
  };
  recommendations: AssistantModelRecommendation[];
  activeRequestId: string | null;
}

export type VerbLensAction =
  | 'explain'
  | 'simplify'
  | 'summarize'
  | 'translate'
  | 'ask'
  | 'define'
  | 'notes'
  | 'questions'
  | 'copy';

export interface AssistantStreamEvent {
  requestId: string;
  conversationId: string;
  messageId: string;
  profileId: string;
  phase: 'delta' | 'done' | 'cancelled' | 'error';
  delta?: string;
  message?: ConversationMessageRecord;
  error?: string;
}

export const AssistantIntentSubmitSchema = z.object({
  input: z.string().min(1).max(4096),
  tabId: z.string().min(1).max(64).optional(),
  mode: z.enum(['auto', 'navigate', 'search', 'ask', 'act']).optional(),
});

export const AssistantConversationCreateSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  isEphemeral: z.boolean().optional(),
  taskMode: IntelligenceTaskModeSchema.optional(),
});

export const AssistantConversationIdSchema = z.object({
  conversationId: z.string().min(1).max(64),
});

export const AssistantConversationRenameSchema = z.object({
  conversationId: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(120),
});

export const AssistantSendMessageSchema = z.object({
  conversationId: z.string().min(1).max(64).optional(),
  prompt: z.string().trim().min(1).max(16000),
  taskMode: IntelligenceTaskModeSchema.default('chat'),
  explainDepth: ExplainDepthSchema.optional(),
  summaryLength: SummaryLengthSchema.optional(),
  targetLanguage: AssistantLanguageSchema.optional(),
  writeTone: WriteToneSchema.optional(),
  studyKind: z.enum(['notes', 'quiz', 'flashcards']).optional(),
  writeKind: z.enum(['email', 'message', 'note', 'cover_letter', 'summary', 'report', 'rewrite']).optional(),
  compareCriteria: z.string().max(400).optional(),
  editMessageId: z.string().min(1).max(64).optional(),
});

export const AssistantAttachTabsSchema = z.object({
  conversationId: z.string().min(1).max(64).optional(),
  tabIds: z.array(z.string().min(1).max(64)).min(1).max(6),
  sourceType: ContextSourceTypeSchema.optional(),
});

export const AssistantRemoveSourceSchema = z.object({
  sourceId: z.string().min(1).max(64),
});

export const AssistantPrefsPatchSchema = z.object({
  defaultLanguage: AssistantLanguageSchema.optional(),
  explainDepth: ExplainDepthSchema.optional(),
  summaryLength: SummaryLengthSchema.optional(),
  writeTone: WriteToneSchema.optional(),
  retentionDays: z.number().int().min(0).max(3650).optional(),
  ephemeralByDefault: z.boolean().optional(),
  sidebarOpen: z.boolean().optional(),
  sidebarWidth: z.number().int().min(280).max(620).optional(),
  lockedModelId: z.string().min(1).max(160).nullable().optional(),
});

export const AssistantLensInvokeSchema = z.object({
  action: z.enum(['explain', 'simplify', 'summarize', 'translate', 'ask', 'define', 'notes', 'questions']),
  selectedText: z.string().trim().min(1).max(12000),
  tabId: z.string().min(1).max(64).optional(),
  targetLanguage: AssistantLanguageSchema.optional(),
});

export const AssistantRequestIdSchema = z.object({
  requestId: z.string().min(1).max(80),
});

// ---- Phase 5: Verb Autopilot, Guard, Verification & Proof Types ----

export const AgentTaskStateSchema = z.enum([
  'created',
  'planning',
  'awaiting_plan_review',
  'running',
  'observing',
  'awaiting_approval',
  'executing',
  'verifying',
  'recovering',
  'paused',
  'completed',
  'partially_completed',
  'failed',
  'cancelled',
  'interrupted',
]);
export type AgentTaskState = z.infer<typeof AgentTaskStateSchema>;

export const AgentToolNameSchema = z.enum([
  'navigate',
  'search',
  'observePage',
  'listTabs',
  'openTab',
  'closeTab',
  'switchTab',
  'clickElement',
  'typeText',
  'scrollPage',
  'extractText',
  'extractLinks',
  'waitForCondition',
  'verifyCondition',
  'requestApproval',
  'finishTask',
  'cancelTask',
]);
export type AgentToolName = z.infer<typeof AgentToolNameSchema>;

export const AgentActionCategorySchema = z.enum([
  'navigation',
  'read_only',
  'tab_management',
  'safe_interaction',
  'form_preparation',
  'consequential_gated',
]);
export type AgentActionCategory = z.infer<typeof AgentActionCategorySchema>;

export const AgentToolRiskClassSchema = z.enum([
  'low_read_only',
  'medium_navigation_or_ui',
  'high_form_entry',
  'critical_consequential',
]);
export type AgentToolRiskClass = z.infer<typeof AgentToolRiskClassSchema>;

export const AgentPolicyDecisionKindSchema = z.enum([
  'allow',
  'deny',
  'require_approval',
  'require_manual_takeover',
  'unsupported',
]);
export type AgentPolicyDecisionKind = z.infer<typeof AgentPolicyDecisionKindSchema>;

export interface AgentPolicyDecision {
  decision: AgentPolicyDecisionKind;
  allowed: boolean;
  reason: string;
  capabilityId: string;
  riskClass: AgentToolRiskClass;
  requiresSingleUseApproval: boolean;
  approvalActionType?: string;
  targetOrigin?: string;
  targetIdentity?: string;
  payloadSha256?: string;
  actionPreviewSummary?: string;
  observationGen?: number;
}

export interface AgentAuthorizationEnvelope {
  taskId: string;
  profileId: string;
  workspaceId: string;
  objective: string;
  permittedOrigins: string[];
  permittedTools: AgentToolName[];
  permittedDataSources: Array<'visible_dom' | 'accessibility_tree' | 'tab_metadata' | 'user_input'>;
  allowedActionCategories: AgentActionCategory[];
  maxSteps: number;
  maxDurationMs: number;
  maxRetries: number;
  authorizedTabIds: string[];
  createdAt: number;
  expiresAt: number;
  cancelled: boolean;
  revokedCapabilities?: string[];
}

export interface AgentObservedElement {
  refId: string;
  role: string;
  name: string;
  tagName?: string;
  inputType?: string;
  autocomplete?: string;
  valuePreview?: string;
  sensitive: boolean;
  consequentialHint: boolean;
  profileId: string;
  tabId: string;
  origin: string;
  frameId: string;
  navigationEpoch: number;
  observationGen: number;
}

export interface AgentPageObservation {
  observationId: string;
  profileId: string;
  tabId: string;
  origin: string;
  url: string;
  title: string;
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  scrollY: number;
  scrollHeight: number;
  viewportHeight: number;
  visibleInLayout: boolean;
  navigationEpoch: number;
  observationGen: number;
  contentTrustLevel: 'untrusted_web';
  headings: string[];
  textExcerpt: string;
  elements: AgentObservedElement[];
  links: Array<{ text: string; url: string }>;
  forms: Array<{ action: string; method: string; fieldCount: number }>;
  formFields?: Array<{ refId: string; [k: string]: unknown }>;
  interactiveElements?: Array<{ refId: string; [k: string]: unknown }>;
  pageMetadata?: { detectedTables: Array<{ refId: string }>; pageStructure: { mainRole: string; landmarkRoles: string[]; nestedFrames: number; }; detectedPatterns: { hasSearchBox: boolean; hasLoginForm: boolean; hasNavigation: boolean; hasFooter: boolean; }; };
  observedAt: number;
  extractionDurationMs: number;
}

export interface AgentVerificationPredicate {
  id: string;
  kind:
    | 'url_contains'
    | 'url_origin_in'
    | 'title_contains'
    | 'text_present'
    | 'element_present'
    | 'min_sources_collected'
    | 'form_prepared_not_submitted'
    | 'approval_gate_triggered';
  expected: string;
  required: boolean;
}

export interface AgentVerificationResult {
  predicateId: string;
  kind: AgentVerificationPredicate['kind'];
  expected: string;
  passed: boolean;
  observed: string;
  checkedAt: number;
}

export interface AgentVerificationOutcome {
  verified: boolean;
  partial: boolean;
  ambiguous: boolean;
  summary: string;
  results: AgentVerificationResult[];
}

export interface AgentPlanStep {
  stepIndex: number;
  description: string;
  toolHint?: AgentToolName;
  targetOrigin?: string;
  requiresApproval: boolean;
  completed: boolean;
  // 9D: Workflow control metadata
  whenMet?: string;  // verification predicate ID that must pass
  elseStepIndex?: number;  // step to jump to when condition fails
  loopMaxIterations?: number;  // max iterations for bounded loops
  loopCurrentIteration?: number;  // tracked by executor
  inputVariables?: Record<string, unknown>;  // parameters passed to step execution
  outputVariable?: string;  // name of variable to store result as
  waitFor?: string;  // verification predicate ID to wait for before executing
  timeoutMs?: number;  // maximum time to wait/execute before giving up
  retry?: { maxAttempts: number; delayMs: number };  // retry policy
  onFailure?: string;  // stepIndex to jump to on failure
  checkpointId?: string;  // identification for checkpoint save/restore
}

export interface AgentPlan {
  planId: string;
  objective: string;
  requiredOutcomes: string[];
  userConstraints: string[];
  steps: AgentPlanStep[];
  expectedSources: string[];
  requiredPermissions: AgentActionCategory[];
  potentialBlockers: string[];
  verificationCriteria: AgentVerificationPredicate[];
  completionConditions: string[];
  requiresUserReview: boolean;
  createdAt: number;
  revision: number;
  // 9D: Workflow execution metadata
  variables: Record<string, unknown>;  // global workflow variables
  inputParameters: Record<string, unknown>;  // parameters passed at execution start
  outputMapping: Record<string, string>;  // maps output variable names to step references
  executionHistory: { stepIndex: number; status: 'completed' | 'failed' | 'skipped' | 'approved'; timestamp: number }[];  // execution history
  currentCheckpoint: string | null;  // last checkpoint ID
  maxLoopIterations: number;  // global bounded loop limit
  onGlobalFailure: 'cancel' | 'retry' | 'branch';  // default failure behavior
}

export interface AgentApprovalRequest {
  approvalId: string;
  taskId: string;
  profileId?: string;
  actionType: string;
  toolName: AgentToolName;
  destinationOrigin: string;
  targetIdentity: string;
  payloadPreview: string;
  actionPreviewSummary?: string;
  payloadSha256: string;
  navigationEpoch: number;
  observationGen?: number;
  approvalNonce?: string;
  reason: string;
  status: 'pending' | 'approved' | 'denied' | 'expired' | 'invalidated' | 'consumed';
  singleUse: true;
  createdAt: number;
  expiresAt: number;
  resolvedAt: number | null;
}

export interface AgentActionLog {
  actionId: string;
  taskId: string;
  stepNumber: number;
  toolName: AgentToolName;
  argsRedactedJson: string;
  capabilityId: string;
  riskClass: AgentToolRiskClass;
  policyDecision: AgentPolicyDecisionKind;
  policyReason: string;
  status: 'executed' | 'blocked' | 'failed' | 'cancelled' | 'awaiting_approval';
  tabId: string | null;
  origin: string | null;
  navigationEpoch: number | null;
  durationMs: number;
  error: string | null;
  evidenceSummary: string;
  executedAt: number;
}

export interface AgentTaskEvent {
  eventId: string;
  taskId: string;
  state: AgentTaskState;
  message: string;
  timestamp: number;
}

export interface AgentProofReceipt {
  receiptId: string;
  taskId: string;
  profileId: string;
  objective: string;
  startedAt: number;
  endedAt: number;
  finalStatus: AgentTaskState;
  completedObjectives: string[];
  unresolvedObjectives: string[];
  websitesVisited: string[];
  actions: Array<{
    stepNumber: number;
    toolName: AgentToolName;
    status: AgentActionLog['status'];
    policyDecision: AgentPolicyDecisionKind;
    origin: string | null;
    evidenceSummary: string;
  }>;
  verificationResults: AgentVerificationResult[];
  sourceReferences: Array<{ title: string; url: string; excerpt: string }>;
  approvalRecords: Array<{
    approvalId: string;
    actionType: string;
    destinationOrigin: string;
    targetIdentity: string;
    payloadSha256: string;
    status: AgentApprovalRequest['status'];
  }>;
  recoveryAttempts: Array<{ stepNumber: number; reason: string; outcome: string }>;
  errors: string[];
  modelConfig: {
    provider: AiProviderId | 'deterministic';
    modelId: string | null;
    operatingMode: AiOperatingMode;
  };
}

export interface AgentExtractedDataItem {
  id: string;
  sourceUrl: string;
  sourceTitle: string;
  extractedText: string;
  attributes: Record<string, string>;
  collectedAt: number;
}

export interface AgentTaskRecord {
  taskId: string;
  profileId: string;
  workspaceId: string;
  workflowKind: AutopilotWorkflowKind;
  objective: string;
  state: AgentTaskState;
  stepCount: number;
  maxSteps: number;
  retryCount: number;
  currentTabId: string | null;
  currentUrl: string | null;
  currentActionLabel: string | null;
  statusMessage: string;
  resultSummary: string | null;
  extractedItems: AgentExtractedDataItem[];
  error: string | null;
  createdAt: number;
  startedAt: number | null;
  endedAt: number | null;
  updatedAt: number;
}

export interface AgentSettings {
  profileId: string;
  autopilotEnabled: boolean;
  defaultMaxSteps: number;
  defaultMaxDurationMs: number;
  defaultMaxRetries: number;
  requirePlanReviewForComplex: boolean;
  retentionDays: number;
  updatedAt: number;
}

export interface AgentSnapshot {
  profileId: string;
  workspaceId: string;
  isPrivateWindow: boolean;
  settings: AgentSettings;
  activeTask: AgentTaskRecord | null;
  activeEnvelope: AgentAuthorizationEnvelope | null;
  activePlan: AgentPlan | null;
  activeObservation: AgentPageObservation | null;
  pendingApproval: AgentApprovalRequest | null;
  actions: AgentActionLog[];
  events: AgentTaskEvent[];
  latestReceipt: AgentProofReceipt | null;
  taskHistory: AgentTaskRecord[];
}

export const AutopilotStartTaskSchema = z.object({
  objective: z.string().trim().min(2).max(2000),
  permittedOrigins: z.array(z.string().trim().min(1).max(256)).max(20).optional(),
  maxSteps: z.number().int().min(1).max(30).optional(),
  maxDurationMs: z.number().int().min(10_000).max(300_000).optional(),
  maxRetries: z.number().int().min(0).max(5).optional(),
  requirePlanReview: z.boolean().optional(),
  workflowKind: z
    .enum([
      'documentation_research',
      'internship_discovery',
      'product_comparison',
      'form_preparation',
      'dynamic_interaction',
      'general_task',
    ])
    .optional(),
  tabIds: z.array(z.string().min(1).max(64)).max(8).optional(),
  verificationPredicates: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        kind: z.enum([
          'url_contains',
          'url_origin_in',
          'title_contains',
          'text_present',
          'element_present',
          'min_sources_collected',
          'form_prepared_not_submitted',
          'approval_gate_triggered',
        ]),
        expected: z.string().min(1).max(500),
        required: z.boolean().default(true),
      })
    )
    .max(10)
    .optional(),
});

export const AutopilotTaskIdSchema = z.object({
  taskId: z.string().min(1).max(64),
});

export const AutopilotPlanDecisionSchema = z.object({
  taskId: z.string().min(1).max(64),
  approve: z.boolean(),
  revisedObjective: z.string().trim().min(2).max(2000).optional(),
  revisedSteps: z.array(z.string().trim().min(1).max(400)).min(1).max(16).optional(),
  additionalOrigins: z.array(z.string().trim().min(1).max(256)).max(10).optional(),
});

export const AutopilotApprovalDecisionSchema = z.object({
  taskId: z.string().min(1).max(64),
  approvalId: z.string().min(1).max(64),
  approve: z.boolean(),
});

export const AutopilotUpdateObjectiveSchema = z.object({
  taskId: z.string().min(1).max(64),
  objective: z.string().trim().min(2).max(2000),
  additionalOrigins: z.array(z.string().trim().min(1).max(256)).max(10).optional(),
});

export const AutopilotSettingsPatchSchema = z.object({
  autopilotEnabled: z.boolean().optional(),
  defaultMaxSteps: z.number().int().min(1).max(30).optional(),
  defaultMaxDurationMs: z.number().int().min(10_000).max(300_000).optional(),
  defaultMaxRetries: z.number().int().min(0).max(5).optional(),
  requirePlanReviewForComplex: z.boolean().optional(),
  retentionDays: z.number().int().min(0).max(3650).optional(),
});

export const AutopilotExportReceiptSchema = z.object({
  taskId: z.string().min(1).max(64),
  format: z.enum(['json', 'markdown']),
});

// ---- Phase 6: Verb Guard, Verb Trust, Verb Audit & Secure Updates ----

export const AgentCapabilityIdSchema = z.enum([
  'public_read',
  'account_read',
  'navigation',
  'tab_create',
  'tab_switch',
  'page_scroll',
  'safe_interact',
  'info_extract',
  'form_prep',
  'downloads',
  'file_upload',
  'external_submit',
]);
export type AgentCapabilityId = z.infer<typeof AgentCapabilityIdSchema>;

export const DataProvenanceSourceSchema = z.enum([
  'user_instruction',
  'public_web',
  'account_page',
  'user_file',
  'browser_metadata',
  'settings',
  'other_tab',
  'model_output',
]);
export type DataProvenanceSource = z.infer<typeof DataProvenanceSourceSchema>;

export const SiteAiAccessLevelSchema = z.enum(['scoped_agent', 'read_only', 'ai_disabled']);
export type SiteAiAccessLevel = z.infer<typeof SiteAiAccessLevelSchema>;

export interface SiteAiPolicyRule {
  profileId: string;
  origin: string;
  accessLevel: SiteAiAccessLevel;
  grantAccountAccess: boolean;
  allowFormPrep: boolean;
  note: string;
  updatedAt: number;
}

export const SecurityEventCategorySchema = z.enum([
  'policy_deny',
  'origin_violation',
  'malformed_proposal',
  'suspicious_navigation',
  'stale_ref',
  'approval_replay',
  'approval_tamper',
  'profile_mismatch',
  'sensitive_field',
  'loop_limit',
  'worker_failure',
  'lockdown',
  'safe_mode',
  'data_flow_block',
  'toctou_block',
  'consequential_gate',
]);
export type SecurityEventCategory = z.infer<typeof SecurityEventCategorySchema>;

export const SecuritySeveritySchema = z.enum(['info', 'low', 'medium', 'high', 'critical']);
export type SecuritySeverity = z.infer<typeof SecuritySeveritySchema>;

export interface SecurityAuditEvent {
  eventId: string;
  profileId: string;
  taskId: string | null;
  category: SecurityEventCategory;
  severity: SecuritySeverity;
  origin: string | null;
  actionCategory: string;
  policyDecision: string;
  reason: string;
  verificationResult: string | null;
  approvalStatus: string | null;
  automatedResponse: string | null;
  createdAt: number;
}

export interface SignedReleaseManifest {
  version: string;
  versionCode: number;
  platform: 'darwin-x64' | 'darwin-arm64' | 'win32-x64' | 'linux-x64';
  publishedAt: string;
  minAllowedVersionCode: number;
  artifactName: string;
  artifactSha256: string;
  artifactSizeBytes: number;
  releaseUrl: string;
  notes: string;
  signatureBase64: string;
}

export interface ManifestVerifyResult {
  valid: boolean;
  reason: string;
  version?: string;
  versionCode?: number;
  isDowngrade?: boolean;
  signatureVerified?: boolean;
  checksumFormatValid?: boolean;
}

export interface SecurityGuardState {
  safeMode: boolean;
  lockdownActive: boolean;
  lockdownReason: string | null;
  lockdownAt: number | null;
  sentinelStatus: 'nominal' | 'elevated' | 'locked_down';
  consecutiveDenials: number;
  revokedCapabilities: AgentCapabilityId[];
}

export interface SecurityGuardSnapshot {
  profileId: string;
  guardState: SecurityGuardState;
  sitePolicies: SiteAiPolicyRule[];
  auditEvents: SecurityAuditEvent[];
  capabilityDescriptors: Array<{
    id: AgentCapabilityId;
    label: string;
    risk: 'low' | 'medium' | 'high' | 'critical';
    enabledInTask: boolean;
    revoked: boolean;
  }>;
  dependencyAuditSummary: {
    auditedAt: string;
    prodAdvisoriesCritical: number;
    prodAdvisoriesHigh: number;
    note: string;
  };
  manifestCheckSample: ManifestVerifyResult;
}

export const GuardSetSitePolicySchema = z.object({
  origin: z.string().trim().min(1).max(256),
  accessLevel: SiteAiAccessLevelSchema,
  grantAccountAccess: z.boolean().default(false),
  allowFormPrep: z.boolean().default(false),
  note: z.string().max(240).default(''),
});

export const GuardDeleteSitePolicySchema = z.object({
  origin: z.string().trim().min(1).max(256),
});

export const GuardRevokeCapabilitySchema = z.object({
  capabilityId: AgentCapabilityIdSchema,
  revoked: z.boolean(),
});

export const GuardToggleSafeModeSchema = z.object({
  enabled: z.boolean(),
});

export const GuardLockdownSchema = z.object({
  reason: z.string().trim().max(300).optional(),
});

export const GuardAuditQuerySchema = z.object({
  query: z.string().max(120).optional(),
  severity: SecuritySeveritySchema.optional(),
  category: SecurityEventCategorySchema.optional(),
  taskId: z.string().max(64).optional(),
  daysBack: z.number().int().min(1).max(365).optional(),
  limit: z.number().int().min(1).max(500).default(150),
});

export const GuardExportAuditSchema = z.object({
  format: z.enum(['json', 'markdown']),
  limit: z.number().int().min(1).max(1000).default(250),
});

export const GuardVerifyManifestSchema = z.object({
  manifestJson: z.string().min(2).max(20_000),
  publicKeyPem: z.string().min(20).max(4000),
  currentVersionCode: z.number().int().min(1).default(600),
  expectedPlatform: z.enum(['darwin-x64', 'darwin-arm64', 'win32-x64', 'linux-x64']).default('darwin-x64'),
  actualArtifactSha256: z.string().max(64).optional(),
});

// ============================================================================
// Phase 7 — Local Conversational Voice, Dictation, Voice Notes & Read Aloud
// ============================================================================

export type VoiceLanguage = 'auto' | 'en' | 'hi' | 'mr';
export type VoiceResolvedLanguage = 'en' | 'hi' | 'mr';

export type VoiceSessionMode =
  | 'conversation'
  | 'push_to_talk'
  | 'dictation'
  | 'notes'
  | 'read_aloud';

export type VoiceSessionState =
  | 'idle'
  | 'initializing'
  | 'requesting_permission'
  | 'connecting_engine'
  | 'listening'
  | 'detecting_speech'
  | 'transcribing'
  | 'processing'
  | 'waiting_response'
  | 'speaking'
  | 'interrupted'
  | 'paused'
  | 'muted'
  | 'error'
  | 'ending'
  | 'ended';

export type VoiceConversationMode = 'turn_based' | 'full_duplex_experimental';

export interface VoiceSettings {
  enabled: boolean;
  setupCompleted: boolean;
  setupSkipped: boolean;
  language: VoiceLanguage;
  recognitionModelId: string;
  synthesisVoice: string | null;
  speechRate: number;
  outputVolume: number;
  inputDeviceId: string | null;
  outputDeviceId: string | null;
  conversationMode: VoiceConversationMode;
  bargeInEnabled: boolean;
  sensitivity: number;
  partialTranscripts: boolean;
  autoSpeakResponses: boolean;
  autopilotSpokenUpdates: boolean;
  persistTranscripts: boolean;
  transcriptRetentionDays: number;
  retainNoteAudioDefault: boolean;
  saveDictationHistory: boolean;
}

export interface VoiceModelManifestEntry {
  id: string;
  name: string;
  fileName: string;
  url: string;
  sizeBytes: number;
  sha256: string;
  languages: VoiceResolvedLanguage[];
  description: string;
  license: 'MIT';
  licenseUrl: string;
  runtime: 'whisper.cpp';
  quantization: string;
  recommendedRamMb: number;
  speedClass: 'fastest' | 'balanced' | 'highest_local_accuracy';
  qualityClass: 'basic' | 'good' | 'best_local';
  sourceAttribution: string;
}

export interface InstalledVoiceModelRecord {
  id: string;
  profileId: string;
  modelId: string;
  filePath: string;
  sizeBytes: number;
  sha256: string;
  installedAt: number;
  verifiedAt: number;
}

export interface VoiceModelDownloadState {
  modelId: string;
  status:
    | 'idle'
    | 'queued'
    | 'downloading'
    | 'verifying'
    | 'installed'
    | 'cancelling'
    | 'cancelled'
    | 'error';
  bytesDownloaded: number;
  totalBytes: number;
  speedBps: number;
  etaSeconds: number | null;
  error: string | null;
  updatedAt: number;
}

export interface VoiceLanguageSupport {
  language: VoiceResolvedLanguage;
  label: string;
  recognitionSupported: boolean;
  recognitionVerifiedOnHost: boolean;
  synthesisSupported: boolean;
  synthesisVerifiedOnHost: boolean;
  synthesisVoice: string | null;
  note: string;
}

export interface VoiceDiagnostics {
  platform: string;
  architecture: string;
  sttProvider: 'whisper.cpp';
  sttBinaryAvailable: boolean;
  sttBinaryDetail: string;
  ttsProvider: 'macos_say' | 'unsupported';
  ttsAvailable: boolean;
  ttsDetail: string;
  selectedModelId: string;
  selectedModelInstalled: boolean;
  selectedModelVerified: boolean;
  cpuOnlyForced: boolean;
  languages: VoiceLanguageSupport[];
  privacyNote: string;
  limitations: string[];
}

export interface VoiceTurnRecord {
  id: string;
  sessionId: string;
  profileId: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  language: VoiceResolvedLanguage;
  status: 'partial' | 'final' | 'interrupted' | 'error';
  routeKind?: VoiceRouteKind;
  routeLabel?: string;
  latencyMs?: number;
  createdAt: number;
}

export interface VoiceSessionRecord {
  id: string;
  profileId: string;
  mode: VoiceSessionMode;
  language: VoiceLanguage;
  state: VoiceSessionState;
  startedAt: number;
  endedAt: number | null;
  turnCount: number;
  error: string | null;
}

export interface VoiceNoteRecord {
  id: string;
  profileId: string;
  title: string;
  transcript: string;
  language: VoiceResolvedLanguage;
  durationMs: number;
  tags: string[];
  audioSaved: boolean;
  audioAvailable: boolean;
  sourceUrl: string | null;
  createdAt: number;
  updatedAt: number;
}

export type VoiceRouteKind =
  | 'browser_command'
  | 'navigate'
  | 'search'
  | 'assistant_qa'
  | 'autopilot_start'
  | 'autopilot_pause'
  | 'autopilot_resume'
  | 'autopilot_cancel'
  | 'autopilot_progress'
  | 'autopilot_revise'
  | 'read_aloud'
  | 'notes_start'
  | 'session_stop'
  | 'session_mute'
  | 'session_pause'
  | 'session_resume'
  | 'dictation'
  | 'clarify'
  | 'blocked_consequential'
  | 'unsupported';

export type VoiceEvent =
  | { type: 'snapshot'; snapshot: VoiceSnapshot }
  | {
      type: 'state';
      sessionId: string | null;
      state: VoiceSessionState;
      mode: VoiceSessionMode | null;
      error?: string;
    }
  | {
      type: 'transcript';
      sessionId: string;
      turnId: string;
      role: 'user';
      text: string;
      isFinal: boolean;
      language: VoiceResolvedLanguage;
    }
  | {
      type: 'assistant-text';
      sessionId: string;
      turnId: string;
      conversationId?: string;
      messageId?: string;
      text: string;
      delta?: string;
      isFinal: boolean;
      routeKind?: VoiceRouteKind;
    }
  | {
      type: 'speech-chunk';
      sessionId: string;
      requestId: string;
      segmentId: string;
      sequence: number;
      isLast: boolean;
      text: string;
      language: VoiceResolvedLanguage;
      audioBase64: string | null;
      mimeType: 'audio/wav' | null;
      sampleRate: number;
      textOnlyFallbackReason: string | null;
    }
  | {
      type: 'speech-stop';
      reason: 'interrupted' | 'guard' | 'ended' | 'muted' | 'paused';
      sessionId: string | null;
    }
  | {
      type: 'level';
      sessionId: string;
      rms: number;
      peak: number;
    }
  | {
      type: 'autopilot-status';
      text: string;
      taskId: string | null;
      state: string | null;
    }
  | {
      type: 'error';
      sessionId: string | null;
      code: string;
      message: string;
      recoverable: boolean;
    };

export interface VoiceSnapshot {
  profileId: string;
  isPrivateWindow: boolean;
  voiceAllowedInWindow: boolean;
  safeMode: boolean;
  lockdownActive: boolean;
  session: VoiceSessionRecord | null;
  sessionId: string | null;
  mode: VoiceSessionMode | null;
  state: VoiceSessionState;
  isMuted: boolean;
  isListening: boolean;
  isSpeaking: boolean;
  pushToTalkHeld: boolean;
  partialTranscript: string;
  finalTranscript: string;
  lastAssistantText: string;
  activeRouteKind: VoiceRouteKind | null;
  turns: VoiceTurnRecord[];
  notes: VoiceNoteRecord[];
  settings: VoiceSettings;
  installedModels: InstalledVoiceModelRecord[];
  modelCatalog: VoiceModelManifestEntry[];
  downloads: VoiceModelDownloadState[];
  diagnostics: VoiceDiagnostics;
  error: string | null;
  activeAutopilotTaskId: string | null;
}

export interface VoiceAudioChunkPayload {
  sessionId: string;
  sequence: number;
  sampleRate: 16000;
  pcmBase64: string;
}

export const VoiceLanguageSchema = z.enum(['auto', 'en', 'hi', 'mr']);
export const VoiceResolvedLanguageSchema = z.enum(['en', 'hi', 'mr']);
export const VoiceSessionModeSchema = z.enum([
  'conversation',
  'push_to_talk',
  'dictation',
  'notes',
  'read_aloud',
]);

export const VoiceStartSessionSchema = z.object({
  mode: VoiceSessionModeSchema,
  language: VoiceLanguageSchema.optional(),
  trigger: z.enum(['ui', 'shortcut', 'push_to_talk']).default('ui'),
});

export const VoiceSessionIdSchema = z.object({
  sessionId: z.string().min(1).max(64),
});

export const VoiceReportPermissionSchema = z.object({
  sessionId: z.string().min(1).max(64),
  granted: z.boolean(),
  error: z.string().max(500).optional(),
});

export const VoiceAudioChunkSchema = z.object({
  sessionId: z.string().min(1).max(64),
  sequence: z.number().int().min(0).max(1_000_000_000),
  sampleRate: z.literal(16000),
  pcmBase64: z.string().min(1).max(500_000),
});

export const VoiceTextInputSchema = z.object({
  sessionId: z.string().min(1).max(64).optional(),
  text: z.string().trim().min(1).max(4000),
  language: VoiceLanguageSchema.optional(),
  submit: z.boolean().default(true),
});

export const VoiceReadAloudSchema = z.object({
  text: z.string().trim().min(1).max(30000).optional(),
  source: z.enum(['selection', 'article', 'text']).default('text'),
  language: VoiceLanguageSchema.optional(),
  voice: z.string().trim().min(1).max(80).optional(),
  rate: z.number().int().min(100).max(320).optional(),
});

export const VoiceInterruptSchema = z.object({
  sessionId: z.string().min(1).max(64).nullable().optional(),
  reason: z.enum(['user_interrupt', 'stop_command', 'ui']).default('user_interrupt'),
});

export const VoiceMuteSchema = z.object({
  muted: z.boolean(),
});

export const VoicePushToTalkSchema = z.object({
  held: z.boolean(),
});

export const VoiceSettingsPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    setupCompleted: z.boolean().optional(),
    setupSkipped: z.boolean().optional(),
    language: VoiceLanguageSchema.optional(),
    recognitionModelId: z.string().min(1).max(80).optional(),
    synthesisVoice: z.string().trim().min(1).max(80).nullable().optional(),
    speechRate: z.number().int().min(100).max(320).optional(),
    outputVolume: z.number().min(0).max(1).optional(),
    inputDeviceId: z.string().max(200).nullable().optional(),
    outputDeviceId: z.string().max(200).nullable().optional(),
    conversationMode: z.enum(['turn_based', 'full_duplex_experimental']).optional(),
    bargeInEnabled: z.boolean().optional(),
    sensitivity: z.number().min(0).max(1).optional(),
    partialTranscripts: z.boolean().optional(),
    autoSpeakResponses: z.boolean().optional(),
    autopilotSpokenUpdates: z.boolean().optional(),
    persistTranscripts: z.boolean().optional(),
    transcriptRetentionDays: z.number().int().min(0).max(3650).optional(),
    retainNoteAudioDefault: z.boolean().optional(),
    saveDictationHistory: z.boolean().optional(),
  })
  .strict();

export const VoiceNoteCreateSchema = z.object({
  title: z.string().trim().max(160).optional(),
  transcript: z.string().trim().min(1).max(100000),
  language: VoiceResolvedLanguageSchema.default('en'),
  durationMs: z.number().int().min(0).max(3_600_000).default(0),
  tags: z.array(z.string().trim().min(1).max(32)).max(20).optional(),
  sourceUrl: z.string().max(2048).nullable().optional(),
});

export const VoiceNotePatchSchema = z
  .object({
    noteId: z.string().min(1).max(64),
    title: z.string().trim().min(1).max(160).optional(),
    transcript: z.string().trim().min(1).max(100000).optional(),
    tags: z.array(z.string().trim().min(1).max(32)).max(20).optional(),
  })
  .strict();

export const VoiceNoteIdSchema = z.object({
  noteId: z.string().min(1).max(64),
});

export const VoiceNoteListSchema = z.object({
  query: z.string().trim().max(200).optional(),
  tag: z.string().trim().max(32).optional(),
  limit: z.number().int().min(1).max(200).default(100),
});

export const VoiceNoteExportSchema = z.object({
  noteId: z.string().min(1).max(64),
  format: z.enum(['markdown', 'text']).default('markdown'),
});

export const VoiceNotesStopRecordingSchema = z.object({
  sessionId: z.string().min(1).max(64),
  title: z.string().trim().max(160).optional(),
  saveAudio: z.boolean().default(false),
  tags: z.array(z.string().trim().min(1).max(32)).max(20).optional(),
});

export const VoiceDictationStopSchema = z.object({
  sessionId: z.string().min(1).max(64),
  save: z.boolean().default(false),
});

export const VoiceModelIdSchema = z.object({
  modelId: z.string().min(1).max(80),
});

export const VoiceDownloadModelSchema = z.object({
  modelId: z.string().min(1).max(80),
});

export const VoiceDeleteModelSchema = z.object({
  modelId: z.string().min(1).max(80),
});

export const VoiceClearHistorySchema = z.object({
  includeNotes: z.boolean().default(false),
});

export const VoiceNoteTagsSchema = z.object({
  noteId: z.string().min(1).max(64),
  tags: z.array(z.string().trim().min(1).max(32)).max(20),
});

export const VoicePlaybackDoneSchema = z
  .object({
    sessionId: z.string().min(1).max(64).optional(),
    requestId: z.string().min(1).max(80).optional(),
  })
  .strict();

// Voice engine route result (shared for tests and preload diagnostics).
export interface VoiceRouteDecision {
  kind: VoiceRouteKind;
  confidence: number;
  label: string;
  spokenReply: string;
  payload: {
    commandText?: string;
    query?: string;
    objective?: string;
    workflowKind?: AutopilotWorkflowKind;
    assistantTaskMode?: IntelligenceTaskMode;
    attachCurrentPage?: boolean;
    clarification?: string;
    reason?: string;
    consequentialCategory?: string;
    normalizedUrl?: string;
  };
}

export const VoiceNoteTagsSchemaAlias = VoiceNoteTagsSchema;
