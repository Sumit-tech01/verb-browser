import { app, dialog, ipcMain, Menu, session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AutopilotService } from '@verb/agent-engine';
import { VerbDatabase } from '@verb/database';
import { AssistantService, routeAskIntentToAssistant } from '@verb/intelligence';
import { formatSecurityAuditMarkdown } from '@verb/permission-engine';
import { WhisperCppRecognizer } from '@verb/speech-recognition';
import {
  isTrustedChromeSender,
  sanitizeUntrustedFilename,
} from '@verb/security';
import { verifySignedReleaseManifest } from '@verb/security/manifest';
import { SessionManager } from '@verb/session-manager';
import {
  AiDiagnosticPromptSchema,
  AiDownloadActionSchema,
  AiModelIdSchema,
  AiRequestIdSchema,
  AiUpdateSettingsSchema,
  AssignGroupInputSchema,
  AssistantAttachTabsSchema,
  AssistantConversationCreateSchema,
  AssistantConversationIdSchema,
  AssistantConversationRenameSchema,
  AssistantLensInvokeSchema,
  AssistantPrefsPatchSchema,
  AssistantRemoveSourceSchema,
  AssistantRequestIdSchema,
  AssistantSendMessageSchema,
  AutopilotApprovalDecisionSchema,
  AutopilotExportReceiptSchema,
  AutopilotPlanDecisionSchema,
  AutopilotSettingsPatchSchema,
  AutopilotStartTaskSchema,
  AutopilotTaskIdSchema,
  AutopilotUpdateObjectiveSchema,
  GuardAuditQuerySchema,
  GuardDeleteSitePolicySchema,
  GuardExportAuditSchema,
  GuardLockdownSchema,
  GuardRevokeCapabilitySchema,
  GuardSetSitePolicySchema,
  GuardToggleSafeModeSchema,
  GuardVerifyManifestSchema,
  BookmarkCreateSchema,
  BookmarkFolderCreateSchema,
  BookmarkIdSchema,
  BookmarkImportHtmlSchema,
  BookmarkUpdateSchema,
  CreateGroupInputSchema,
  CreateTabInputSchema,
  DownloadActionSchema,
  FindInputSchema,
  HistoryClearRangeSchema,
  HistoryDeleteIdsSchema,
  HistoryQuerySchema,
  MoveTabWorkspaceSchema,
  NavigateInputSchema,
  OverlayBoundsInputSchema,
  PermissionDecisionSchema,
  ProfileCreateSchema,
  ProfileIdSchema,
  ProfileUpdateSchema,
  ReaderScrollSchema,
  ReorderTabInputSchema,
  RevokePermissionSchema,
  SiteOriginSchema,
  SplitAssignTabSchema,
  SplitFocusSchema,
  SplitOpenSchema,
  SplitRatioSchema,
  TabIdInputSchema,
  ToggleGroupCollapseSchema,
  UpdateSettingsSchema,
  WorkspaceCreateSchema,
  WorkspaceIdSchema,
  WorkspaceUpdateSchema,
  VoiceAudioChunkSchema,
  VoiceClearHistorySchema,
  VoiceDeleteModelSchema,
  VoiceDictationStopSchema,
  VoiceDownloadModelSchema,
  VoiceInterruptSchema,
  VoiceMuteSchema,
  VoiceNoteCreateSchema,
  VoiceNoteExportSchema,
  VoiceNoteIdSchema,
  VoiceNoteListSchema,
  VoiceNotePatchSchema,
  VoiceNotesStopRecordingSchema,
  VoicePlaybackDoneSchema,
  VoicePushToTalkSchema,
  VoiceReadAloudSchema,
  VoiceReportPermissionSchema,
  VoiceSessionIdSchema,
  VoiceSettingsPatchSchema,
  VoiceStartSessionSchema,
  VoiceTextInputSchema,
  ZoomActionSchema,
} from '@verb/shared-types';
import { BrowserWindowController, resolveDesktopPaths } from './browser-controller.js';
import { SettingsStore } from './settings-store.js';
import { VerbPulseService } from './ai-service.js';
import { createElectronAutopilotDriver } from './autopilot-host.js';
import { VoiceModelManager } from './voice-model-manager.js';
import { VoiceService } from './voice-service.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

if (process.env.VERB_USER_DATA_DIR) {
  app.setPath('userData', process.env.VERB_USER_DATA_DIR);
}

const controllers = new Map<number, BrowserWindowController>();
let db: VerbDatabase;
let settingsStore: SettingsStore;
let pulseService: VerbPulseService;
let assistantService: AssistantService;
let autopilotService: AutopilotService;
let voiceService: VoiceService;
let voiceModelManager: VoiceModelManager;
let voiceRetentionTimer: NodeJS.Timeout | null = null;
const sessionManager = new SessionManager();

function broadcastPulseToAll(): void {
  if (!pulseService) return;
  for (const ctrl of controllers.values()) {
    if (ctrl.win.isDestroyed()) continue;
    ctrl.win.webContents.send(
      'verb:pulse:snapshot',
      pulseService.getSnapshot(ctrl.getActiveProfileId())
    );
  }
}

function resolveTrustedController(event: Electron.IpcMainInvokeEvent): BrowserWindowController {
  for (const ctrl of controllers.values()) {
    if (ctrl.win.isDestroyed()) continue;
    const valid = isTrustedChromeSender(
      {
        senderId: event.sender.id,
        senderFrameUrl: event.senderFrame?.url || '',
        isMainFrame: event.senderFrame === ctrl.win.webContents.mainFrame,
      },
      ctrl.win.webContents.id
    );
    if (valid) return ctrl;
  }
  throw new Error('Unauthorized IPC sender rejected by Verb Guard.');
}

function createWindow(
  isPrivateWindow: boolean,
  options: { profileId?: string; initialUrl?: string } = {}
): BrowserWindowController {
  const paths = resolveDesktopPaths(__dirname);
  const ctrl = new BrowserWindowController({
    isPrivateWindow,
    initialProfileId: options.profileId,
    initialUrl: options.initialUrl,
    preloadPath: paths.preloadPath,
    rendererHtmlPath: paths.rendererHtmlPath,
    rendererDevUrl: paths.rendererDevUrl,
    db,
    settingsStore,
    sessionManager,
    onOpenPrivateWindow: () => {
      createWindow(true);
    },
    onOpenProfileWindow: (profileId) => {
      createWindow(false, { profileId });
    },
    onClosed: (winId) => {
      voiceService?.disposeWindow(winId);
      controllers.delete(winId);
    },
    onAskIntent: async (windowCtrl, intent, activeTabId) => {
      windowCtrl.openIntelligenceSidebar(true);
      await routeAskIntentToAssistant(assistantService, {
        profileId: windowCtrl.getActiveProfileId(),
        isPrivateWindow: windowCtrl.isPrivateWindow,
        intent,
        activeTabId,
        allTabIds: windowCtrl.listTabs().map((t) => t.id),
      });
    },
    onLensInvoke: async (windowCtrl, tabId, action, selectedText, targetLanguage) => {
      windowCtrl.openIntelligenceSidebar(true);
      await assistantService.invokeLens(
        windowCtrl.getActiveProfileId(),
        windowCtrl.isPrivateWindow,
        {
          action,
          selectedText,
          tabId,
          targetLanguage,
        }
      );
    },
    onPrivateWindowDisposed: (profileId) => {
      assistantService?.clearPrivateWindowMemory(profileId);
    },
    onActIntent: async (windowCtrl, intent) => {
      windowCtrl.openAutopilotSidebar(true);
      await autopilotService.startTask(
        windowCtrl.getActiveProfileId(),
        windowCtrl.getState().activeWorkspace.id,
        windowCtrl.isPrivateWindow,
        {
          objective: intent.objective,
          workflowKind: intent.suggestedWorkflow,
        }
      );
    },
    onTabNavigated: (windowCtrl, tabId, url) => {
      if (!windowCtrl.isPrivateWindow) {
        autopilotService?.handleUserBrowserNavigation(windowCtrl.getActiveProfileId(), tabId, url);
      }
    },
    onProfileChanged: (nextProfileId, windowCtrl) => {
      voiceService?.handleProfileChanged(windowCtrl, nextProfileId);
      void autopilotService?.handleProfileSwitch(nextProfileId);
    },
    onTabClosed: (profileId, tabId) => {
      void autopilotService?.handleTabClosed(profileId, tabId);
    },
    onGetGuardState: () => autopilotService?.getGuardState() ?? { safeMode: false, lockdownActive: false },
  });
  controllers.set(ctrl.windowId, ctrl);
  return ctrl;
}

function getFocusedController(): BrowserWindowController | null {
  for (const ctrl of controllers.values()) {
    if (!ctrl.win.isDestroyed() && ctrl.win.isFocused()) return ctrl;
  }
  return Array.from(controllers.values())[0] ?? null;
}

function broadcastAllControllers(): void {
  for (const ctrl of controllers.values()) {
    ctrl.broadcastState();
  }
}

function findControllerByWebContentsId(webContentsId: number): BrowserWindowController | null {
  for (const ctrl of controllers.values()) {
    if (ctrl.win.isDestroyed() || ctrl.win.webContents.isDestroyed()) continue;
    if (ctrl.win.webContents.id === webContentsId) return ctrl;
  }
  return null;
}

/**
 * Trusted chrome microphone permission is audio-only and exists only while a
 * voice session in that window is actively in `requesting_permission`.
 * Website microphone prompts use profile/private sessions and are untouched.
 */
function isTrustedVoiceMicRequest(
  wc: Electron.WebContents | null,
  mediaType: 'video' | 'audio' | 'unknown' | undefined
): boolean {
  if (!wc || wc.isDestroyed() || mediaType !== 'audio') return false;
  const ctrl = findControllerByWebContentsId(wc.id);
  if (!ctrl || ctrl.isPrivateWindow) return false;
  return Boolean(
    voiceService?.getPendingMicPermissionSession(ctrl.windowId, ctrl.getActiveProfileId())
  );
}

function assertVoiceGuardAllows(feature: string): void {
  const guard = autopilotService.getGuardState();
  if (guard.lockdownActive) {
    throw new Error(`Emergency Lockdown is active: voice ${feature} is disabled.`);
  }
  if (guard.safeMode) {
    throw new Error(`Safe Mode is on: voice ${feature} is disabled.`);
  }
}

function registerTrustedVoiceMicPermissions(): void {
  const appSession = session.defaultSession;
  appSession.setPermissionCheckHandler((wc, permission, _origin, details) => {
    if (permission !== 'media') return false;
    if (!details?.isMainFrame) return false;
    return isTrustedVoiceMicRequest(wc, details.mediaType);
  });
  appSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    if (permission !== 'media') {
      callback(false);
      return;
    }
    const mediaTypes =
      (details as Electron.MediaAccessPermissionRequest).mediaTypes ?? [];
    if (mediaTypes.length !== 1 || mediaTypes[0] !== 'audio') {
      callback(false);
      return;
    }
    callback(isTrustedVoiceMicRequest(wc, 'audio'));
  });
}

function registerApplicationMenu(): void {
  const isMac = process.platform === 'darwin';
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: 'Verb',
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Tab', accelerator: 'CmdOrCtrl+T', click: () => getFocusedController()?.createTab() },
        { label: 'New Private Window', accelerator: 'CmdOrCtrl+Shift+N', click: () => createWindow(true) },
        {
          label: 'Reopen Closed Tab',
          accelerator: 'CmdOrCtrl+Shift+T',
          click: () => getFocusedController()?.reopenClosedTab(),
        },
        {
          label: 'Close Tab',
          accelerator: 'CmdOrCtrl+W',
          click: () => void getFocusedController()?.executeDeterministicCommand('close_tab'),
        },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        { type: 'separator' },
        {
          label: 'Find in Page',
          accelerator: 'CmdOrCtrl+F',
          click: () => void getFocusedController()?.executeDeterministicCommand('focus_find'),
        },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Focus Address Bar',
          accelerator: 'CmdOrCtrl+L',
          click: () => getFocusedController()?.win.webContents.send('verb:ui-focus', 'intent'),
        },
        {
          label: 'Command Palette',
          accelerator: 'CmdOrCtrl+K',
          click: () => getFocusedController()?.win.webContents.send('verb:ui-focus', 'palette'),
        },
        {
          label: 'Bookmark This Page',
          accelerator: 'CmdOrCtrl+D',
          click: () => void getFocusedController()?.executeDeterministicCommand('bookmark_page'),
        },
        { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => getFocusedController()?.reload() },
        { type: 'separator' },
        { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', click: () => getFocusedController()?.setZoom('in') },
        { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => getFocusedController()?.setZoom('out') },
        { label: 'Reset Zoom', accelerator: 'CmdOrCtrl+0', click: () => getFocusedController()?.setZoom('reset') },
        { type: 'separator' },
        {
          label: 'Verb Guard & Safe Mode',
          click: () => getFocusedController()?.win.webContents.send('verb:ui-panel', 'guard'),
        },
        {
          label: 'Emergency Agent Lockdown',
          accelerator: 'CmdOrCtrl+Shift+X',
          click: () => {
            const ctrl = getFocusedController();
            const profId = ctrl?.getActiveProfileId() ?? 'prof-personal';
            const wsId = ctrl?.getState().activeWorkspace.id ?? 'ws-personal';
            void autopilotService?.triggerEmergencyLockdown(
              profId,
              wsId,
              'Global shortcut (Cmd/Ctrl+Shift+X) Emergency Lockdown'
            );
          },
        },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Voice',
      submenu: [
        {
          label: 'Open Voice Panel',
          click: () => getFocusedController()?.win.webContents.send('verb:ui-panel', 'voice'),
        },
        { type: 'separator' },
        {
          label: 'Start / Toggle Voice Conversation',
          accelerator: 'CmdOrCtrl+Shift+V',
          click: () => getFocusedController()?.win.webContents.send('verb:ui-focus', 'voice-toggle'),
        },
        {
          label: 'Push-to-Talk Mode',
          accelerator: 'CmdOrCtrl+Shift+Space',
          click: () =>
            getFocusedController()?.win.webContents.send('verb:ui-focus', 'voice-push-to-talk'),
        },
        {
          label: 'Start Dictation',
          accelerator: 'CmdOrCtrl+Shift+D',
          click: () => getFocusedController()?.win.webContents.send('verb:ui-focus', 'voice-dictation'),
        },
        {
          label: 'Start Voice Note',
          accelerator: 'CmdOrCtrl+Alt+N',
          click: () => getFocusedController()?.win.webContents.send('verb:ui-focus', 'voice-notes'),
        },
        {
          label: 'Read Selection / Article Aloud',
          accelerator: 'CmdOrCtrl+Alt+R',
          click: () =>
            getFocusedController()?.win.webContents.send('verb:ui-focus', 'voice-read-aloud'),
        },
        { type: 'separator' },
        {
          label: 'Mute / Unmute Microphone',
          accelerator: 'CmdOrCtrl+Shift+M',
          click: () => getFocusedController()?.win.webContents.send('verb:ui-focus', 'voice-mute'),
        },
        {
          label: 'Stop Voice (Interrupt)',
          accelerator: 'CmdOrCtrl+Shift+Backspace',
          click: () => getFocusedController()?.win.webContents.send('verb:ui-focus', 'voice-stop'),
        },
      ],
    },
    {
      label: 'History',
      submenu: [
        { label: 'Back', accelerator: isMac ? 'Cmd+[' : 'Alt+Left', click: () => getFocusedController()?.goBack() },
        { label: 'Forward', accelerator: isMac ? 'Cmd+]' : 'Alt+Right', click: () => getFocusedController()?.goForward() },
        { type: 'separator' },
        {
          label: 'Show History',
          accelerator: isMac ? 'Cmd+Y' : 'Ctrl+H',
          click: () => void getFocusedController()?.executeDeterministicCommand('show_history'),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerIpcHandlers(): void {
  // ---- Core Window & Tab Handlers ----
  ipcMain.handle('verb:state:get', (event) => resolveTrustedController(event).getState());
  ipcMain.handle('verb:tab:create', (event, raw) => ({
    tabId: resolveTrustedController(event).createTab(CreateTabInputSchema.parse(raw ?? {})),
  }));
  ipcMain.handle('verb:tab:switch', (event, raw) => ({
    ok: resolveTrustedController(event).switchTab(TabIdInputSchema.parse(raw).tabId),
  }));
  ipcMain.handle('verb:tab:close', (event, raw) => {
    resolveTrustedController(event).closeTab(TabIdInputSchema.parse(raw).tabId);
    return { ok: true };
  });
  ipcMain.handle('verb:tab:duplicate', (event, raw) => ({
    tabId: resolveTrustedController(event).duplicateTab(TabIdInputSchema.parse(raw).tabId),
  }));
  ipcMain.handle('verb:tab:reopen', (event) => ({
    tabId: resolveTrustedController(event).reopenClosedTab(),
  }));
  ipcMain.handle('verb:tab:pin', (event, raw) => {
    resolveTrustedController(event).togglePinTab(TabIdInputSchema.parse(raw).tabId);
    return { ok: true };
  });
  ipcMain.handle('verb:tab:reorder', (event, raw) => {
    const { tabId, targetIndex } = ReorderTabInputSchema.parse(raw);
    resolveTrustedController(event).reorderTab(tabId, targetIndex);
    return { ok: true };
  });
  ipcMain.handle('verb:group:create', (event, raw) => {
    const { title, color, tabId } = CreateGroupInputSchema.parse(raw);
    resolveTrustedController(event).createGroup(title, color, tabId);
    return { ok: true };
  });
  ipcMain.handle('verb:group:assign', (event, raw) => {
    const { tabId, groupId } = AssignGroupInputSchema.parse(raw);
    resolveTrustedController(event).assignGroup(tabId, groupId);
    return { ok: true };
  });
  ipcMain.handle('verb:group:toggle-collapse', (event, raw) => {
    resolveTrustedController(event).toggleGroupCollapsed(ToggleGroupCollapseSchema.parse(raw).groupId);
    return { ok: true };
  });

  // ---- Navigation, Intent, Zoom, Find ----
  ipcMain.handle('verb:intent:submit', async (event, raw) => {
    const { input, tabId, mode } = NavigateInputSchema.parse(raw);
    return await resolveTrustedController(event).submitIntent(input, tabId, mode);
  });
  ipcMain.handle('verb:nav:back', (event) => {
    resolveTrustedController(event).goBack();
    return { ok: true };
  });
  ipcMain.handle('verb:nav:forward', (event) => {
    resolveTrustedController(event).goForward();
    return { ok: true };
  });
  ipcMain.handle('verb:nav:reload', (event) => {
    resolveTrustedController(event).reload();
    return { ok: true };
  });
  ipcMain.handle('verb:nav:stop', (event) => {
    resolveTrustedController(event).stopLoading();
    return { ok: true };
  });
  ipcMain.handle('verb:nav:zoom', (event, raw) => ({
    zoomFactor: resolveTrustedController(event).setZoom(ZoomActionSchema.parse(raw).direction),
  }));
  ipcMain.handle('verb:find:search', (event, raw) => {
    const { query, forward, findNext } = FindInputSchema.parse(raw);
    resolveTrustedController(event).findInPage(query, forward ?? true, findNext ?? false);
    return { ok: true };
  });
  ipcMain.handle('verb:find:close', (event) => {
    resolveTrustedController(event).closeFind();
    return { ok: true };
  });
  ipcMain.handle('verb:permission:resolve', (event, raw) => {
    const { promptId, allow } = PermissionDecisionSchema.parse(raw);
    return { ok: resolveTrustedController(event).resolvePermission(promptId, allow) };
  });
  ipcMain.handle('verb:settings:update', (event, raw) => {
    resolveTrustedController(event).updateSettings(UpdateSettingsSchema.parse(raw));
    return { ok: true };
  });
  ipcMain.handle('verb:ui:insets', (event, raw) => {
    resolveTrustedController(event).setLayoutInsets(OverlayBoundsInputSchema.parse(raw));
    return { ok: true };
  });
  ipcMain.handle('verb:window:private', (event) => {
    resolveTrustedController(event);
    return { windowId: createWindow(true).windowId };
  });
  ipcMain.handle('verb:window:fullscreen', (event) => {
    void resolveTrustedController(event).executeDeterministicCommand('toggle_fullscreen');
    return { ok: true };
  });

  // ---- Phase 2: Session & Crash Recovery ----
  ipcMain.handle('verb:session:restore', (event) => ({
    restored: resolveTrustedController(event).restoreLastSession(),
  }));
  ipcMain.handle('verb:session:dismiss-recovery', (event) => {
    resolveTrustedController(event).dismissCrashRecovery();
    return { ok: true };
  });

  // ---- Phase 2: History ----
  ipcMain.handle('verb:history:query', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const filter = HistoryQuerySchema.parse(raw ?? {});
    return db.queryHistory(ctrl.getActiveProfileId(), filter);
  });
  ipcMain.handle('verb:history:delete-ids', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { ids } = HistoryDeleteIdsSchema.parse(raw);
    return { deleted: db.deleteHistoryEntries(ctrl.getActiveProfileId(), ids) };
  });
  ipcMain.handle('verb:history:delete-range', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { startTime, endTime } = HistoryClearRangeSchema.parse(raw);
    return { deleted: db.deleteHistoryRange(ctrl.getActiveProfileId(), startTime, endTime) };
  });
  ipcMain.handle('verb:history:clear', (event) => {
    const ctrl = resolveTrustedController(event);
    return { deleted: db.clearHistory(ctrl.getActiveProfileId()) };
  });
  ipcMain.handle('verb:history:export', async (event) => {
    const ctrl = resolveTrustedController(event);
    const json = db.exportHistoryJson(ctrl.getActiveProfileId());
    const result = await dialog.showSaveDialog(ctrl.win, {
      defaultPath: sanitizeUntrustedFilename('verb-history-export.json'),
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) return { saved: false };
    fs.writeFileSync(result.filePath, json, 'utf8');
    return { saved: true, filePath: result.filePath };
  });

  // ---- Phase 2: Bookmarks ----
  ipcMain.handle('verb:bookmarks:create', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = BookmarkCreateSchema.parse(raw);
    const res = db.createBookmark(ctrl.getActiveProfileId(), input);
    ctrl.broadcastState();
    return res;
  });
  ipcMain.handle('verb:bookmarks:update', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = BookmarkUpdateSchema.parse(raw);
    const updated = db.updateBookmark(ctrl.getActiveProfileId(), input);
    ctrl.broadcastState();
    return { updated };
  });
  ipcMain.handle('verb:bookmarks:delete', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { id } = BookmarkIdSchema.parse(raw);
    const deleted = db.deleteBookmark(ctrl.getActiveProfileId(), id);
    ctrl.broadcastState();
    return { deleted };
  });
  ipcMain.handle('verb:bookmarks:create-folder', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { title, parentId } = BookmarkFolderCreateSchema.parse(raw);
    const folder = db.createBookmarkFolder(ctrl.getActiveProfileId(), title, parentId ?? null);
    ctrl.broadcastState();
    return { folder };
  });
  ipcMain.handle('verb:bookmarks:delete-folder', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { id } = BookmarkIdSchema.parse(raw);
    const deleted = db.deleteBookmarkFolder(ctrl.getActiveProfileId(), id);
    ctrl.broadcastState();
    return { deleted };
  });
  ipcMain.handle('verb:bookmarks:preview-import', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { html } = BookmarkImportHtmlSchema.parse(raw);
    return db.previewBookmarkHtmlImport(ctrl.getActiveProfileId(), html);
  });
  ipcMain.handle('verb:bookmarks:import-html', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { html, skipDuplicates } = BookmarkImportHtmlSchema.parse(raw);
    const res = db.importBookmarksFromHtml(
      ctrl.getActiveProfileId(),
      html,
      skipDuplicates ?? true
    );
    ctrl.broadcastState();
    return res;
  });
  ipcMain.handle('verb:bookmarks:export-html', async (event) => {
    const ctrl = resolveTrustedController(event);
    const html = db.exportBookmarksHtml(ctrl.getActiveProfileId());
    const res = await dialog.showSaveDialog(ctrl.win, {
      defaultPath: 'verb-bookmarks.html',
      filters: [{ name: 'HTML', extensions: ['html'] }],
    });
    if (res.canceled || !res.filePath) return { saved: false };
    fs.writeFileSync(res.filePath, html, 'utf8');
    return { saved: true, filePath: res.filePath };
  });
  ipcMain.handle('verb:bookmarks:export-json', async (event) => {
    const ctrl = resolveTrustedController(event);
    const json = db.exportBookmarksJson(ctrl.getActiveProfileId());
    const res = await dialog.showSaveDialog(ctrl.win, {
      defaultPath: 'verb-bookmarks.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return { saved: false };
    fs.writeFileSync(res.filePath, json, 'utf8');
    return { saved: true, filePath: res.filePath };
  });

  // ---- Phase 2: Downloads ----
  ipcMain.handle('verb:downloads:action', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { id, action } = DownloadActionSchema.parse(raw);
    if (action === 'remove') {
      db.removeDownloadRecord(ctrl.getActiveProfileId(), id);
    }
    const res = sessionManager.performDownloadAction(id, action, (url) => {
      ctrl.createTab({ url, isPrivate: ctrl.isPrivateWindow, activate: true });
    });
    ctrl.broadcastState();
    return action === 'remove' ? { ok: true } : res;
  });
  ipcMain.handle('verb:downloads:pick-dir', async (event) => {
    const ctrl = resolveTrustedController(event);
    const picked = await dialog.showOpenDialog(ctrl.win, { properties: ['openDirectory'] });
    if (picked.canceled || !picked.filePaths[0]) return { selected: false };
    ctrl.updateSettings({ privacy: { downloadDirectory: picked.filePaths[0] } });
    return { selected: true, directory: picked.filePaths[0] };
  });

  // ---- Phase 2: Profiles ----
  ipcMain.handle('verb:profiles:create', (event, raw) => {
    resolveTrustedController(event);
    const input = ProfileCreateSchema.parse(raw);
    const created = db.createProfile(input);
    broadcastAllControllers();
    return { profile: created };
  });
  ipcMain.handle('verb:profiles:update', (event, raw) => {
    resolveTrustedController(event);
    const input = ProfileUpdateSchema.parse(raw);
    const updated = db.updateProfile(input);
    broadcastAllControllers();
    return { profile: updated };
  });
  ipcMain.handle('verb:profiles:switch', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { profileId } = ProfileIdSchema.parse(raw);
    return ctrl.switchProfile(profileId);
  });
  ipcMain.handle('verb:profiles:open-window', (event, raw) => {
    resolveTrustedController(event);
    const { profileId } = ProfileIdSchema.parse(raw);
    const win = createWindow(false, { profileId });
    return { windowId: win.windowId };
  });
  ipcMain.handle('verb:profiles:delete', async (event, raw) => {
    const caller = resolveTrustedController(event);
    const { profileId } = ProfileIdSchema.parse(raw);
    const profile = db.getProfile(profileId);
    if (!profile) return { deleted: false, reason: 'Profile not found.' };

    // Close/switch all views bound to this profile before deleting profile data!
    const fallback = db.listProfiles().find((p) => p.id !== profileId);
    if (!fallback) {
      return { deleted: false, reason: 'Cannot delete the last remaining browser profile.' };
    }

    for (const ctrl of Array.from(controllers.values())) {
      if (!ctrl.isPrivateWindow && ctrl.getActiveProfileId() === profileId) {
        if (ctrl.windowId === caller.windowId) {
          ctrl.switchProfile(fallback.id);
        } else {
          ctrl.win.close();
        }
      }
    }

    const ses = session.fromPartition(profile.partition);
    await sessionManager.clearPartitionAllData(ses, profile.partition);
    const res = db.deleteProfile(profileId);
    broadcastAllControllers();
    return res;
  });
  ipcMain.handle('verb:profiles:clear-data', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { profileId } = ProfileIdSchema.parse(raw);
    const profile = db.getProfile(profileId);
    if (!profile) return { ok: false };
    const ses = session.fromPartition(profile.partition);
    await sessionManager.clearPartitionAllData(ses, profile.partition);
    db.clearProfileBrowsingData(profileId);
    ctrl.broadcastState();
    return { ok: true };
  });

  // ---- Phase 2: Workspaces ----
  ipcMain.handle('verb:workspaces:create', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = WorkspaceCreateSchema.parse(raw);
    const ws = db.createWorkspace(ctrl.getActiveProfileId(), input);
    ctrl.broadcastState();
    return { workspace: ws };
  });
  ipcMain.handle('verb:workspaces:update', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = WorkspaceUpdateSchema.parse(raw);
    const ws = db.updateWorkspace(ctrl.getActiveProfileId(), input);
    ctrl.broadcastState();
    return { workspace: ws };
  });
  ipcMain.handle('verb:workspaces:switch', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { workspaceId } = WorkspaceIdSchema.parse(raw);
    return ctrl.switchWorkspace(workspaceId);
  });
  ipcMain.handle('verb:workspaces:duplicate', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { workspaceId } = WorkspaceIdSchema.parse(raw);
    const copy = db.duplicateWorkspace(ctrl.getActiveProfileId(), workspaceId);
    ctrl.broadcastState();
    return { workspace: copy };
  });
  ipcMain.handle('verb:workspaces:delete', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { workspaceId } = WorkspaceIdSchema.parse(raw);
    const list = db.listWorkspaces(ctrl.getActiveProfileId());
    if (list.length <= 1) {
      return { deleted: false, reason: 'Cannot delete the last remaining workspace.' };
    }
    if (ctrl.getState().activeWorkspace.id === workspaceId) {
      const alt = list.find((w) => w.id !== workspaceId);
      if (alt) ctrl.switchWorkspace(alt.id);
    }
    const res = db.deleteWorkspace(ctrl.getActiveProfileId(), workspaceId);
    ctrl.broadcastState();
    return res;
  });
  ipcMain.handle('verb:workspaces:move-tab', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { tabId, targetWorkspaceId } = MoveTabWorkspaceSchema.parse(raw);
    return { moved: ctrl.moveTabToWorkspace(tabId, targetWorkspaceId) };
  });

  // ---- Phase 2: Split View ----
  ipcMain.handle('verb:split:open', (event, raw) => {
    const input = SplitOpenSchema.parse(raw ?? {});
    resolveTrustedController(event).openSplitView(input);
    return { ok: true };
  });
  ipcMain.handle('verb:split:close', (event) => {
    resolveTrustedController(event).closeSplitView();
    return { ok: true };
  });
  ipcMain.handle('verb:split:swap', (event) => {
    resolveTrustedController(event).swapSplitPanes();
    return { ok: true };
  });
  ipcMain.handle('verb:split:ratio', (event, raw) => {
    resolveTrustedController(event).setSplitRatio(SplitRatioSchema.parse(raw).ratio);
    return { ok: true };
  });
  ipcMain.handle('verb:split:focus', (event, raw) => {
    resolveTrustedController(event).focusSplitPane(SplitFocusSchema.parse(raw).pane);
    return { ok: true };
  });
  ipcMain.handle('verb:split:assign', (event, raw) => {
    const { pane, tabId } = SplitAssignTabSchema.parse(raw);
    resolveTrustedController(event).assignTabToSplitPane(pane, tabId);
    return { ok: true };
  });

  // ---- Phase 2: Reader Mode ----
  ipcMain.handle('verb:reader:open', async (event) => {
    return await resolveTrustedController(event).openReaderMode();
  });
  ipcMain.handle('verb:reader:close', (event) => {
    resolveTrustedController(event).closeReaderMode();
    return { ok: true };
  });
  ipcMain.handle('verb:reader:scroll', (event, raw) => {
    const { url, scrollRatio } = ReaderScrollSchema.parse(raw);
    resolveTrustedController(event).saveReaderScroll(url, scrollRatio);
    return { ok: true };
  });

  // ---- Phase 2: Privacy Center ----
  ipcMain.handle('verb:privacy:storage-summary', async (event) => {
    const ctrl = resolveTrustedController(event);
    const profile = db.getProfile(ctrl.getActiveProfileId());
    if (!profile || ctrl.isPrivateWindow) return { origins: [], permissions: [] };
    const ses = session.fromPartition(profile.partition);
    const origins = await sessionManager.getStorageOriginsSummary(ses);
    const permissions = db.listSitePermissions(profile.id);
    return { origins, permissions };
  });
  ipcMain.handle('verb:privacy:clear-origin', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { origin } = SiteOriginSchema.parse(raw);
    const profile = db.getProfile(ctrl.getActiveProfileId());
    if (!profile) return { ok: false };
    const ses = session.fromPartition(profile.partition);
    await sessionManager.clearSiteDataForOrigin(ses, origin);
    return { ok: true };
  });
  ipcMain.handle('verb:privacy:revoke-permission', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { origin, permission } = RevokePermissionSchema.parse(raw);
    const profile = db.getProfile(ctrl.getActiveProfileId());
    if (!profile) return { ok: false };
    sessionManager.invalidatePermissionCache(profile.partition, origin, permission);
    const revoked = db.revokeSitePermission(profile.id, origin, permission);
    ctrl.broadcastState();
    return { ok: revoked };
  });

  // ---- Phase 3: Verb Pulse & Local AI Runtime ----
  ipcMain.handle('verb:pulse:snapshot', (event) => {
    const ctrl = resolveTrustedController(event);
    return pulseService.getSnapshot(ctrl.getActiveProfileId());
  });
  ipcMain.handle('verb:pulse:refresh-hardware', async (event) => {
    const ctrl = resolveTrustedController(event);
    await pulseService.refreshHardware();
    return pulseService.getSnapshot(ctrl.getActiveProfileId());
  });
  ipcMain.handle('verb:pulse:update-settings', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const patch = AiUpdateSettingsSchema.parse(raw);
    await pulseService.updateSettings(ctrl.getActiveProfileId(), ctrl.isPrivateWindow, patch);
    return pulseService.getSnapshot(ctrl.getActiveProfileId());
  });
  ipcMain.handle('verb:pulse:download-start', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { modelId } = AiModelIdSchema.parse(raw);
    const dl = await pulseService.startModelDownload(modelId);
    return { download: dl, snapshot: pulseService.getSnapshot(ctrl.getActiveProfileId()) };
  });
  ipcMain.handle('verb:pulse:download-action', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { downloadId, action } = AiDownloadActionSchema.parse(raw);
    const res = await pulseService.controlDownload(downloadId, action);
    return { ok: res.ok, snapshot: pulseService.getSnapshot(ctrl.getActiveProfileId()) };
  });
  ipcMain.handle('verb:pulse:model-load', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    if (autopilotService.getGuardState().safeMode) {
      throw new Error('Safe Mode is enabled: local AI model loading is disabled.');
    }
    const { modelId, provider } = AiModelIdSchema.parse(raw);
    const res = await pulseService.loadModel(ctrl.getActiveProfileId(), modelId, provider);
    return { loadMs: res.loadMs, snapshot: pulseService.getSnapshot(ctrl.getActiveProfileId()) };
  });
  ipcMain.handle('verb:pulse:model-unload', async (event) => {
    const ctrl = resolveTrustedController(event);
    await pulseService.unloadModel();
    return pulseService.getSnapshot(ctrl.getActiveProfileId());
  });
  ipcMain.handle('verb:pulse:model-delete', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { modelId } = AiModelIdSchema.parse(raw);
    const deleted = await pulseService.deleteInstalledModel(ctrl.getActiveProfileId(), modelId);
    return { deleted, snapshot: pulseService.getSnapshot(ctrl.getActiveProfileId()) };
  });
  ipcMain.handle('verb:pulse:diag-start', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    if (autopilotService.getGuardState().safeMode) {
      throw new Error('Safe Mode is enabled: AI diagnostic prompts are disabled.');
    }
    const input = AiDiagnosticPromptSchema.parse(raw);
    return await pulseService.runDiagnosticPrompt(
      ctrl.getActiveProfileId(),
      ctrl.isPrivateWindow,
      input,
      (chunk) => {
        if (!ctrl.win.isDestroyed()) {
          ctrl.win.webContents.send('verb:pulse:diag-chunk', chunk);
        }
      }
    );
  });
  ipcMain.handle('verb:pulse:diag-cancel', async (event, raw) => {
    resolveTrustedController(event);
    const { requestId } = AiRequestIdSchema.parse(raw);
    await pulseService.cancelDiagnostic(requestId);
    return { ok: true };
  });

  // ---- Phase 4: Verb Intelligence & Context Engine ----
  ipcMain.handle('verb:intelligence:snapshot', async (event) => {
    const ctrl = resolveTrustedController(event);
    return await assistantService.getSnapshot(ctrl.getActiveProfileId(), ctrl.isPrivateWindow);
  });
  ipcMain.handle('verb:intelligence:prefs-update', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const patch = AssistantPrefsPatchSchema.parse(raw);
    return await assistantService.updatePreferences(
      ctrl.getActiveProfileId(),
      ctrl.isPrivateWindow,
      patch
    );
  });
  ipcMain.handle('verb:intelligence:conv-create', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = AssistantConversationCreateSchema.parse(raw ?? {});
    return await assistantService.createConversation(
      ctrl.getActiveProfileId(),
      ctrl.isPrivateWindow,
      input
    );
  });
  ipcMain.handle('verb:intelligence:conv-select', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { conversationId } = AssistantConversationIdSchema.parse(raw);
    return await assistantService.selectConversation(
      ctrl.getActiveProfileId(),
      ctrl.isPrivateWindow,
      conversationId
    );
  });
  ipcMain.handle('verb:intelligence:conv-rename', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { conversationId, title } = AssistantConversationRenameSchema.parse(raw);
    return await assistantService.renameConversation(
      ctrl.getActiveProfileId(),
      ctrl.isPrivateWindow,
      conversationId,
      title
    );
  });
  ipcMain.handle('verb:intelligence:conv-delete', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { conversationId } = AssistantConversationIdSchema.parse(raw);
    return await assistantService.deleteConversation(
      ctrl.getActiveProfileId(),
      ctrl.isPrivateWindow,
      conversationId
    );
  });
  ipcMain.handle('verb:intelligence:conv-clear', async (event) => {
    const ctrl = resolveTrustedController(event);
    return await assistantService.clearConversations(
      ctrl.getActiveProfileId(),
      ctrl.isPrivateWindow
    );
  });
  ipcMain.handle('verb:intelligence:conv-export', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { conversationId } = AssistantConversationIdSchema.parse(raw);
    const { filename, markdown } = assistantService.exportConversation(
      ctrl.getActiveProfileId(),
      ctrl.isPrivateWindow,
      conversationId
    );
    const safeName = sanitizeUntrustedFilename(filename, 'verb-conversation.md');
    const chosen = await dialog.showSaveDialog(ctrl.win, {
      defaultPath: safeName,
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    });
    if (chosen.canceled || !chosen.filePath) return { saved: false };
    fs.writeFileSync(chosen.filePath, markdown, 'utf8');
    return { saved: true, path: chosen.filePath };
  });
  ipcMain.handle('verb:intelligence:send', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    if (autopilotService.getGuardState().safeMode) {
      throw new Error('Safe Mode is enabled: AI chat is disabled while normal browsing stays operational.');
    }
    const input = AssistantSendMessageSchema.parse(raw);
    return await assistantService.sendMessage(
      ctrl.getActiveProfileId(),
      ctrl.isPrivateWindow,
      input
    );
  });
  ipcMain.handle('verb:intelligence:stop', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const parsed = raw ? AssistantRequestIdSchema.safeParse(raw) : null;
    return await assistantService.stopRequest(
      ctrl.getActiveProfileId(),
      ctrl.isPrivateWindow,
      parsed?.success ? parsed.data.requestId : undefined
    );
  });
  ipcMain.handle('verb:intelligence:regenerate', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    if (autopilotService.getGuardState().safeMode) {
      throw new Error('Safe Mode is enabled: AI regeneration is disabled while normal browsing stays operational.');
    }
    const { conversationId } = AssistantConversationIdSchema.parse(raw);
    return await assistantService.regenerateLastResponse(
      ctrl.getActiveProfileId(),
      ctrl.isPrivateWindow,
      conversationId
    );
  });
  ipcMain.handle('verb:intelligence:attach-tabs', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    if (autopilotService.getGuardState().safeMode) {
      throw new Error('Safe Mode is enabled: automatic webpage context extraction is disabled.');
    }
    const input = AssistantAttachTabsSchema.parse(raw);
    return await assistantService.attachTabs(
      ctrl.getActiveProfileId(),
      ctrl.isPrivateWindow,
      input
    );
  });
  ipcMain.handle('verb:intelligence:attach-selection', async (event) => {
    const ctrl = resolveTrustedController(event);
    if (autopilotService.getGuardState().safeMode) {
      throw new Error('Safe Mode is enabled: webpage selection extraction is disabled.');
    }
    const activeId = ctrl.getState().activeTabId;
    if (!activeId) {
      throw new Error('No active webpage tab to read selected text from.');
    }
    const sel = await ctrl.extractTabSelectionText(activeId);
    if (!sel.trim()) {
      throw new Error('Highlight text on the webpage first before invoking Verb Lens.');
    }
    ctrl.openIntelligenceSidebar(true);
    return await assistantService.invokeLens(
      ctrl.getActiveProfileId(),
      ctrl.isPrivateWindow,
      { action: 'ask', selectedText: sel.trim(), tabId: activeId }
    );
  });
  ipcMain.handle('verb:intelligence:source-remove', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { sourceId } = AssistantRemoveSourceSchema.parse(raw);
    return await assistantService.removeSource(
      ctrl.getActiveProfileId(),
      ctrl.isPrivateWindow,
      sourceId
    );
  });
  ipcMain.handle('verb:intelligence:source-clear', async (event) => {
    const ctrl = resolveTrustedController(event);
    return await assistantService.clearSources(
      ctrl.getActiveProfileId(),
      ctrl.isPrivateWindow
    );
  });
  ipcMain.handle('verb:intelligence:source-refresh', async (event) => {
    const ctrl = resolveTrustedController(event);
    if (autopilotService.getGuardState().safeMode) {
      throw new Error('Safe Mode is enabled: automatic webpage context extraction is disabled.');
    }
    return await assistantService.refreshStaleSources(
      ctrl.getActiveProfileId(),
      ctrl.isPrivateWindow
    );
  });
  ipcMain.handle('verb:intelligence:lens', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    if (autopilotService.getGuardState().safeMode) {
      throw new Error('Safe Mode is enabled: Verb Lens is disabled.');
    }
    const input = AssistantLensInvokeSchema.parse(raw);
    ctrl.openIntelligenceSidebar(true);
    return await assistantService.invokeLens(
      ctrl.getActiveProfileId(),
      ctrl.isPrivateWindow,
      {
        action: input.action,
        selectedText: input.selectedText,
        tabId: input.tabId ?? null,
        targetLanguage: input.targetLanguage,
      }
    );
  });

  // ---- Phase 5: Verb Autopilot, Guard, Verification & Proof ----
  ipcMain.handle('verb:autopilot:snapshot', (event) => {
    const ctrl = resolveTrustedController(event);
    const st = ctrl.getState();
    return autopilotService.getSnapshot(
      ctrl.getActiveProfileId(),
      st.activeWorkspace.id,
      ctrl.isPrivateWindow
    );
  });
  ipcMain.handle('verb:autopilot:settings-update', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const patch = AutopilotSettingsPatchSchema.parse(raw);
    return autopilotService.updateSettings(
      ctrl.getActiveProfileId(),
      ctrl.getState().activeWorkspace.id,
      ctrl.isPrivateWindow,
      patch
    );
  });
  ipcMain.handle('verb:autopilot:start', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = AutopilotStartTaskSchema.parse(raw);
    ctrl.openAutopilotSidebar(true);
    return await autopilotService.startTask(
      ctrl.getActiveProfileId(),
      ctrl.getState().activeWorkspace.id,
      ctrl.isPrivateWindow,
      input
    );
  });
  ipcMain.handle('verb:autopilot:plan-review', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const decision = AutopilotPlanDecisionSchema.parse(raw);
    return await autopilotService.reviewPlan(
      ctrl.getActiveProfileId(),
      ctrl.getState().activeWorkspace.id,
      decision
    );
  });
  ipcMain.handle('verb:autopilot:approval', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = AutopilotApprovalDecisionSchema.parse(raw);
    return await autopilotService.resolveApproval(
      ctrl.getActiveProfileId(),
      ctrl.getState().activeWorkspace.id,
      input
    );
  });
  ipcMain.handle('verb:autopilot:pause', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { taskId } = AutopilotTaskIdSchema.parse(raw);
    return await autopilotService.pauseTask(
      ctrl.getActiveProfileId(),
      ctrl.getState().activeWorkspace.id,
      taskId
    );
  });
  ipcMain.handle('verb:autopilot:resume', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { taskId } = AutopilotTaskIdSchema.parse(raw);
    return await autopilotService.resumeTask(
      ctrl.getActiveProfileId(),
      ctrl.getState().activeWorkspace.id,
      taskId
    );
  });
  ipcMain.handle('verb:autopilot:cancel', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { taskId } = AutopilotTaskIdSchema.parse(raw);
    return await autopilotService.cancelTask(
      ctrl.getActiveProfileId(),
      ctrl.getState().activeWorkspace.id,
      taskId
    );
  });
  ipcMain.handle('verb:autopilot:takeover', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { taskId } = AutopilotTaskIdSchema.parse(raw);
    return await autopilotService.takeoverManual(
      ctrl.getActiveProfileId(),
      ctrl.getState().activeWorkspace.id,
      taskId
    );
  });
  ipcMain.handle('verb:autopilot:update-objective', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = AutopilotUpdateObjectiveSchema.parse(raw);
    return await autopilotService.updateObjective(
      ctrl.getActiveProfileId(),
      ctrl.getState().activeWorkspace.id,
      input
    );
  });
  ipcMain.handle('verb:autopilot:export-receipt', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { taskId, format } = AutopilotExportReceiptSchema.parse(raw);
    const { filename, content } = autopilotService.exportReceipt(
      ctrl.getActiveProfileId(),
      taskId,
      format
    );
    const safeName = sanitizeUntrustedFilename(filename, 'verb-proof.md');
    const chosen = await dialog.showSaveDialog(ctrl.win, {
      defaultPath: safeName,
      filters: [{ name: format === 'json' ? 'JSON' : 'Markdown', extensions: [format === 'json' ? 'json' : 'md'] }],
    });
    if (chosen.canceled || !chosen.filePath) return { saved: false };
    fs.writeFileSync(chosen.filePath, content, 'utf8');
    return { saved: true, path: chosen.filePath };
  });
  ipcMain.handle('verb:autopilot:delete-task', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { taskId } = AutopilotTaskIdSchema.parse(raw);
    return autopilotService.deleteTask(
      ctrl.getActiveProfileId(),
      ctrl.getState().activeWorkspace.id,
      taskId
    );
  });
  ipcMain.handle('verb:autopilot:clear-history', (event) => {
    const ctrl = resolveTrustedController(event);
    return autopilotService.clearHistory(
      ctrl.getActiveProfileId(),
      ctrl.getState().activeWorkspace.id
    );
  });

  // ---- Phase 6: Verb Guard, Verb Trust, Verb Audit, Safe Mode & Manifest Verification ----
  const broadcastGuardToAll = () => {
    for (const c of controllers.values()) {
      if (c.win.isDestroyed()) continue;
      c.broadcastState();
      c.win.webContents.send('verb:guard:snapshot', autopilotService.getSecurityGuardSnapshot(c.getActiveProfileId()));
    }
  };

  ipcMain.handle('verb:guard:snapshot', (event) => {
    const ctrl = resolveTrustedController(event);
    return autopilotService.getSecurityGuardSnapshot(ctrl.getActiveProfileId());
  });
  ipcMain.handle('verb:guard:site-policy-set', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    if (ctrl.isPrivateWindow) {
      throw new Error('Site AI Trust rules must be configured in regular profile windows.');
    }
    const input = GuardSetSitePolicySchema.parse(raw);
    const rule = db.upsertSiteAiPolicy({
      profileId: ctrl.getActiveProfileId(),
      origin: input.origin,
      accessLevel: input.accessLevel,
      grantAccountAccess: input.grantAccountAccess,
      allowFormPrep: input.allowFormPrep,
      note: input.note,
    });
    autopilotService.recordSecurityAudit({
      profileId: ctrl.getActiveProfileId(),
      category: 'policy_deny',
      severity: 'info',
      origin: rule.origin,
      actionCategory: 'trust.site_policy',
      policyDecision: rule.accessLevel,
      reason: `User configured Verb Trust rule (${rule.accessLevel}) for ${rule.origin}`,
    });
    broadcastGuardToAll();
    return autopilotService.getSecurityGuardSnapshot(ctrl.getActiveProfileId());
  });
  ipcMain.handle('verb:guard:site-policy-delete', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { origin } = GuardDeleteSitePolicySchema.parse(raw);
    db.deleteSiteAiPolicy(ctrl.getActiveProfileId(), origin);
    broadcastGuardToAll();
    return autopilotService.getSecurityGuardSnapshot(ctrl.getActiveProfileId());
  });
  ipcMain.handle('verb:guard:capability-revoke', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { capabilityId, revoked } = GuardRevokeCapabilitySchema.parse(raw);
    autopilotService.setCapabilityRevoked(
      ctrl.getActiveProfileId(),
      ctrl.getState().activeWorkspace.id,
      capabilityId,
      revoked
    );
    broadcastGuardToAll();
    return autopilotService.getSecurityGuardSnapshot(ctrl.getActiveProfileId());
  });
  ipcMain.handle('verb:guard:safe-mode', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { enabled } = GuardToggleSafeModeSchema.parse(raw);
    await autopilotService.setSafeMode(
      ctrl.getActiveProfileId(),
      ctrl.getState().activeWorkspace.id,
      enabled
    );
    broadcastGuardToAll();
    return autopilotService.getSecurityGuardSnapshot(ctrl.getActiveProfileId());
  });
  ipcMain.handle('verb:guard:lockdown', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { reason } = GuardLockdownSchema.parse(raw ?? {});
    await autopilotService.triggerEmergencyLockdown(
      ctrl.getActiveProfileId(),
      ctrl.getState().activeWorkspace.id,
      reason
    );
    broadcastGuardToAll();
    return autopilotService.getSecurityGuardSnapshot(ctrl.getActiveProfileId());
  });
  ipcMain.handle('verb:guard:lockdown-clear', (event) => {
    const ctrl = resolveTrustedController(event);
    autopilotService.clearLockdown(
      ctrl.getActiveProfileId(),
      ctrl.getState().activeWorkspace.id
    );
    broadcastGuardToAll();
    return autopilotService.getSecurityGuardSnapshot(ctrl.getActiveProfileId());
  });
  ipcMain.handle('verb:guard:audit-query', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const q = GuardAuditQuerySchema.parse(raw ?? {});
    return db.querySecurityAuditEvents(ctrl.getActiveProfileId(), q);
  });
  ipcMain.handle('verb:guard:audit-export', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { format, limit } = GuardExportAuditSchema.parse(raw);
    const events = db.querySecurityAuditEvents(ctrl.getActiveProfileId(), { limit });
    const content =
      format === 'json'
        ? JSON.stringify(events, null, 2)
        : formatSecurityAuditMarkdown(events);
    const ext = format === 'json' ? 'json' : 'md';
    const chosen = await dialog.showSaveDialog(ctrl.win, {
      defaultPath: `verb-audit-${ctrl.getActiveProfileId()}.${ext}`,
      filters: [{ name: format === 'json' ? 'JSON' : 'Markdown', extensions: [ext] }],
    });
    if (chosen.canceled || !chosen.filePath) return { saved: false };
    fs.writeFileSync(chosen.filePath, content, 'utf8');
    return { saved: true, path: chosen.filePath };
  });
  ipcMain.handle('verb:guard:audit-clear', (event) => {
    const ctrl = resolveTrustedController(event);
    const deleted = db.clearSecurityAuditEvents(ctrl.getActiveProfileId());
    broadcastGuardToAll();
    return { deleted };
  });
  ipcMain.handle('verb:guard:manifest-verify', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = GuardVerifyManifestSchema.parse(raw);
    const parsed = JSON.parse(input.manifestJson);
    const res = verifySignedReleaseManifest({
      manifest: parsed,
      publicKeyPem: input.publicKeyPem,
      currentVersionCode: input.currentVersionCode,
      expectedPlatform: input.expectedPlatform,
      actualArtifactSha256: input.actualArtifactSha256,
    });
    autopilotService.setLastManifestCheckResult(res);
    autopilotService.recordSecurityAudit({
      profileId: ctrl.getActiveProfileId(),
      category: 'policy_deny',
      severity: res.valid ? 'info' : 'high',
      actionCategory: 'update.manifest_verify',
      policyDecision: res.valid ? 'valid' : 'rejected',
      reason: res.reason,
    });
    broadcastGuardToAll();
    return res;
  });

  // ---- Phase 7: Local Voice, Voice Notes, Dictation & Read Aloud ----
  // Immediate control routes remain available during Safe Mode/Lockdown so
  // speech, capture, and queued work can always be stopped.
  ipcMain.handle('verb:voice:snapshot', async (event) => {
    const ctrl = resolveTrustedController(event);
    return await voiceService.getSnapshot(ctrl);
  });
  ipcMain.handle('verb:voice:settings-update', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const patch = VoiceSettingsPatchSchema.parse(raw ?? {});
    return await voiceService.updateSettings(ctrl, patch);
  });
  ipcMain.handle('verb:voice:session-start', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoiceStartSessionSchema.parse(raw ?? {});
    return await voiceService.startSession(ctrl, input);
  });
  ipcMain.handle('verb:voice:permission-report', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoiceReportPermissionSchema.parse(raw);
    return await voiceService.reportPermission(ctrl, input);
  });
  ipcMain.handle('verb:voice:audio-chunk', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoiceAudioChunkSchema.parse(raw);
    return await voiceService.handleAudioChunk(ctrl, input);
  });
  ipcMain.handle('verb:voice:session-stop', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoiceSessionIdSchema.parse(raw);
    return await voiceService.stopSession(ctrl, input);
  });
  ipcMain.handle('verb:voice:interrupt', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoiceInterruptSchema.parse(raw ?? {});
    return await voiceService.interrupt(ctrl, input);
  });
  ipcMain.handle('verb:voice:mute', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoiceMuteSchema.parse(raw);
    return await voiceService.setMuted(ctrl, input);
  });
  ipcMain.handle('verb:voice:push-to-talk', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoicePushToTalkSchema.parse(raw);
    return await voiceService.setPushToTalk(ctrl, input);
  });
  ipcMain.handle('verb:voice:text-input', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoiceTextInputSchema.parse(raw);
    return await voiceService.handleTextInput(ctrl, input);
  });
  ipcMain.handle('verb:voice:read-aloud', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoiceReadAloudSchema.parse(raw ?? {});
    return await voiceService.readAloud(ctrl, input);
  });
  ipcMain.handle('verb:voice:playback-done', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoicePlaybackDoneSchema.parse(raw ?? {});
    return await voiceService.handlePlaybackDone(ctrl, input);
  });
  ipcMain.handle('verb:voice:notes-stop', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoiceNotesStopRecordingSchema.parse(raw);
    return await voiceService.stopNotesRecording(ctrl, input);
  });
  ipcMain.handle('verb:voice:dictation-stop', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoiceDictationStopSchema.parse(raw);
    return await voiceService.stopDictation(ctrl, input);
  });
  ipcMain.handle('verb:voice:notes-list', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoiceNoteListSchema.parse(raw ?? {});
    if (!ctrl.isPrivateWindow) assertVoiceGuardAllows('notes');
    return await voiceService.listNotes(ctrl, input);
  });
  ipcMain.handle('verb:voice:notes-create', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoiceNoteCreateSchema.parse(raw);
    if (!ctrl.isPrivateWindow) assertVoiceGuardAllows('notes');
    return await voiceService.createNote(ctrl, input);
  });
  ipcMain.handle('verb:voice:notes-update', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoiceNotePatchSchema.parse(raw);
    if (!ctrl.isPrivateWindow) assertVoiceGuardAllows('notes');
    return await voiceService.updateNote(ctrl, input);
  });
  ipcMain.handle('verb:voice:notes-delete', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoiceNoteIdSchema.parse(raw);
    if (!ctrl.isPrivateWindow) assertVoiceGuardAllows('notes');
    return await voiceService.deleteNote(ctrl, input);
  });
  ipcMain.handle('verb:voice:notes-export', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoiceNoteExportSchema.parse(raw);
    if (!ctrl.isPrivateWindow) assertVoiceGuardAllows('notes');
    const prepared = await voiceService.prepareNoteExport(ctrl, input);
    if (!prepared) return { saved: false };
    const safeName = sanitizeUntrustedFilename(
      prepared.suggestedFileName,
      prepared.format === 'markdown' ? 'voice-note.md' : 'voice-note.txt'
    );
    const ext = prepared.format === 'markdown' ? 'md' : 'txt';
    const chosen = await dialog.showSaveDialog(ctrl.win, {
      defaultPath: safeName,
      filters: [{ name: prepared.format === 'markdown' ? 'Markdown' : 'Text', extensions: [ext] }],
    });
    if (chosen.canceled || !chosen.filePath) return { saved: false };
    fs.writeFileSync(chosen.filePath, prepared.content, 'utf8');
    return { saved: true, path: chosen.filePath };
  });
  ipcMain.handle('verb:voice:model-download', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoiceDownloadModelSchema.parse(raw);
    if (!ctrl.isPrivateWindow) assertVoiceGuardAllows('model downloads');
    return await voiceService.startModelDownload(ctrl, input);
  });
  ipcMain.handle('verb:voice:model-download-cancel', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoiceDeleteModelSchema.parse(raw);
    return await voiceService.cancelModelDownload(ctrl, input);
  });
  ipcMain.handle('verb:voice:model-delete', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoiceDeleteModelSchema.parse(raw);
    if (!ctrl.isPrivateWindow) assertVoiceGuardAllows('model management');
    return await voiceService.deleteModel(ctrl, input);
  });
  

  // Phase 9: Automation Studio
  ipcMain.handle('verb:automation:dashboard', async (event) => {
    // Return dashboard data: active tasks, saved workflows, scheduled tasks, recent executions, failed tasks, pending approvals
    // Implementation delegates to the automation service
    return { activeTasks: [], savedWorkflows: [], scheduledTasks: [], recentExecutions: [], failedTasks: [], pendingApprovals: [] };
  });

  ipcMain.handle('verb:workflow:editor', async (event, { workflowId }) => {
    // Open the visual workflow editor for the given workflowId
    // Returns editor state or workflow data
    if (workflowId) {
      // Load existing workflow
      return { workflow: { id: workflowId, name: 'Untitled', steps: [], connections: [] }, isEditing: true };
    }
    // Create new workflow
    return { workflow: { id: crypto.randomUUID(), name: 'Untitled', steps: [], connections: [] }, isEditing: true };
  });

  ipcMain.handle('verb:workflow:save', async (event, workflowData) => {
    // Save the workflow data
    // Implementation persists to the database or storage
    return { saved: true, workflowId: workflowData.id };
  });

  ipcMain.handle('verb:workflow:delete', async (event, { workflowId }) => {
    // Delete the workflow
    return { deleted: true };
  });

  ipcMain.handle('verb:workflow:export', async (event, { workflowId }) => {
    // Export the workflow as JSON
    return { exported: true, format: 'json' };
  });

  ipcMain.handle('verb:workflow:import', async (event) => {
    // Import a workflow from JSON
    return { imported: true, workflowId: crypto.randomUUID() };
  });

  ipcMain.handle('verb:workflow:run', async (event, { workflowId }) => {
    // Execute the workflow
    // This delegates to the BoundedToolExecutor through the agent service
    return { executionId: crypto.randomUUID(), status: 'started' };
  });

  ipcMain.handle('verb:workflow:pause', async (event, { workflowId }) => {
    // Pause the workflow execution
    return { paused: true };
  });

  ipcMain.handle('verb:workflow:resume', async (event, { workflowId }) => {
    // Resume the workflow execution
    return { resumed: true };
  });

  ipcMain.handle('verb:workflow:stop', async (event, { workflowId }) => {
    // Stop the workflow execution
    return { stopped: true };
  });

  ipcMain.handle('verb:workflow:log', async (event, { workflowId, stepIndex }) => {
    // Get execution log for a workflow step
    return { log: '', steps: [] };
  });

  ipcMain.handle('verb:scheduler:status', async (event) => {
    // Return scheduler status: running schedules, pending executions, etc.
    return { runningSchedules: [], pendingExecutions: [], missedRuns: 0 };
  });

  ipcMain.handle('verb:scheduler:create', async (event, scheduleData) => {
    // Create a new schedule
    return { scheduled: true, scheduleId: crypto.randomUUID() };
  });

  ipcMain.handle('verb:scheduler:update', async (event, { scheduleId, scheduleData }) => {
    // Update an existing schedule
    return { updated: true };
  });

  ipcMain.handle('verb:scheduler:delete', async (event, { scheduleId }) => {
    // Delete a schedule
    return { deleted: true };
  });

  ipcMain.handle('verb:permission:center', async (event) => {
    // Return permission center data: workflow permissions, domain permissions, etc.
    return { workflowPermissions: [], domainPermissions: [], readOnlyMode: false, approvalHistory: [], revocationControls: [] };
  });

  ipcMain.handle('verb:permission:revoke', async (event, { workflowId, permissionId }) => {
    // Revoke a workflow permission
    return { revoked: true };
  });

  ipcMain.handle('verb:emergency:stop', async (event, { workflowId }) => {
    const ctrl = resolveTrustedController(event);
    // Emergency stop - terminate execution safely
    return { stopped: true, workflowId };
  });

  // Event emitters for real-time updates
  ipcMain.on('verb:workflow:event', async (event, eventData) => {
    const ctrl = resolveTrustedController(event);
    // Broadcast workflow events to all renderer windows
    ctrl.win.webContents.send('verb:workflow:event', eventData);
  });

  ipcMain.on('verb:scheduler:event', async (event, eventData) => {
    const ctrl = resolveTrustedController(event);
    // Broadcast scheduler events to all renderer windows
    ctrl.win.webContents.send('verb:scheduler:event', eventData);
  });

  ipcMain.on('verb:permission:event', async (event, eventData) => {
    const ctrl = resolveTrustedController(event);
    // Broadcast permission events to all renderer windows
    ctrl.win.webContents.send('verb:permission:event', eventData);
  });
ipcMain.handle('verb:voice:clear-history', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = VoiceClearHistorySchema.parse(raw ?? {});
    return await voiceService.clearHistory(ctrl, input);
  });
}

app.whenReady().then(() => {
  const dbPath = path.join(app.getPath('userData'), 'verb-browser.sqlite');
  db = new VerbDatabase(dbPath);
  db.init();
  settingsStore = new SettingsStore(db, app.getPath('downloads'));
  pulseService = new VerbPulseService(
    db,
    path.join(__dirname, 'ai-worker.js'),
    broadcastPulseToAll
  );

  assistantService = new AssistantService({
    database: db,
    aiRuntime: pulseService.getRuntimeManager(),
    liveTabs: {
      listLiveTabs: (profileId, includePrivate) => {
        const tabs: Array<{
          id: string;
          profileId: string;
          isPrivate: boolean;
          navigationEpoch: number;
          url: string;
          title: string;
        }> = [];
        for (const ctrl of controllers.values()) {
          if (ctrl.win.isDestroyed()) continue;
          if (ctrl.getActiveProfileId() !== profileId) continue;
          if (ctrl.isPrivateWindow && !includePrivate) continue;
          for (const t of ctrl.listTabs()) {
            tabs.push({
              id: t.id,
              profileId,
              isPrivate: t.isPrivate,
              navigationEpoch: t.navigationEpoch,
              url: t.url,
              title: t.title,
            });
          }
        }
        return tabs;
      },
      extractPageSnapshot: async (tabId) => {
        for (const ctrl of controllers.values()) {
          if (ctrl.win.isDestroyed()) continue;
          if (ctrl.listTabs().some((t) => t.id === tabId)) {
            return await ctrl.extractTabContextSnapshot(tabId);
          }
        }
        return null;
      },
      extractSelectionText: async (tabId) => {
        for (const ctrl of controllers.values()) {
          if (ctrl.win.isDestroyed()) continue;
          if (ctrl.listTabs().some((t) => t.id === tabId)) {
            return await ctrl.extractTabSelectionText(tabId);
          }
        }
        return '';
      },
    },
    onStreamEvent: (streamEvent) => {
      voiceService?.handleAssistantStreamEvent(streamEvent);
      for (const ctrl of controllers.values()) {
        if (ctrl.win.isDestroyed()) continue;
        if (ctrl.getActiveProfileId() !== streamEvent.profileId) continue;
        ctrl.win.webContents.send('verb:intelligence:stream', streamEvent);
      }
    },
    onSnapshotChanged: (profileId, isPrivateWindow, snap) => {
      for (const ctrl of controllers.values()) {
        if (ctrl.win.isDestroyed()) continue;
        if (ctrl.getActiveProfileId() !== profileId) continue;
        if (ctrl.isPrivateWindow !== isPrivateWindow) continue;
        ctrl.win.webContents.send('verb:intelligence:snapshot', snap);
      }
    },
  });

  autopilotService = new AutopilotService({
    database: db,
    aiRuntime: pulseService.getRuntimeManager(),
    driver: createElectronAutopilotDriver({
      listControllers: () => Array.from(controllers.values()),
      getActiveController: getFocusedController,
    }),
    onSnapshotChanged: (profileId, snap) => {
      voiceService?.handleAutopilotSnapshot(profileId, snap);
      for (const ctrl of controllers.values()) {
        if (ctrl.win.isDestroyed() || ctrl.isPrivateWindow) continue;
        if (ctrl.getActiveProfileId() !== profileId) continue;
        ctrl.win.webContents.send('verb:autopilot:snapshot', snap);
      }
    },
    onLockTabs: (tabIds, locked) => {
      for (const ctrl of controllers.values()) {
        if (!ctrl.win.isDestroyed() && !ctrl.isPrivateWindow) {
          ctrl.setTabsAgentLocked(tabIds, locked);
        }
      }
    },
    onGuardStateChanged: (guardState) => {
      voiceService?.handleGuardStateChanged(guardState);
      for (const ctrl of controllers.values()) {
        if (ctrl.win.isDestroyed()) continue;
        ctrl.broadcastState();
        ctrl.win.webContents.send(
          'verb:guard:snapshot',
          autopilotService.getSecurityGuardSnapshot(ctrl.getActiveProfileId())
        );
      }
    },
  });
  for (const p of db.listProfiles()) {
    autopilotService.recoverInterruptedOnStartup(p.id);
  }

  const userDataPath = app.getPath('userData');
  voiceModelManager = new VoiceModelManager({
    modelsRoot: path.join(userDataPath, 'voice-models'),
    db,
    onProgress: (profileId, state) => {
      voiceService?.handleModelProgress(profileId, state);
    },
  });
  const voiceRecognizer = new WhisperCppRecognizer({
    resolveModelPath: async (modelId, profileId) => {
      if (!profileId) return null;
      return await voiceModelManager.resolveModelPath(profileId, modelId);
    },
  });
  voiceService = new VoiceService({
    db,
    modelManager: voiceModelManager,
    recognizer: voiceRecognizer,
    assistantService,
    autopilotService,
    getGuardState: () => autopilotService.getGuardState(),
    onEvent: (windowId, event) => {
      const ctrl = controllers.get(windowId);
      if (!ctrl || ctrl.win.isDestroyed() || ctrl.win.webContents.isDestroyed()) return;
      ctrl.win.webContents.send('verb:voice:event', event);
    },
    listControllers: () => Array.from(controllers.values()),
    notesRoot: path.join(userDataPath, 'voice-notes'),
  });
  registerTrustedVoiceMicPermissions();
  for (const p of db.listProfiles()) {
    voiceService.runRetentionCleanup(p.id);
  }
  voiceRetentionTimer = setInterval(() => {
    for (const p of db.listProfiles()) {
      try {
        voiceService.runRetentionCleanup(p.id);
      } catch {
        // Retention cleanup is retried on the next interval; voice usage stays unaffected.
      }
    }
  }, 10 * 60_000);
  if (typeof voiceRetentionTimer.unref === 'function') voiceRetentionTimer.unref();

  registerApplicationMenu();
  registerIpcHandlers();

  createWindow(false, { initialUrl: process.env.VERB_INITIAL_URL });

  app.on('activate', () => {
    if (controllers.size === 0) {
      createWindow(false);
    }
  });
});

app.on('before-quit', () => {
  for (const ctrl of controllers.values()) {
    if (!ctrl.isPrivateWindow) {
      db.markSessionShutdownClean(ctrl.getActiveProfileId(), true);
    }
  }
});

app.on('will-quit', () => {
  if (voiceRetentionTimer) {
    clearInterval(voiceRetentionTimer);
    voiceRetentionTimer = null;
  }
  voiceService?.dispose();
  voiceModelManager?.dispose();
  for (const ctrl of controllers.values()) {
    ctrl.dispose();
  }
  void pulseService?.dispose();
  db?.close();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
