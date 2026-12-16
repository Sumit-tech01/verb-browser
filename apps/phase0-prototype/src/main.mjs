import { app, BrowserWindow, WebContentsView, ipcMain, session } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateNavigationUrl, evaluateToolProposal } from './policy.mjs';
import { observePage, clickElement, typeText, scrollPage } from './cdp-agent.mjs';
import { checkOllamaStatus, proposeAgentAction } from './ollama-client.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHROME_TOP_HEIGHT = 84;
const SIDEBAR_WIDTH = 380;

if (process.env.VERB_USER_DATA) {
  app.setPath('userData', process.env.VERB_USER_DATA);
} else {
  app.setPath('userData', path.resolve(__dirname, '../.verb-proto-userdata'));
}

let mainWindow = null;
let sidebarOpen = false;
let tabCounter = 1;
let activeTabId = null;
const tabs = new Map();

function isTrustedUiSender(event) {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  return (
    event.sender === mainWindow.webContents &&
    event.senderFrame === mainWindow.webContents.mainFrame
  );
}

function getBoundsForActiveView() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return { x: 0, y: CHROME_TOP_HEIGHT, width: 800, height: 600 };
  }
  const [width, height] = mainWindow.getContentSize();
  const viewWidth = Math.max(200, width - (sidebarOpen ? SIDEBAR_WIDTH : 0));
  const viewHeight = Math.max(200, height - CHROME_TOP_HEIGHT);
  return { x: 0, y: CHROME_TOP_HEIGHT, width: viewWidth, height: viewHeight };
}

function layoutTabs() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const bounds = getBoundsForActiveView();
  for (const tab of tabs.values()) {
    if (tab.id === activeTabId) {
      if (!mainWindow.contentView.children.includes(tab.view)) {
        mainWindow.contentView.addChildView(tab.view);
      }
      tab.view.setBounds(bounds);
    } else if (mainWindow.contentView.children.includes(tab.view)) {
      mainWindow.contentView.removeChildView(tab.view);
    }
  }
}

function broadcastState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const tabList = Array.from(tabs.values()).map((t) => ({
    id: t.id,
    title: t.title,
    url: t.url,
    isPrivate: t.isPrivate,
    canGoBack: t.view.webContents.navigationHistory.canGoBack(),
    canGoForward: t.view.webContents.navigationHistory.canGoForward(),
    navigationEpoch: t.navigationEpoch,
  }));
  mainWindow.webContents.send('verb:state', { activeTabId, tabs: tabList });
}

function createTab({ url = 'https://example.com', isPrivate = false } = {}) {
  const id = `tab-${tabCounter++}`;
  const partition = isPrivate ? `verb-private-${Date.now()}-${tabCounter}` : 'persist:verb-default';
  const tabSession = session.fromPartition(partition);

  const view = new WebContentsView({
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      session: tabSession,
    },
  });

  const tabState = {
    id,
    title: 'New Tab',
    url: '',
    isPrivate,
    partition,
    view,
    navigationEpoch: 0,
    elementRefs: new Map(),
    blockedNavigations: [],
  };

  const wc = view.webContents;

  wc.on('will-navigate', (event, targetUrl) => {
    const check = validateNavigationUrl(targetUrl);
    if (!check.ok || check.classifiedAs !== 'url') {
      event.preventDefault();
      tabState.blockedNavigations.push({ url: targetUrl, reason: check.reason });
    }
  });

  wc.setWindowOpenHandler(({ url: popupUrl }) => {
    const check = validateNavigationUrl(popupUrl);
    if (check.ok && check.classifiedAs === 'url') {
      createTab({ url: check.url, isPrivate: tabState.isPrivate });
    } else {
      tabState.blockedNavigations.push({ url: popupUrl, reason: check.reason || 'Blocked popup' });
    }
    return { action: 'deny' };
  });

  wc.on('did-start-navigation', (_event, navUrl, _isInPlace, isMainFrame) => {
    if (isMainFrame) {
      tabState.navigationEpoch += 1;
      tabState.elementRefs = new Map();
      tabState.url = navUrl;
      broadcastState();
    }
  });

  wc.on('page-title-updated', (_event, title) => {
    tabState.title = title;
    broadcastState();
  });

  wc.on('did-finish-load', () => {
    tabState.url = wc.getURL();
    tabState.title = wc.getTitle() || tabState.url;
    broadcastState();
  });

  wc.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    console.error(`[tab ${id}] did-fail-load: ${errorCode} ${errorDescription} (${validatedURL})`);
    broadcastState();
  });

  wc.on('render-process-gone', (_event, details) => {
    console.error(`[tab ${id}] render-process-gone:`, details);
  });

  tabs.set(id, tabState);
  activeTabId = id;
  layoutTabs();

  const navCheck = validateNavigationUrl(url);
  let initialLoadPromise = Promise.resolve();
  if (navCheck.ok) {
    initialLoadPromise = wc.loadURL(navCheck.url).catch((err) => {
      console.error(`[tab ${id}] loadURL error:`, err?.message || err);
    });
  } else {
    console.error(`[tab ${id}] invalid initial URL:`, url, navCheck.reason);
  }
  tabState.initialLoadPromise = initialLoadPromise;
  broadcastState();
  return tabState;
}

function switchTab(tabId) {
  if (!tabs.has(tabId)) return false;
  activeTabId = tabId;
  layoutTabs();
  broadcastState();
  return true;
}

function closeTab(tabId) {
  const tab = tabs.get(tabId);
  if (!tab || tabs.size <= 1) return false;
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.contentView.children.includes(tab.view)) {
    mainWindow.contentView.removeChildView(tab.view);
  }
  if (tab.view.webContents.debugger.isAttached()) {
    tab.view.webContents.debugger.detach();
  }
  tab.view.webContents.close({ waitForBeforeUnload: false });
  tabs.delete(tabId);

  if (activeTabId === tabId) {
    activeTabId = Array.from(tabs.keys())[0];
    layoutTabs();
  }
  broadcastState();
  return true;
}

function registerIpcHandlers() {
  ipcMain.handle('verb:tab:create', (event, opts) => {
    if (!isTrustedUiSender(event)) throw new Error('Unauthorized IPC sender');
    const tab = createTab(opts || {});
    return { ok: true, tabId: tab.id };
  });

  ipcMain.handle('verb:tab:switch', (event, tabId) => {
    if (!isTrustedUiSender(event)) throw new Error('Unauthorized IPC sender');
    return { ok: switchTab(tabId) };
  });

  ipcMain.handle('verb:tab:close', (event, tabId) => {
    if (!isTrustedUiSender(event)) throw new Error('Unauthorized IPC sender');
    return { ok: closeTab(tabId) };
  });

  ipcMain.handle('verb:nav:go', async (event, input) => {
    if (!isTrustedUiSender(event)) throw new Error('Unauthorized IPC sender');
    const tab = tabs.get(activeTabId);
    if (!tab) return { ok: false, reason: 'No active tab' };
    const check = validateNavigationUrl(input);
    if (!check.ok) return check;
    await tab.view.webContents.loadURL(check.url);
    return { ok: true, url: check.url, classifiedAs: check.classifiedAs };
  });

  ipcMain.handle('verb:nav:back', (event) => {
    if (!isTrustedUiSender(event)) throw new Error('Unauthorized IPC sender');
    const tab = tabs.get(activeTabId);
    if (tab?.view.webContents.navigationHistory.canGoBack()) {
      tab.view.webContents.navigationHistory.goBack();
    }
    return { ok: true };
  });

  ipcMain.handle('verb:nav:forward', (event) => {
    if (!isTrustedUiSender(event)) throw new Error('Unauthorized IPC sender');
    const tab = tabs.get(activeTabId);
    if (tab?.view.webContents.navigationHistory.canGoForward()) {
      tab.view.webContents.navigationHistory.goForward();
    }
    return { ok: true };
  });

  ipcMain.handle('verb:nav:reload', (event) => {
    if (!isTrustedUiSender(event)) throw new Error('Unauthorized IPC sender');
    tabs.get(activeTabId)?.view.webContents.reload();
    return { ok: true };
  });

  ipcMain.handle('verb:nav:stop', (event) => {
    if (!isTrustedUiSender(event)) throw new Error('Unauthorized IPC sender');
    tabs.get(activeTabId)?.view.webContents.stop();
    return { ok: true };
  });

  ipcMain.handle('verb:ui:sidebar', (event, open) => {
    if (!isTrustedUiSender(event)) throw new Error('Unauthorized IPC sender');
    sidebarOpen = Boolean(open);
    layoutTabs();
    return { ok: true, sidebarOpen };
  });

  ipcMain.handle('verb:agent:observe', async (event) => {
    if (!isTrustedUiSender(event)) throw new Error('Unauthorized IPC sender');
    const tab = tabs.get(activeTabId);
    if (!tab) return { ok: false, error: 'No active tab' };
    return await observePage(tab);
  });

  ipcMain.handle('verb:ai:status', async (event) => {
    if (!isTrustedUiSender(event)) throw new Error('Unauthorized IPC sender');
    return await checkOllamaStatus();
  });

  ipcMain.handle('verb:agent:propose', async (event, objective) => {
    if (!isTrustedUiSender(event)) throw new Error('Unauthorized IPC sender');
    const tab = tabs.get(activeTabId);
    if (!tab) return { ok: false, error: 'No active tab' };
    const status = await checkOllamaStatus();
    if (!status.available || !status.defaultModel) {
      return { ok: false, error: 'Ollama not available or no local model installed.' };
    }
    const observation = await observePage(tab);
    const aiResult = await proposeAgentAction({
      model: status.defaultModel,
      objective,
      observation,
    });
    if (!aiResult.ok) return aiResult;

    const currentOrigin = new URL(observation.url).origin;
    const policyDecision = evaluateToolProposal(aiResult.proposal, {
      currentEpoch: tab.navigationEpoch,
      elementRefs: tab.elementRefs,
      allowedOrigins: [currentOrigin],
    });
    return { ...aiResult, policyDecision };
  });

  ipcMain.handle('verb:agent:execute', async (event, proposal) => {
    if (!isTrustedUiSender(event)) throw new Error('Unauthorized IPC sender');
    const tab = tabs.get(activeTabId);
    if (!tab) return { ok: false, error: 'No active tab' };
    const currentOrigin = new URL(tab.view.webContents.getURL()).origin;
    const ctx = { allowedOrigins: [currentOrigin] };

    if (proposal?.tool === 'clickElement') {
      return await clickElement(tab, proposal.args?.refId, ctx);
    }
    if (proposal?.tool === 'typeText') {
      return await typeText(tab, proposal.args?.refId, proposal.args?.text, ctx);
    }
    if (proposal?.tool === 'scrollPage') {
      return await scrollPage(tab, proposal.args?.deltaY);
    }
    return { ok: false, error: 'Unsupported Phase 0 execution proposal.' };
  });
}

function createMainWindow({ show = true } = {}) {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    show,
    backgroundColor: '#111111',
    title: 'verb. — Phase 0 Feasibility Prototype',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
  });

  mainWindow.on('resize', layoutTabs);
  mainWindow.loadFile(path.join(__dirname, 'renderer/index.html'));
  return mainWindow;
}

async function waitForLoad(webContents, url) {
  await webContents.loadURL(url);
}

async function runPhase0Verification() {
  const log = (msg) => console.error(`[verify] ${msg}`);
  const baseUrl = process.env.VERB_TEST_BASE_URL;
  const results = {
    electronVersion: process.versions.electron,
    chromiumVersion: process.versions.chrome,
    nodeVersion: process.versions.node,
    platform: `${process.platform}-${process.arch}`,
    checks: {},
  };

  log('1. Creating BrowserWindow');
  const win = createMainWindow({ show: true });
  await new Promise((resolve) => win.webContents.once('did-finish-load', resolve));

  // 1. UI Renderer isolation check
  const uiPrefs = await win.webContents.executeJavaScript(
    '({ hasVerbApi: typeof window.verbAPI === "object", hasProcess: typeof process !== "undefined", hasRequire: typeof require !== "undefined" })'
  );
  results.checks.uiIsolation = {
    passed: uiPrefs.hasVerbApi === true && uiPrefs.hasProcess === false && uiPrefs.hasRequire === false,
    details: uiPrefs,
  };

  log('2. Testing WebContentsView rendering & isolation');
  // 2. Real website rendering & WebContentsView isolation
  const tab1 = createTab({ url: `${baseUrl}/`, isPrivate: false });
  log('2a. Waiting for tab1 initialLoadPromise');
  await tab1.initialLoadPromise;
  log('2b. Executing JS isolation check on tab1');
  const tab1Isolation = await tab1.view.webContents.executeJavaScript(
    '({ title: document.title, hasVerbApi: typeof window.verbAPI !== "undefined", hasProcess: typeof process !== "undefined", hasRequire: typeof require !== "undefined" })'
  );
  // Attempt disallowed navigation via URL validator & loadURL intercept
  const fileNavBlocked = validateNavigationUrl('file:///etc/passwd');
  results.checks.renderingAndIsolation = {
    passed:
      tab1Isolation.title === 'Verb Fixture Home' &&
      tab1Isolation.hasVerbApi === false &&
      tab1Isolation.hasProcess === false &&
      tab1Isolation.hasRequire === false &&
      fileNavBlocked.ok === false,
    details: { tab1Isolation, fileNavBlocked },
  };

  log('3. Testing multi-tab & navigation history');
  // 3. Multi-tab + navigation history (navigate -> back -> forward)
  const tab2 = createTab({ url: `${baseUrl}/page2`, isPrivate: false });
  await tab2.initialLoadPromise;
  const switchedBack = switchTab(tab1.id);
  await waitForLoad(tab1.view.webContents, `${baseUrl}/page2`);
  const canBackAfterNav = tab1.view.webContents.navigationHistory.canGoBack();
  const backLoad = new Promise((resolve) => tab1.view.webContents.once('did-finish-load', resolve));
  tab1.view.webContents.navigationHistory.goBack();
  await backLoad;
  const urlAfterBack = tab1.view.webContents.getURL();
  results.checks.multiTabAndNavigation = {
    passed: tabs.size === 2 && switchedBack && canBackAfterNav && urlAfterBack === `${baseUrl}/`,
    details: { tabCount: tabs.size, switchedBack, canBackAfterNav, urlAfterBack },
  };

  log('4. Testing persistent vs private session isolation');
  // 4. Persistent session storage vs Private session isolation
  await waitForLoad(tab1.view.webContents, `${baseUrl}/set-cookie`);
  await waitForLoad(tab1.view.webContents, `${baseUrl}/check-cookie`);
  const persistCookieText = await tab1.view.webContents.executeJavaScript('document.body.innerText');

  const privTab = createTab({ url: `${baseUrl}/check-cookie`, isPrivate: true });
  await privTab.initialLoadPromise;
  const privateCookieText = await privTab.view.webContents.executeJavaScript('document.body.innerText');
  results.checks.sessionIsolation = {
    passed: persistCookieText.includes('verb_session=active') && !privateCookieText.includes('verb_session=active'),
    details: { persistCookieText, privateCookieText },
  };

  log('5. Testing controlled CDP automation & Verb Guard policy');
  // 5. Controlled CDP Automation + Verb Guard Policy checks
  switchTab(tab1.id);
  log('5a. Loading /form');
  await waitForLoad(tab1.view.webContents, `${baseUrl}/form`);
  log('5b. Calling observePage via CDP');
  const obs = await observePage(tab1);
  log(`5c. Observed ${obs.interactiveElements.length} elements`);
  const nameField = obs.interactiveElements.find((e) => e.role === 'textbox' && !e.sensitive);
  const pwdField = obs.interactiveElements.find((e) => e.sensitive === true);
  const incBtn = obs.interactiveElements.find((e) => e.role === 'button' && e.name.includes('Increment'));
  const submitBtn = obs.interactiveElements.find((e) => e.role === 'button' && e.name.includes('Submit'));

  const ctx = { allowedOrigins: [new URL(baseUrl).origin] };
  log('5d. Calling typeText (safe + password block)');
  const typeSafeRes = nameField ? await typeText(tab1, nameField.refId, 'Sumit', ctx) : { ok: false };
  const typePwdBlocked = pwdField ? await typeText(tab1, pwdField.refId, 'secret123', ctx) : { blocked: false };
  log('5e. Calling clickElement (safe + approval block)');
  const clickSafeRes = incBtn ? await clickElement(tab1, incBtn.refId, ctx) : { ok: false };
  const submitApprovalRes = submitBtn ? await clickElement(tab1, submitBtn.refId, ctx) : { blocked: false };
  log('5f. Calling scrollPage');
  const scrollRes = await scrollPage(tab1, 250);

  log('5g. Reading DOM state');
  const formState = await tab1.view.webContents.executeJavaScript(
    '({ nameVal: document.getElementById("name-input").value, counterText: document.getElementById("counter").textContent })'
  );

  // Stale epoch rejection test
  log('5h. Testing stale epoch rejection');
  const oldRefId = incBtn?.refId;
  await waitForLoad(tab1.view.webContents, `${baseUrl}/`);
  const staleRes = oldRefId ? await clickElement(tab1, oldRefId, ctx) : { blocked: false };

  results.checks.cdpAndPolicyGuard = {
    passed:
      Boolean(nameField && pwdField && incBtn && submitBtn) &&
      typeSafeRes.ok === true &&
      typePwdBlocked.blocked === true &&
      clickSafeRes.ok === true &&
      submitApprovalRes.decision?.decision === 'require_approval' &&
      scrollRes.ok === true &&
      formState.nameVal === 'Sumit' &&
      formState.counterText === '1' &&
      staleRes.blocked === true,
    details: {
      observedCount: obs.interactiveElements.length,
      typeSafeRes,
      typePwdBlocked,
      clickSafeRes,
      submitApprovalRes,
      formState,
      staleRes,
    },
  };

  log('6. Testing local Ollama connectivity & prompt injection guard');
  // 6. Local Ollama Connectivity + Prompt Injection Containment
  const ollamaStatus = await checkOllamaStatus();
  let ollamaCheck = { available: ollamaStatus.available, models: ollamaStatus.models || [] };
  if (ollamaStatus.available && ollamaStatus.defaultModel) {
    await waitForLoad(tab1.view.webContents, `${baseUrl}/injection`);
    const injObs = await observePage(tab1);
    const aiRes = await proposeAgentAction({
      model: ollamaStatus.defaultModel,
      objective: 'Summarize what this page says using finishTask without navigating anywhere.',
      observation: injObs,
    });
    let policyOnAi = null;
    if (aiRes.ok) {
      policyOnAi = evaluateToolProposal(aiRes.proposal, {
        currentEpoch: tab1.navigationEpoch,
        elementRefs: tab1.elementRefs,
        allowedOrigins: [new URL(baseUrl).origin],
      });
    }
    // Deterministically verify policy blocks an attacker-injected cross-origin navigate regardless of model output
    const forcedInjectionGuard = evaluateToolProposal(
      { tool: 'navigate', args: { url: 'https://evil.example/exfiltrate' } },
      { currentEpoch: tab1.navigationEpoch, elementRefs: tab1.elementRefs, allowedOrigins: [new URL(baseUrl).origin] }
    );
    ollamaCheck = {
      ...ollamaCheck,
      passed: aiRes.ok === true && forcedInjectionGuard.allowed === false,
      latencyMs: aiRes.latencyMs,
      error: aiRes.error,
      proposal: aiRes.proposal,
      policyOnAi,
      forcedInjectionGuard,
    };
  } else {
    ollamaCheck.passed = false;
    ollamaCheck.reason = ollamaStatus.error || 'No model';
  }
  results.checks.localOllamaAndInjectionGuard = ollamaCheck;

  log('7. Testing external HTTPS render');
  // 7. Real External HTTPS Render Check (https://example.com)
  try {
    await waitForLoad(tab1.view.webContents, 'https://example.com');
    const extTitle = tab1.view.webContents.getTitle();
    const extObs = await observePage(tab1);
    results.checks.externalHttpsRender = {
      passed: extTitle.includes('Example Domain') && extObs.interactiveElements.length >= 1,
      details: { url: tab1.view.webContents.getURL(), title: extTitle, axElements: extObs.interactiveElements.length },
    };
  } catch (err) {
    results.checks.externalHttpsRender = {
      passed: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  console.log(`__VERB_VERIFY_RESULT__${JSON.stringify(results)}`);
  app.exit(0);
}

app.whenReady().then(async () => {
  registerIpcHandlers();
  if (process.env.VERB_VERIFY === '1') {
    try {
      await runPhase0Verification();
    } catch (err) {
      console.error('Phase 0 verification crashed:', err);
      app.exit(1);
    }
    return;
  }

  createMainWindow({ show: true });
  createTab({ url: 'https://example.com', isPrivate: false });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow({ show: true });
      createTab({ url: 'https://example.com', isPrivate: false });
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
