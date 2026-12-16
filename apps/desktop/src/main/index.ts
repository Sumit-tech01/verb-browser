import { app, ipcMain, Menu } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isTrustedChromeSender } from '@verb/security';
import { SessionManager } from '@verb/session-manager';
import {
  AssignGroupInputSchema,
  CreateGroupInputSchema,
  CreateTabInputSchema,
  FindInputSchema,
  NavigateInputSchema,
  OverlayBoundsInputSchema,
  PermissionDecisionSchema,
  ReorderTabInputSchema,
  TabIdInputSchema,
  ToggleGroupCollapseSchema,
  UpdateSettingsSchema,
  ZoomActionSchema,
} from '@verb/shared-types';
import { BrowserWindowController, resolveDesktopPaths } from './browser-controller.js';
import { SettingsStore } from './settings-store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

if (process.env.VERB_USER_DATA_DIR) {
  app.setPath('userData', process.env.VERB_USER_DATA_DIR);
}

const controllers = new Map<number, BrowserWindowController>();
let settingsStore: SettingsStore;
const sessionManager = new SessionManager();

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

function createWindow(isPrivateWindow: boolean, initialUrl?: string): BrowserWindowController {
  const paths = resolveDesktopPaths(__dirname);
  const ctrl = new BrowserWindowController({
    isPrivateWindow,
    initialUrl,
    preloadPath: paths.preloadPath,
    rendererHtmlPath: paths.rendererHtmlPath,
    rendererDevUrl: paths.rendererDevUrl,
    settingsStore,
    sessionManager,
    onOpenPrivateWindow: () => {
      createWindow(true);
    },
    onClosed: (winId) => {
      controllers.delete(winId);
    },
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
        {
          label: 'New Tab',
          accelerator: 'CmdOrCtrl+T',
          click: () => getFocusedController()?.createTab(),
        },
        {
          label: 'New Private Window',
          accelerator: 'CmdOrCtrl+Shift+N',
          click: () => createWindow(true),
        },
        {
          label: 'Reopen Closed Tab',
          accelerator: 'CmdOrCtrl+Shift+T',
          click: () => getFocusedController()?.reopenClosedTab(),
        },
        {
          label: 'Close Tab',
          accelerator: 'CmdOrCtrl+W',
          click: () => getFocusedController()?.executeDeterministicCommand('close_tab'),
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
          click: () => getFocusedController()?.executeDeterministicCommand('focus_find'),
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
          label: 'Reload',
          accelerator: 'CmdOrCtrl+R',
          click: () => getFocusedController()?.reload(),
        },
        { type: 'separator' },
        {
          label: 'Zoom In',
          accelerator: 'CmdOrCtrl+=',
          click: () => getFocusedController()?.setZoom('in'),
        },
        {
          label: 'Zoom Out',
          accelerator: 'CmdOrCtrl+-',
          click: () => getFocusedController()?.setZoom('out'),
        },
        {
          label: 'Reset Zoom',
          accelerator: 'CmdOrCtrl+0',
          click: () => getFocusedController()?.setZoom('reset'),
        },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'History',
      submenu: [
        {
          label: 'Back',
          accelerator: isMac ? 'Cmd+[' : 'Alt+Left',
          click: () => getFocusedController()?.goBack(),
        },
        {
          label: 'Forward',
          accelerator: isMac ? 'Cmd+]' : 'Alt+Right',
          click: () => getFocusedController()?.goForward(),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerIpcHandlers(): void {
  ipcMain.handle('verb:state:get', (event) => {
    return resolveTrustedController(event).getState();
  });

  ipcMain.handle('verb:tab:create', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const input = CreateTabInputSchema.parse(raw ?? {});
    return { tabId: ctrl.createTab(input) };
  });

  ipcMain.handle('verb:tab:switch', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { tabId } = TabIdInputSchema.parse(raw);
    return { ok: ctrl.switchTab(tabId) };
  });

  ipcMain.handle('verb:tab:close', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { tabId } = TabIdInputSchema.parse(raw);
    ctrl.closeTab(tabId);
    return { ok: true };
  });

  ipcMain.handle('verb:tab:duplicate', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { tabId } = TabIdInputSchema.parse(raw);
    return { tabId: ctrl.duplicateTab(tabId) };
  });

  ipcMain.handle('verb:tab:reopen', (event) => {
    const ctrl = resolveTrustedController(event);
    return { tabId: ctrl.reopenClosedTab() };
  });

  ipcMain.handle('verb:tab:pin', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { tabId } = TabIdInputSchema.parse(raw);
    ctrl.togglePinTab(tabId);
    return { ok: true };
  });

  ipcMain.handle('verb:tab:reorder', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { tabId, targetIndex } = ReorderTabInputSchema.parse(raw);
    ctrl.reorderTab(tabId, targetIndex);
    return { ok: true };
  });

  ipcMain.handle('verb:group:create', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { title, color, tabId } = CreateGroupInputSchema.parse(raw);
    ctrl.createGroup(title, color, tabId);
    return { ok: true };
  });

  ipcMain.handle('verb:group:assign', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { tabId, groupId } = AssignGroupInputSchema.parse(raw);
    ctrl.assignGroup(tabId, groupId);
    return { ok: true };
  });

  ipcMain.handle('verb:group:toggle-collapse', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { groupId } = ToggleGroupCollapseSchema.parse(raw);
    ctrl.toggleGroupCollapsed(groupId);
    return { ok: true };
  });

  ipcMain.handle('verb:intent:submit', async (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { input, tabId } = NavigateInputSchema.parse(raw);
    return await ctrl.submitIntent(input, tabId);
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

  ipcMain.handle('verb:nav:zoom', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { direction } = ZoomActionSchema.parse(raw);
    return { zoomFactor: ctrl.setZoom(direction) };
  });

  ipcMain.handle('verb:find:search', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { query, forward, findNext } = FindInputSchema.parse(raw);
    ctrl.findInPage(query, forward ?? true, findNext ?? false);
    return { ok: true };
  });

  ipcMain.handle('verb:find:close', (event) => {
    resolveTrustedController(event).closeFind();
    return { ok: true };
  });

  ipcMain.handle('verb:permission:resolve', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const { promptId, allow } = PermissionDecisionSchema.parse(raw);
    return { ok: ctrl.resolvePermission(promptId, allow) };
  });

  ipcMain.handle('verb:settings:update', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const patch = UpdateSettingsSchema.parse(raw);
    ctrl.updateSettings(patch);
    return { ok: true };
  });

  ipcMain.handle('verb:ui:insets', (event, raw) => {
    const ctrl = resolveTrustedController(event);
    const insets = OverlayBoundsInputSchema.parse(raw);
    ctrl.setLayoutInsets(insets);
    return { ok: true };
  });

  ipcMain.handle('verb:window:private', (event) => {
    resolveTrustedController(event);
    const win = createWindow(true);
    return { windowId: win.windowId };
  });

  ipcMain.handle('verb:window:fullscreen', (event) => {
    const ctrl = resolveTrustedController(event);
    ctrl.executeDeterministicCommand('toggle_fullscreen');
    return { ok: true };
  });
}

app.whenReady().then(() => {
  settingsStore = new SettingsStore(app.getPath('userData'));
  registerApplicationMenu();
  registerIpcHandlers();

  createWindow(false, process.env.VERB_INITIAL_URL);

  app.on('activate', () => {
    if (controllers.size === 0) {
      createWindow(false);
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
