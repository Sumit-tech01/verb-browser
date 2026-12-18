import { contextBridge, ipcRenderer } from 'electron';
import type {
  ActivePanelId,
  AgentCapabilityId,
  AgentSettings,
  AgentSnapshot,
  AgentVerificationPredicate,
  AiOperatingMode,
  AiProviderId,
  AssistantLanguage,
  AssistantPreferences,
  AssistantSnapshot,
  AssistantStreamEvent,
  AutopilotWorkflowKind,
  BookmarkImportPreview,
  BookmarkItem,
  BookmarkFolder,
  BrowserWindowState,
  ContextSourceType,
  ConversationMessageRecord,
  ExplainDepth,
  HomepageShortcut,
  HistoryEntry,
  IntelligenceTaskMode,
  ManifestVerifyResult,
  ModelDownloadState,
  ProfileRecord,
  ReaderArticle,
  ReaderSettings,
  SearchEngineId,
  SecurityAuditEvent,
  SecurityEventCategory,
  SecurityGuardSnapshot,
  SecuritySeverity,
  SiteAiAccessLevel,
  SitePermissionRecord,
  SummaryLength,
  TabGroupColor,
  TabLayoutMode,
  ThemeMode,
  PrivacySettings,
  VerbLensAction,
  VerbPulseSnapshot,
  VoiceAudioChunkPayload,
  VoiceEvent,
  VoiceLanguage,
  VoiceNoteRecord,
  VoiceResolvedLanguage,
  VoiceSessionMode,
  VoiceSessionState,
  VoiceSettings,
  VoiceSnapshot,
  WorkspaceRecord,
  WriteTone,
} from '@verb/shared-types';

export interface VerbBrowserAPI {
  getState: () => Promise<BrowserWindowState>;
  createTab: (options?: {
    url?: string;
    isPrivate?: boolean;
    pinned?: boolean;
    groupId?: string | null;
    activate?: boolean;
  }) => Promise<{ tabId: string }>;
  switchTab: (tabId: string) => Promise<{ ok: boolean }>;
  closeTab: (tabId: string) => Promise<{ ok: boolean }>;
  duplicateTab: (tabId: string) => Promise<{ tabId: string | null }>;
  reopenClosedTab: () => Promise<{ tabId: string | null }>;
  togglePinTab: (tabId: string) => Promise<{ ok: boolean }>;
  reorderTab: (tabId: string, targetIndex: number) => Promise<{ ok: boolean }>;
  createGroup: (title: string, color: TabGroupColor, tabId?: string) => Promise<{ ok: boolean }>;
  assignGroup: (tabId: string, groupId: string | null) => Promise<{ ok: boolean }>;
  toggleGroupCollapse: (groupId: string) => Promise<{ ok: boolean }>;
  submitIntent: (
    input: string,
    tabId?: string,
    mode?: 'auto' | 'navigate' | 'search' | 'ask' | 'act'
  ) => Promise<{ kind: string; message?: string; openPanel?: ActivePanelId; openSidebar?: boolean }>;
  goBack: () => Promise<{ ok: boolean }>;
  goForward: () => Promise<{ ok: boolean }>;
  reload: () => Promise<{ ok: boolean }>;
  stopLoading: () => Promise<{ ok: boolean }>;
  setZoom: (direction: 'in' | 'out' | 'reset') => Promise<{ zoomFactor: number }>;
  findInPage: (query: string, forward?: boolean, findNext?: boolean) => Promise<{ ok: boolean }>;
  closeFind: () => Promise<{ ok: boolean }>;
  resolvePermission: (promptId: string, allow: boolean) => Promise<{ ok: boolean }>;
  updateSettings: (patch: {
    theme?: ThemeMode;
    tabLayout?: TabLayoutMode;
    searchEngine?: SearchEngineId;
    reducedMotion?: boolean;
    showBookmarksBar?: boolean;
    shortcuts?: HomepageShortcut[];
    reader?: Partial<ReaderSettings>;
    privacy?: Partial<PrivacySettings>;
  }) => Promise<{ ok: boolean }>;
  setLayoutInsets: (insets: {
    topOffset: number;
    leftOffset: number;
    rightOffset: number;
    modalOpen: boolean;
  }) => Promise<{ ok: boolean }>;
  openPrivateWindow: () => Promise<{ windowId: number }>;
  toggleFullscreen: () => Promise<{ ok: boolean }>;

  // Phase 2: Session Recovery
  restoreSession: () => Promise<{ restored: boolean }>;
  dismissRecovery: () => Promise<{ ok: boolean }>;

  // Phase 2: History
  queryHistory: (filter?: {
    search?: string;
    domain?: string;
    startTime?: number;
    endTime?: number;
    limit?: number;
  }) => Promise<HistoryEntry[]>;
  deleteHistoryIds: (ids: string[]) => Promise<{ deleted: number }>;
  deleteHistoryRange: (startTime: number, endTime: number) => Promise<{ deleted: number }>;
  clearHistory: () => Promise<{ deleted: number }>;
  exportHistory: () => Promise<{ saved: boolean; filePath?: string }>;

  // Phase 2: Bookmarks
  createBookmark: (input: {
    title: string;
    url: string;
    folderId?: string | null;
    faviconUrl?: string | null;
  }) => Promise<{ bookmark: BookmarkItem; isDuplicate: boolean }>;
  updateBookmark: (input: {
    id: string;
    title?: string;
    url?: string;
    folderId?: string | null;
    position?: number;
  }) => Promise<{ updated: BookmarkItem | null }>;
  deleteBookmark: (id: string) => Promise<{ deleted: boolean }>;
  createBookmarkFolder: (
    title: string,
    parentId?: string | null
  ) => Promise<{ folder: BookmarkFolder }>;
  deleteBookmarkFolder: (id: string) => Promise<{ deleted: boolean }>;
  previewBookmarkImport: (html: string) => Promise<BookmarkImportPreview>;
  importBookmarksHtml: (
    html: string,
    skipDuplicates?: boolean
  ) => Promise<{ importedCount: number; skippedDuplicates: number; rejectedUnsafeCount: number }>;
  exportBookmarksHtml: () => Promise<{ saved: boolean; filePath?: string }>;
  exportBookmarksJson: () => Promise<{ saved: boolean; filePath?: string }>;

  // Phase 2: Downloads
  downloadAction: (
    id: string,
    action: 'pause' | 'resume' | 'cancel' | 'retry' | 'open' | 'reveal' | 'remove'
  ) => Promise<{ ok: boolean; reason?: string }>;
  pickDownloadDirectory: () => Promise<{ selected: boolean; directory?: string }>;

  // Phase 2: Profiles
  createProfile: (input: {
    name: string;
    color: string;
    icon: string;
  }) => Promise<{ profile: ProfileRecord }>;
  updateProfile: (input: {
    id: string;
    name?: string;
    color?: string;
    icon?: string;
  }) => Promise<{ profile: ProfileRecord | null }>;
  switchProfile: (profileId: string) => Promise<{ ok: boolean; reason?: string }>;
  openProfileWindow: (profileId: string) => Promise<{ windowId: number }>;
  deleteProfile: (profileId: string) => Promise<{ deleted: boolean; reason?: string }>;
  clearProfileData: (profileId: string) => Promise<{ ok: boolean }>;

  // Phase 2: Workspaces
  createWorkspace: (input: {
    name: string;
    color: string;
    icon: string;
  }) => Promise<{ workspace: WorkspaceRecord }>;
  updateWorkspace: (input: {
    id: string;
    name?: string;
    color?: string;
    icon?: string;
  }) => Promise<{ workspace: WorkspaceRecord | null }>;
  switchWorkspace: (workspaceId: string) => Promise<{ ok: boolean; reason?: string }>;
  duplicateWorkspace: (workspaceId: string) => Promise<{ workspace: WorkspaceRecord | null }>;
  deleteWorkspace: (workspaceId: string) => Promise<{ deleted: boolean; reason?: string }>;
  moveTabToWorkspace: (tabId: string, targetWorkspaceId: string) => Promise<{ moved: boolean }>;

  // Phase 2: Split View
  openSplitView: (options?: { rightTabId?: string; rightUrl?: string }) => Promise<{ ok: boolean }>;
  closeSplitView: () => Promise<{ ok: boolean }>;
  swapSplitPanes: () => Promise<{ ok: boolean }>;
  setSplitRatio: (ratio: number) => Promise<{ ok: boolean }>;
  focusSplitPane: (pane: 'left' | 'right') => Promise<{ ok: boolean }>;
  assignSplitTab: (pane: 'left' | 'right', tabId: string) => Promise<{ ok: boolean }>;

  // Phase 2: Reader Mode
  openReaderMode: () => Promise<ReaderArticle>;
  closeReaderMode: () => Promise<{ ok: boolean }>;
  saveReaderScroll: (url: string, scrollRatio: number) => Promise<{ ok: boolean }>;

  // Phase 2: Privacy Center
  getPrivacyStorageSummary: () => Promise<{
    origins: Array<{ origin: string; cookieCount: number }>;
    permissions: SitePermissionRecord[];
  }>;
  clearOriginStorage: (origin: string) => Promise<{ ok: boolean }>;
  revokeSitePermission: (origin: string, permission: string) => Promise<{ ok: boolean }>;

  // Phase 3: Verb Pulse & Local AI Runtime
  getPulseSnapshot: () => Promise<VerbPulseSnapshot>;
  refreshPulseHardware: () => Promise<VerbPulseSnapshot>;
  updateAiSettings: (patch: {
    aiEnabled?: boolean;
    setupCompleted?: boolean;
    setupSkipped?: boolean;
    selectedProvider?: AiProviderId;
    selectedModelId?: string | null;
    operatingMode?: AiOperatingMode;
    customContextLength?: number | null;
    customMaxOutputTokens?: number | null;
    customCpuThreads?: number | null;
    enableThinking?: boolean;
  }) => Promise<VerbPulseSnapshot>;
  startModelDownload: (modelId: string) => Promise<{
    download: ModelDownloadState;
    snapshot: VerbPulseSnapshot;
  }>;
  controlModelDownload: (
    downloadId: string,
    action: 'pause' | 'resume' | 'cancel' | 'retry' | 'dismiss'
  ) => Promise<{ ok: boolean; snapshot: VerbPulseSnapshot }>;
  loadAiModel: (
    modelId: string,
    provider?: AiProviderId
  ) => Promise<{ loadMs: number; snapshot: VerbPulseSnapshot }>;
  unloadAiModel: () => Promise<VerbPulseSnapshot>;
  deleteAiModel: (modelId: string) => Promise<{ deleted: boolean; snapshot: VerbPulseSnapshot }>;
  startDiagnosticPrompt: (input: {
    prompt: string;
    modelId?: string;
    provider?: AiProviderId;
    structuredMode?: 'text' | 'intent' | 'summary' | 'extraction' | 'action_proposal' | 'task_plan';
  }) => Promise<{ requestId: string }>;
  cancelDiagnosticPrompt: (requestId: string) => Promise<{ ok: boolean }>;

  // Phase 4: Verb Intelligence & Context Engine
  getAssistantSnapshot: () => Promise<AssistantSnapshot>;
  updateAssistantPrefs: (
    patch: Partial<Omit<AssistantPreferences, 'profileId' | 'updatedAt'>>
  ) => Promise<AssistantSnapshot>;
  createAssistantConversation: (opts?: {
    title?: string;
    isEphemeral?: boolean;
    taskMode?: IntelligenceTaskMode;
  }) => Promise<AssistantSnapshot>;
  selectAssistantConversation: (conversationId: string) => Promise<AssistantSnapshot>;
  renameAssistantConversation: (
    conversationId: string,
    title: string
  ) => Promise<AssistantSnapshot>;
  deleteAssistantConversation: (conversationId: string) => Promise<AssistantSnapshot>;
  clearAssistantConversations: () => Promise<AssistantSnapshot>;
  exportAssistantConversation: (
    conversationId: string
  ) => Promise<{ saved: boolean; path?: string }>;
  sendAssistantMessage: (input: {
    conversationId?: string;
    prompt: string;
    taskMode: IntelligenceTaskMode;
    explainDepth?: ExplainDepth;
    summaryLength?: SummaryLength;
    targetLanguage?: AssistantLanguage;
    writeTone?: WriteTone;
    studyKind?: 'notes' | 'quiz' | 'flashcards';
    writeKind?: 'email' | 'message' | 'note' | 'cover_letter' | 'summary' | 'report' | 'rewrite';
    compareCriteria?: string;
    editMessageId?: string;
  }) => Promise<ConversationMessageRecord>;
  stopAssistantRequest: (requestId?: string) => Promise<AssistantSnapshot>;
  regenerateAssistantResponse: (conversationId: string) => Promise<ConversationMessageRecord>;
  attachAssistantTabs: (input: {
    conversationId?: string;
    tabIds: string[];
    sourceType?: ContextSourceType;
  }) => Promise<{ snapshot: AssistantSnapshot; result: { conversationId: string; attachedIds: string[]; skippedPrivateOrForbidden: number } }>;
  attachActiveSelectionToAssistant: () => Promise<ConversationMessageRecord>;
  removeAssistantSource: (sourceId: string) => Promise<AssistantSnapshot>;
  clearAssistantSources: () => Promise<AssistantSnapshot>;
  refreshAssistantSources: () => Promise<AssistantSnapshot>;
  invokeVerbLens: (input: {
    action: Exclude<VerbLensAction, 'copy'>;
    selectedText: string;
    tabId?: string;
    targetLanguage?: AssistantLanguage;
  }) => Promise<ConversationMessageRecord>;

  // Phase 5: Verb Autopilot
  getAutopilotSnapshot: () => Promise<AgentSnapshot>;
  updateAutopilotSettings: (
    patch: Partial<Omit<AgentSettings, 'profileId' | 'updatedAt'>>
  ) => Promise<AgentSnapshot>;
  startAutopilotTask: (input: {
    objective: string;
    permittedOrigins?: string[];
    maxSteps?: number;
    maxDurationMs?: number;
    maxRetries?: number;
    requirePlanReview?: boolean;
    workflowKind?: AutopilotWorkflowKind;
    tabIds?: string[];
    verificationPredicates?: AgentVerificationPredicate[];
  }) => Promise<AgentSnapshot>;
  reviewAutopilotPlan: (decision: {
    taskId: string;
    approve: boolean;
    revisedObjective?: string;
    revisedSteps?: string[];
    additionalOrigins?: string[];
  }) => Promise<AgentSnapshot>;
  resolveAutopilotApproval: (input: {
    taskId: string;
    approvalId: string;
    approve: boolean;
  }) => Promise<AgentSnapshot>;
  pauseAutopilotTask: (taskId: string) => Promise<AgentSnapshot>;
  resumeAutopilotTask: (taskId: string) => Promise<AgentSnapshot>;
  cancelAutopilotTask: (taskId: string) => Promise<AgentSnapshot>;
  takeoverAutopilotManual: (taskId: string) => Promise<AgentSnapshot>;
  updateAutopilotObjective: (input: {
    taskId: string;
    objective: string;
    additionalOrigins?: string[];
  }) => Promise<AgentSnapshot>;
  exportAutopilotReceipt: (
    taskId: string,
    format: 'json' | 'markdown'
  ) => Promise<{ saved: boolean; path?: string }>;
  deleteAutopilotTask: (taskId: string) => Promise<AgentSnapshot>;
  clearAutopilotHistory: () => Promise<AgentSnapshot>;

  // Phase 6: Verb Guard, Verb Trust, Verb Audit, Safe Mode & Manifest Verification
  getSecurityGuardSnapshot: () => Promise<SecurityGuardSnapshot>;
  setSiteAiPolicy: (input: {
    origin: string;
    accessLevel: SiteAiAccessLevel;
    grantAccountAccess?: boolean;
    allowFormPrep?: boolean;
    note?: string;
  }) => Promise<SecurityGuardSnapshot>;
  deleteSiteAiPolicy: (origin: string) => Promise<SecurityGuardSnapshot>;
  setCapabilityRevoked: (
    capabilityId: AgentCapabilityId,
    revoked: boolean
  ) => Promise<SecurityGuardSnapshot>;
  toggleSafeMode: (enabled: boolean) => Promise<SecurityGuardSnapshot>;
  triggerEmergencyLockdown: (reason?: string) => Promise<SecurityGuardSnapshot>;
  clearEmergencyLockdown: () => Promise<SecurityGuardSnapshot>;
  querySecurityAuditEvents: (filter?: {
    query?: string;
    severity?: SecuritySeverity;
    category?: SecurityEventCategory;
    taskId?: string;
    daysBack?: number;
    limit?: number;
  }) => Promise<SecurityAuditEvent[]>;
  exportSecurityAuditLog: (
    format: 'json' | 'markdown',
    limit?: number
  ) => Promise<{ saved: boolean; path?: string }>;
  clearSecurityAuditLog: () => Promise<{ deleted: number }>;
  verifyReleaseManifest: (input: {
    manifestJson: string;
    publicKeyPem: string;
    currentVersionCode?: number;
    expectedPlatform?: 'darwin-x64' | 'darwin-arm64' | 'win32-x64' | 'linux-x64';
    actualArtifactSha256?: string;
  }) => Promise<ManifestVerifyResult>;

  // Phase 7: Local Voice, Dictation, Notes & Read Aloud
  getVoiceSnapshot: () => Promise<VoiceSnapshot>;
  updateVoiceSettings: (patch: Partial<VoiceSettings>) => Promise<VoiceSnapshot>;
  startVoiceSession: (input: {
    mode: VoiceSessionMode;
    language?: VoiceLanguage;
    trigger?: 'ui' | 'shortcut' | 'push_to_talk';
  }) => Promise<VoiceSnapshot>;
  reportVoicePermission: (input: {
    sessionId: string;
    granted: boolean;
    error?: string;
  }) => Promise<VoiceSnapshot>;
  sendVoiceAudioChunk: (input: VoiceAudioChunkPayload) => Promise<{
    accepted: boolean;
    state: VoiceSessionState;
  }>;
  stopVoiceSession: (sessionId: string) => Promise<VoiceSnapshot>;
  interruptVoice: (input?: {
    sessionId?: string | null;
    reason?: 'user_interrupt' | 'stop_command' | 'ui';
  }) => Promise<VoiceSnapshot>;
  setVoiceMuted: (muted: boolean) => Promise<VoiceSnapshot>;
  setVoicePushToTalk: (held: boolean) => Promise<VoiceSnapshot>;
  sendVoiceText: (input: {
    sessionId?: string;
    text: string;
    language?: VoiceLanguage;
    submit?: boolean;
  }) => Promise<VoiceSnapshot>;
  readAloudVoice: (input: {
    text?: string;
    source?: 'selection' | 'article' | 'text';
    language?: VoiceLanguage;
    voice?: string;
    rate?: number;
  }) => Promise<VoiceSnapshot>;
  notifyVoicePlaybackDone: (input: {
    sessionId?: string;
    requestId?: string;
  }) => Promise<VoiceSnapshot>;
  stopVoiceNotesRecording: (input: {
    sessionId: string;
    title?: string;
    saveAudio?: boolean;
    tags?: string[];
  }) => Promise<{ note: VoiceNoteRecord | null; text: string; snapshot: VoiceSnapshot }>;
  stopVoiceDictation: (input: {
    sessionId: string;
    save?: boolean;
  }) => Promise<{ text: string; note: VoiceNoteRecord | null; snapshot: VoiceSnapshot }>;
  listVoiceNotes: (filter?: {
    query?: string;
    tag?: string;
    limit?: number;
  }) => Promise<VoiceNoteRecord[]>;
  createVoiceNote: (input: {
    title?: string;
    transcript: string;
    language?: VoiceResolvedLanguage;
    durationMs?: number;
    tags?: string[];
    sourceUrl?: string | null;
  }) => Promise<{ note: VoiceNoteRecord | null; snapshot: VoiceSnapshot }>;
  updateVoiceNote: (input: {
    noteId: string;
    title?: string;
    transcript?: string;
    tags?: string[];
  }) => Promise<{ note: VoiceNoteRecord | null; snapshot: VoiceSnapshot }>;
  deleteVoiceNote: (noteId: string) => Promise<{ deleted: boolean; snapshot: VoiceSnapshot }>;
  exportVoiceNote: (input: {
    noteId: string;
    format?: 'markdown' | 'text';
  }) => Promise<{ saved: boolean; path?: string }>;
  downloadVoiceModel: (modelId: string) => Promise<VoiceSnapshot>;
  cancelVoiceModelDownload: (modelId: string) => Promise<VoiceSnapshot>;
  deleteVoiceModel: (modelId: string) => Promise<VoiceSnapshot>;
  clearVoiceHistory: (includeNotes?: boolean) => Promise<VoiceSnapshot>;

  // Events
  onGuardSnapshot: (cb: (snap: SecurityGuardSnapshot) => void) => () => void;
  onVoiceEvent: (cb: (event: VoiceEvent) => void) => () => void;
  onStateChanged: (cb: (state: BrowserWindowState) => void) => () => void;
  onUiFocus: (
    cb: (
      target:
        | 'intent'
        | 'find'
        | 'palette'
        | 'intelligence-open'
        | 'intelligence-toggle'
        | 'autopilot-open'
        | 'autopilot-toggle'
        | 'voice-toggle'
        | 'voice-push-to-talk'
        | 'voice-dictation'
        | 'voice-notes'
        | 'voice-read-aloud'
        | 'voice-mute'
        | 'voice-stop'
    ) => void
  ) => () => void;
  onOpenPanel: (cb: (panel: ActivePanelId) => void) => () => void;
  onPulseSnapshot: (cb: (snapshot: VerbPulseSnapshot) => void) => () => void;
  onAssistantSnapshot: (cb: (snapshot: AssistantSnapshot) => void) => () => void;
  onAssistantStream: (cb: (event: AssistantStreamEvent) => void) => () => void;
  onAutopilotSnapshot: (cb: (snapshot: AgentSnapshot) => void) => () => void;
  onDiagnosticChunk: (
    cb: (chunk: {
      requestId: string;
      phase: 'delta' | 'done' | 'error' | 'cancelled';
      delta?: string;
      fullText?: string;
      structuredJson?: unknown;
      stats?: VerbPulseSnapshot['runtimeStatus']['lastStats'];
      error?: string;
    }) => void
  ) => () => void;
}

const api: VerbBrowserAPI = {
  getState: () => ipcRenderer.invoke('verb:state:get'),
  createTab: (options) => ipcRenderer.invoke('verb:tab:create', options ?? {}),
  switchTab: (tabId) => ipcRenderer.invoke('verb:tab:switch', { tabId }),
  closeTab: (tabId) => ipcRenderer.invoke('verb:tab:close', { tabId }),
  duplicateTab: (tabId) => ipcRenderer.invoke('verb:tab:duplicate', { tabId }),
  reopenClosedTab: () => ipcRenderer.invoke('verb:tab:reopen'),
  togglePinTab: (tabId) => ipcRenderer.invoke('verb:tab:pin', { tabId }),
  reorderTab: (tabId, targetIndex) => ipcRenderer.invoke('verb:tab:reorder', { tabId, targetIndex }),
  createGroup: (title, color, tabId) => ipcRenderer.invoke('verb:group:create', { title, color, tabId }),
  assignGroup: (tabId, groupId) => ipcRenderer.invoke('verb:group:assign', { tabId, groupId }),
  toggleGroupCollapse: (groupId) => ipcRenderer.invoke('verb:group:toggle-collapse', { groupId }),
  submitIntent: (input, tabId, mode) =>
    ipcRenderer.invoke('verb:intent:submit', { input, tabId, mode }),
  goBack: () => ipcRenderer.invoke('verb:nav:back'),
  goForward: () => ipcRenderer.invoke('verb:nav:forward'),
  reload: () => ipcRenderer.invoke('verb:nav:reload'),
  stopLoading: () => ipcRenderer.invoke('verb:nav:stop'),
  setZoom: (direction) => ipcRenderer.invoke('verb:nav:zoom', { direction }),
  findInPage: (query, forward, findNext) =>
    ipcRenderer.invoke('verb:find:search', { query, forward, findNext }),
  closeFind: () => ipcRenderer.invoke('verb:find:close'),
  resolvePermission: (promptId, allow) =>
    ipcRenderer.invoke('verb:permission:resolve', { promptId, allow }),
  updateSettings: (patch) => ipcRenderer.invoke('verb:settings:update', patch),
  setLayoutInsets: (insets) => ipcRenderer.invoke('verb:ui:insets', insets),
  openPrivateWindow: () => ipcRenderer.invoke('verb:window:private'),
  toggleFullscreen: () => ipcRenderer.invoke('verb:window:fullscreen'),

  restoreSession: () => ipcRenderer.invoke('verb:session:restore'),
  dismissRecovery: () => ipcRenderer.invoke('verb:session:dismiss-recovery'),

  queryHistory: (filter) => ipcRenderer.invoke('verb:history:query', filter ?? {}),
  deleteHistoryIds: (ids) => ipcRenderer.invoke('verb:history:delete-ids', { ids }),
  deleteHistoryRange: (startTime, endTime) =>
    ipcRenderer.invoke('verb:history:delete-range', { startTime, endTime }),
  clearHistory: () => ipcRenderer.invoke('verb:history:clear'),
  exportHistory: () => ipcRenderer.invoke('verb:history:export'),

  createBookmark: (input) => ipcRenderer.invoke('verb:bookmarks:create', input),
  updateBookmark: (input) => ipcRenderer.invoke('verb:bookmarks:update', input),
  deleteBookmark: (id) => ipcRenderer.invoke('verb:bookmarks:delete', { id }),
  createBookmarkFolder: (title, parentId) =>
    ipcRenderer.invoke('verb:bookmarks:create-folder', { title, parentId }),
  deleteBookmarkFolder: (id) => ipcRenderer.invoke('verb:bookmarks:delete-folder', { id }),
  previewBookmarkImport: (html) => ipcRenderer.invoke('verb:bookmarks:preview-import', { html }),
  importBookmarksHtml: (html, skipDuplicates) =>
    ipcRenderer.invoke('verb:bookmarks:import-html', { html, skipDuplicates }),
  exportBookmarksHtml: () => ipcRenderer.invoke('verb:bookmarks:export-html'),
  exportBookmarksJson: () => ipcRenderer.invoke('verb:bookmarks:export-json'),

  downloadAction: (id, action) => ipcRenderer.invoke('verb:downloads:action', { id, action }),
  pickDownloadDirectory: () => ipcRenderer.invoke('verb:downloads:pick-dir'),

  createProfile: (input) => ipcRenderer.invoke('verb:profiles:create', input),
  updateProfile: (input) => ipcRenderer.invoke('verb:profiles:update', input),
  switchProfile: (profileId) => ipcRenderer.invoke('verb:profiles:switch', { profileId }),
  openProfileWindow: (profileId) => ipcRenderer.invoke('verb:profiles:open-window', { profileId }),
  deleteProfile: (profileId) => ipcRenderer.invoke('verb:profiles:delete', { profileId }),
  clearProfileData: (profileId) => ipcRenderer.invoke('verb:profiles:clear-data', { profileId }),

  createWorkspace: (input) => ipcRenderer.invoke('verb:workspaces:create', input),
  updateWorkspace: (input) => ipcRenderer.invoke('verb:workspaces:update', input),
  switchWorkspace: (workspaceId) =>
    ipcRenderer.invoke('verb:workspaces:switch', { workspaceId }),
  duplicateWorkspace: (workspaceId) =>
    ipcRenderer.invoke('verb:workspaces:duplicate', { workspaceId }),
  deleteWorkspace: (workspaceId) =>
    ipcRenderer.invoke('verb:workspaces:delete', { workspaceId }),
  moveTabToWorkspace: (tabId, targetWorkspaceId) =>
    ipcRenderer.invoke('verb:workspaces:move-tab', { tabId, targetWorkspaceId }),

  openSplitView: (options) => ipcRenderer.invoke('verb:split:open', options ?? {}),
  closeSplitView: () => ipcRenderer.invoke('verb:split:close'),
  swapSplitPanes: () => ipcRenderer.invoke('verb:split:swap'),
  setSplitRatio: (ratio) => ipcRenderer.invoke('verb:split:ratio', { ratio }),
  focusSplitPane: (pane) => ipcRenderer.invoke('verb:split:focus', { pane }),
  assignSplitTab: (pane, tabId) => ipcRenderer.invoke('verb:split:assign', { pane, tabId }),

  openReaderMode: () => ipcRenderer.invoke('verb:reader:open'),
  closeReaderMode: () => ipcRenderer.invoke('verb:reader:close'),
  saveReaderScroll: (url, scrollRatio) =>
    ipcRenderer.invoke('verb:reader:scroll', { url, scrollRatio }),

  getPrivacyStorageSummary: () => ipcRenderer.invoke('verb:privacy:storage-summary'),
  clearOriginStorage: (origin) => ipcRenderer.invoke('verb:privacy:clear-origin', { origin }),
  revokeSitePermission: (origin, permission) =>
    ipcRenderer.invoke('verb:privacy:revoke-permission', { origin, permission }),

  getPulseSnapshot: () => ipcRenderer.invoke('verb:pulse:snapshot'),
  refreshPulseHardware: () => ipcRenderer.invoke('verb:pulse:refresh-hardware'),
  updateAiSettings: (patch) => ipcRenderer.invoke('verb:pulse:update-settings', patch),
  startModelDownload: (modelId) => ipcRenderer.invoke('verb:pulse:download-start', { modelId }),
  controlModelDownload: (downloadId, action) =>
    ipcRenderer.invoke('verb:pulse:download-action', { downloadId, action }),
  loadAiModel: (modelId, provider) =>
    ipcRenderer.invoke('verb:pulse:model-load', { modelId, provider }),
  unloadAiModel: () => ipcRenderer.invoke('verb:pulse:model-unload'),
  deleteAiModel: (modelId) => ipcRenderer.invoke('verb:pulse:model-delete', { modelId }),
  startDiagnosticPrompt: (input) => ipcRenderer.invoke('verb:pulse:diag-start', input),
  cancelDiagnosticPrompt: (requestId) =>
    ipcRenderer.invoke('verb:pulse:diag-cancel', { requestId }),

  getAssistantSnapshot: () => ipcRenderer.invoke('verb:intelligence:snapshot'),
  updateAssistantPrefs: (patch) => ipcRenderer.invoke('verb:intelligence:prefs-update', patch),
  createAssistantConversation: (opts) => ipcRenderer.invoke('verb:intelligence:conv-create', opts),
  selectAssistantConversation: (conversationId) =>
    ipcRenderer.invoke('verb:intelligence:conv-select', { conversationId }),
  renameAssistantConversation: (conversationId, title) =>
    ipcRenderer.invoke('verb:intelligence:conv-rename', { conversationId, title }),
  deleteAssistantConversation: (conversationId) =>
    ipcRenderer.invoke('verb:intelligence:conv-delete', { conversationId }),
  clearAssistantConversations: () => ipcRenderer.invoke('verb:intelligence:conv-clear'),
  exportAssistantConversation: (conversationId) =>
    ipcRenderer.invoke('verb:intelligence:conv-export', { conversationId }),
  sendAssistantMessage: (input) => ipcRenderer.invoke('verb:intelligence:send', input),
  stopAssistantRequest: (requestId) =>
    ipcRenderer.invoke('verb:intelligence:stop', requestId ? { requestId } : {}),
  regenerateAssistantResponse: (conversationId) =>
    ipcRenderer.invoke('verb:intelligence:regenerate', { conversationId }),
  attachAssistantTabs: (input) => ipcRenderer.invoke('verb:intelligence:attach-tabs', input),
  attachActiveSelectionToAssistant: () =>
    ipcRenderer.invoke('verb:intelligence:attach-selection'),
  removeAssistantSource: (sourceId) =>
    ipcRenderer.invoke('verb:intelligence:source-remove', { sourceId }),
  clearAssistantSources: () => ipcRenderer.invoke('verb:intelligence:source-clear'),
  refreshAssistantSources: () => ipcRenderer.invoke('verb:intelligence:source-refresh'),
  invokeVerbLens: (input) => ipcRenderer.invoke('verb:intelligence:lens', input),

  getAutopilotSnapshot: () => ipcRenderer.invoke('verb:autopilot:snapshot'),
  updateAutopilotSettings: (patch) => ipcRenderer.invoke('verb:autopilot:settings-update', patch),
  startAutopilotTask: (input) => ipcRenderer.invoke('verb:autopilot:start', input),
  reviewAutopilotPlan: (decision) => ipcRenderer.invoke('verb:autopilot:plan-review', decision),
  resolveAutopilotApproval: (input) => ipcRenderer.invoke('verb:autopilot:approval', input),
  pauseAutopilotTask: (taskId) => ipcRenderer.invoke('verb:autopilot:pause', { taskId }),
  resumeAutopilotTask: (taskId) => ipcRenderer.invoke('verb:autopilot:resume', { taskId }),
  cancelAutopilotTask: (taskId) => ipcRenderer.invoke('verb:autopilot:cancel', { taskId }),
  takeoverAutopilotManual: (taskId) => ipcRenderer.invoke('verb:autopilot:takeover', { taskId }),
  updateAutopilotObjective: (input) => ipcRenderer.invoke('verb:autopilot:update-objective', input),
  exportAutopilotReceipt: (taskId, format) =>
    ipcRenderer.invoke('verb:autopilot:export-receipt', { taskId, format }),
  deleteAutopilotTask: (taskId) => ipcRenderer.invoke('verb:autopilot:delete-task', { taskId }),
  clearAutopilotHistory: () => ipcRenderer.invoke('verb:autopilot:clear-history'),

  getSecurityGuardSnapshot: () => ipcRenderer.invoke('verb:guard:snapshot'),
  setSiteAiPolicy: (input) => ipcRenderer.invoke('verb:guard:site-policy-set', input),
  deleteSiteAiPolicy: (origin) => ipcRenderer.invoke('verb:guard:site-policy-delete', { origin }),
  setCapabilityRevoked: (capabilityId, revoked) =>
    ipcRenderer.invoke('verb:guard:capability-revoke', { capabilityId, revoked }),
  toggleSafeMode: (enabled) => ipcRenderer.invoke('verb:guard:safe-mode', { enabled }),
  triggerEmergencyLockdown: (reason) => ipcRenderer.invoke('verb:guard:lockdown', { reason }),
  clearEmergencyLockdown: () => ipcRenderer.invoke('verb:guard:lockdown-clear'),
  querySecurityAuditEvents: (filter) => ipcRenderer.invoke('verb:guard:audit-query', filter ?? {}),
  exportSecurityAuditLog: (format, limit = 250) =>
    ipcRenderer.invoke('verb:guard:audit-export', { format, limit }),
  clearSecurityAuditLog: () => ipcRenderer.invoke('verb:guard:audit-clear'),
  verifyReleaseManifest: (input) => ipcRenderer.invoke('verb:guard:manifest-verify', input),

  getVoiceSnapshot: () => ipcRenderer.invoke('verb:voice:snapshot'),
  updateVoiceSettings: (patch) =>
    ipcRenderer.invoke('verb:voice:settings-update', patch),
  startVoiceSession: (input) => ipcRenderer.invoke('verb:voice:session-start', input),
  reportVoicePermission: (input) =>
    ipcRenderer.invoke('verb:voice:permission-report', input),
  sendVoiceAudioChunk: (input) => ipcRenderer.invoke('verb:voice:audio-chunk', input),
  stopVoiceSession: (sessionId) =>
    ipcRenderer.invoke('verb:voice:session-stop', { sessionId }),
  interruptVoice: (input) => ipcRenderer.invoke('verb:voice:interrupt', input ?? {}),
  setVoiceMuted: (muted) => ipcRenderer.invoke('verb:voice:mute', { muted }),
  setVoicePushToTalk: (held) => ipcRenderer.invoke('verb:voice:push-to-talk', { held }),
  sendVoiceText: (input) => ipcRenderer.invoke('verb:voice:text-input', input),
  readAloudVoice: (input) => ipcRenderer.invoke('verb:voice:read-aloud', input),
  notifyVoicePlaybackDone: (input) =>
    ipcRenderer.invoke('verb:voice:playback-done', input ?? {}),
  stopVoiceNotesRecording: (input) =>
    ipcRenderer.invoke('verb:voice:notes-stop', input),
  stopVoiceDictation: (input) => ipcRenderer.invoke('verb:voice:dictation-stop', input),
  listVoiceNotes: (filter) => ipcRenderer.invoke('verb:voice:notes-list', filter ?? {}),
  createVoiceNote: (input) => ipcRenderer.invoke('verb:voice:notes-create', input),
  updateVoiceNote: (input) => ipcRenderer.invoke('verb:voice:notes-update', input),
  deleteVoiceNote: (noteId) => ipcRenderer.invoke('verb:voice:notes-delete', { noteId }),
  exportVoiceNote: (input) => ipcRenderer.invoke('verb:voice:notes-export', input),
  downloadVoiceModel: (modelId) =>
    ipcRenderer.invoke('verb:voice:model-download', { modelId }),
  cancelVoiceModelDownload: (modelId) =>
    ipcRenderer.invoke('verb:voice:model-download-cancel', { modelId }),
  deleteVoiceModel: (modelId) =>
    ipcRenderer.invoke('verb:voice:model-delete', { modelId }),
  clearVoiceHistory: (includeNotes) =>
    ipcRenderer.invoke('verb:voice:clear-history', { includeNotes: Boolean(includeNotes) }),

  onGuardSnapshot: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, snap: SecurityGuardSnapshot) => cb(snap);
    ipcRenderer.on('verb:guard:snapshot', listener);
    return () => ipcRenderer.removeListener('verb:guard:snapshot', listener);
  },

  onVoiceEvent: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, event: VoiceEvent) => cb(event);
    ipcRenderer.on('verb:voice:event', listener);
    return () => ipcRenderer.removeListener('verb:voice:event', listener);
  },

  onStateChanged: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, state: BrowserWindowState) => cb(state);
    ipcRenderer.on('verb:state', listener);
    return () => ipcRenderer.removeListener('verb:state', listener);
  },
  onUiFocus: (cb) => {
    const listener = (
      _e: Electron.IpcRendererEvent,
      target:
        | 'intent'
        | 'find'
        | 'palette'
        | 'intelligence-open'
        | 'intelligence-toggle'
        | 'autopilot-open'
        | 'autopilot-toggle'
        | 'voice-toggle'
        | 'voice-push-to-talk'
        | 'voice-dictation'
        | 'voice-notes'
        | 'voice-read-aloud'
        | 'voice-mute'
        | 'voice-stop'
    ) => cb(target);
    ipcRenderer.on('verb:ui-focus', listener);
    return () => ipcRenderer.removeListener('verb:ui-focus', listener);
  },
  onOpenPanel: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, panel: ActivePanelId) => cb(panel);
    ipcRenderer.on('verb:ui-panel', listener);
    return () => ipcRenderer.removeListener('verb:ui-panel', listener);
  },
  onPulseSnapshot: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, snap: VerbPulseSnapshot) => cb(snap);
    ipcRenderer.on('verb:pulse:snapshot', listener);
    return () => ipcRenderer.removeListener('verb:pulse:snapshot', listener);
  },
  onAssistantSnapshot: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, snap: AssistantSnapshot) => cb(snap);
    ipcRenderer.on('verb:intelligence:snapshot', listener);
    return () => ipcRenderer.removeListener('verb:intelligence:snapshot', listener);
  },
  onAssistantStream: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, ev: AssistantStreamEvent) => cb(ev);
    ipcRenderer.on('verb:intelligence:stream', listener);
    return () => ipcRenderer.removeListener('verb:intelligence:stream', listener);
  },
  onAutopilotSnapshot: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, snap: AgentSnapshot) => cb(snap);
    ipcRenderer.on('verb:autopilot:snapshot', listener);
    return () => ipcRenderer.removeListener('verb:autopilot:snapshot', listener);
  },
  onDiagnosticChunk: (cb) => {
    const listener = (
      _e: Electron.IpcRendererEvent,
      chunk: Parameters<Parameters<VerbBrowserAPI['onDiagnosticChunk']>[0]>[0]
    ) => cb(chunk);
    ipcRenderer.on('verb:pulse:diag-chunk', listener);
    return () => ipcRenderer.removeListener('verb:pulse:diag-chunk', listener);
  },
};

contextBridge.exposeInMainWorld('verbBrowser', api);
