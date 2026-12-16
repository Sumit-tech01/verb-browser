import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const desktopDir = path.join(rootDir, 'apps/desktop');
const requireFromDesktop = createRequire(path.join(desktopDir, 'package.json'));
const { _electron: electron } = requireFromDesktop('playwright-core');

const electronBin = path.join(desktopDir, 'node_modules/.bin/electron');
const mainEntry = path.join(desktopDir, 'out/main/index.js');
const screenshotDir =
  process.env.VERB_SCREENSHOT_DIR ||
  path.join(rootDir, 'docs/reports/screenshots');
const userDataDir = path.join(__dirname, '.phase2-e2e-userdata');
const downloadDir = path.join(__dirname, '.phase2-e2e-downloads');

fs.rmSync(userDataDir, { recursive: true, force: true });
fs.rmSync(downloadDir, { recursive: true, force: true });
fs.mkdirSync(screenshotDir, { recursive: true });
fs.mkdirSync(downloadDir, { recursive: true });

function startPhase2TestServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      if (u.pathname === '/article') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
<html>
  <head><title>Local-First Browser Architecture</title></head>
  <body style="padding:32px;font-family:sans-serif;background:#161616;color:#f5f5f5;">
    <article>
      <h1>Local-First Browser Architecture</h1>
      <p class="byline">By Sumit Jagtap</p>
      <p>Building a local-first web browser requires separating untrusted web pages from native desktop capabilities. Every tab runs inside a sandboxed Chromium WebContentsView with strict context isolation.</p>
      <p>Verb stores bookmarks, browsing history, workspace layouts, and site permissions inside a local SQLite database without requiring cloud accounts or paid subscriptions.</p>
      <p>Reader Mode extracts readable prose using Readability and sanitizes all HTML tags before rendering inside the distraction-free reading surface.</p>
      <script>window.__readerXssExecuted = true;</script>
      <iframe src="https://evil.example/frame"></iframe>
    </article>
  </body>
</html>`);
        return;
      }

      if (u.pathname === '/second') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
<html>
  <head><title>Split Right Interactive Pane</title></head>
  <body style="padding:32px;font-family:sans-serif;background:#1c1c1c;color:#f5f5f5;">
    <h1 style="color:#a3e635;">Right Split Pane</h1>
    <button id="hit-btn" type="button" onclick="document.getElementById('hit-out').textContent='CLICKED'">Test Hit</button>
    <span id="hit-out">IDLE</span>
  </body>
</html>`);
        return;
      }

      if (u.pathname === '/secret-page') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><html><head><title>Private Secret Page</title></head><body>Secret</body></html>');
        return;
      }

      if (u.pathname === '/set-profile-cookie') {
        const who = u.searchParams.get('who') || 'personal';
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Set-Cookie': `verb_prof=${who}; Path=/; SameSite=Lax`,
        });
        res.end(`<!doctype html><html><head><title>Profile Cookie ${who}</title></head><body>Set ${who}</body></html>`);
        return;
      }

      if (u.pathname === '/check-profile-cookie') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><html><head><title>Check Cookie</title></head><body><pre id="c">${req.headers.cookie || 'none'}</pre></body></html>`);
        return;
      }

      if (u.pathname === '/download-sample') {
        res.writeHead(200, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': 'attachment; filename="verb-phase2-download.txt"',
          'Content-Length': '28',
        });
        res.end('Verb Phase 2 Download Check!');
        return;
      }

      res.writeHead(404);
      res.end('Not found');
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function captureCompositeWindow(electronApp, page, outFile) {
  if (process.platform === 'darwin') {
    try {
      const cgWindowId = await electronApp.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
        if (!win) return null;
        const m = /^window:(\d+):/.exec(win.getMediaSourceId());
        return m ? m[1] : null;
      });
      if (cgWindowId) {
        execFileSync('screencapture', ['-x', '-o', '-l', cgWindowId, outFile], { timeout: 5000 });
        if (fs.existsSync(outFile) && fs.statSync(outFile).size > 1000) {
          return 'screencapture-cgwindow';
        }
      }
    } catch {
      // Fallback below.
    }
  }
  await page.screenshot({ path: outFile });
  return 'playwright-page';
}

async function run() {
  const { server, baseUrl } = await startPhase2TestServer();
  const report = { checks: {}, screenshots: {} };
  let electronApp;

  try {
    // 1. Launch app cleanly
    electronApp = await electron.launch({
      executablePath: electronBin,
      args: [mainEntry],
      env: {
        ...process.env,
        VERB_USER_DATA_DIR: userDataDir,
        VERB_DISABLE_OLLAMA_PROBE: '1',
      },
    });

    const page = await electronApp.firstWindow();
    await page.waitForSelector('h1');
    await page.evaluate(
      (dir) => window.verbBrowser.updateSettings({ privacy: { downloadDirectory: dir } }),
      downloadDir
    );

    const intentInput = page.getByLabel('Verb Intent address and command bar');

    // 2. History recording + token stripping + Private Window exclusion
    await intentInput.fill(`${baseUrl}/article?token=supersecret123`);
    await intentInput.press('Enter');
    await page.waitForTimeout(900);

    await intentInput.fill('open a private window');
    await intentInput.press('Enter');
    await page.waitForTimeout(900);

    await electronApp.evaluate(async ({ BrowserWindow }, target) => {
      const priv = BrowserWindow.getAllWindows().find((w) => w.getTitle().includes('Private'));
      if (priv) {
        await priv.webContents.executeJavaScript(`window.verbBrowser.submitIntent(${JSON.stringify(target)})`);
        await new Promise((r) => setTimeout(r, 700));
        priv.close();
      }
    }, `${baseUrl}/secret-page`);
    await page.waitForTimeout(400);

    const historyItems = await page.evaluate(() => window.verbBrowser.queryHistory({}));
    report.checks.historyAndPrivateExclusion = {
      passed:
        historyItems.some((h) => h.url.includes('token=%5BREDACTED%5D')) &&
        !historyItems.some((h) => h.url.includes('secret-page')),
      count: historyItems.length,
    };

    // 3. Bookmarks + malicious HTML import preview + Bookmarks Bar
    await intentInput.fill('bookmark this page');
    await intentInput.press('Enter');
    await page.waitForTimeout(300);

    const importPreview = await page.evaluate(() =>
      window.verbBrowser.previewBookmarkImport(
        '<DL><p><DT><A HREF="https://developer.mozilla.org">MDN</A><DT><A HREF="javascript:alert(1)">XSS</A></DL>'
      )
    );
    const bookmarksBarVisible = await page.locator('button:has-text("Local-First Browser Architecture")').count();
    report.checks.bookmarksAndSafeImport = {
      passed:
        importPreview.validCount === 1 &&
        importPreview.rejectedUnsafeCount === 1 &&
        bookmarksBarVisible >= 1,
      importPreview,
    };

    // 4. Split-Screen Dual WebContentsView + Pointer Hit-Testing
    await page.evaluate((u) => window.verbBrowser.createTab({ url: u, activate: false }), `${baseUrl}/second`);
    await page.waitForTimeout(900);
    await intentInput.fill('split this window');
    await intentInput.press('Enter');
    await page.waitForTimeout(600);

    const splitMetrics = await electronApp.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((w) => !w.getTitle().includes('Private'));
      const children = win?.contentView.children || [];
      return {
        childViewCount: children.length,
        bounds: children.map((c) => c.getBounds()),
      };
    });

    // Click right pane button via Playwright mouse or WebContents sendInputEvent
    const rightHit = await electronApp.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((w) => !w.getTitle().includes('Private'));
      const rightView = win?.contentView.children[1];
      if (!rightView) return null;
      const box = await rightView.webContents.executeJavaScript(`(() => {
        const r = document.getElementById('hit-btn').getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      })()`);
      rightView.webContents.focus();
      rightView.webContents.sendInputEvent({ type: 'mouseDown', x: box.x, y: box.y, button: 'left', clickCount: 1 });
      rightView.webContents.sendInputEvent({ type: 'mouseUp', x: box.x, y: box.y, button: 'left', clickCount: 1 });
      await new Promise((r) => setTimeout(r, 150));
      return await rightView.webContents.executeJavaScript('document.getElementById("hit-out").textContent');
    });

    report.screenshots.splitView = {
      path: path.join(screenshotDir, '05-split-view.png'),
      method: await captureCompositeWindow(
        electronApp,
        page,
        path.join(screenshotDir, '05-split-view.png')
      ),
    };

    report.checks.splitViewDualRenderAndHitTest = {
      passed:
        splitMetrics.childViewCount === 2 &&
        splitMetrics.bounds[0].x < splitMetrics.bounds[1].x &&
        rightHit === 'CLICKED',
      details: { splitMetrics, rightHit },
    };

    await intentInput.fill('close split view');
    await intentInput.press('Enter');
    await page.waitForTimeout(300);

    // Switch back to the article tab before invoking Reader Mode
    await page.click('[role="tab"]:has-text("Local-First Browser")');
    await page.waitForTimeout(300);

    // 5. Reader Mode Extraction & Sanitization
    await intentInput.fill('open reader mode');
    await intentInput.press('Enter');
    await page.waitForSelector('text=READER', { timeout: 6000 });
    await page.evaluate(() => window.verbBrowser.updateSettings({ reader: { theme: 'sepia' } }));
    await page.waitForTimeout(300);

    const readerCheck = await page.evaluate(() => ({
      hasTitle: document.body.innerText.includes('Local-First Browser Architecture'),
      hasProse: document.body.innerText.includes('separating untrusted web pages'),
      xssDidRun: Boolean(window.__readerXssExecuted),
    }));
    report.screenshots.readerMode = {
      path: path.join(screenshotDir, '06-reader-mode.png'),
      method: await captureCompositeWindow(
        electronApp,
        page,
        path.join(screenshotDir, '06-reader-mode.png')
      ),
    };
    report.checks.readerModeSanitized = {
      passed: readerCheck.hasTitle && readerCheck.hasProse && readerCheck.xssDidRun === false,
      details: readerCheck,
    };

    await intentInput.fill('close reader mode');
    await intentInput.press('Enter');
    await page.waitForTimeout(300);

    // 6. Profile & Workspace Isolation
    await intentInput.fill(`${baseUrl}/set-profile-cookie?who=personal`);
    await intentInput.press('Enter');
    await page.waitForTimeout(600);

    const college = await page.evaluate(() =>
      window.verbBrowser.createProfile({ name: 'College', color: '#38BDF8', icon: 'book' })
    );
    await intentInput.fill('Switch to my College profile');
    await intentInput.press('Enter');
    await page.waitForTimeout(500);

    await intentInput.fill(`${baseUrl}/check-profile-cookie`);
    await intentInput.press('Enter');
    await page.waitForTimeout(700);

    const collegeCookie = await electronApp.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      const child = win?.contentView.children[0];
      return child ? await child.webContents.executeJavaScript('document.getElementById("c").textContent') : null;
    });

    // Switch back to Personal profile and verify Personal workspace & cookie remain intact
    await intentInput.fill('Switch to my Personal profile');
    await intentInput.press('Enter');
    await page.waitForTimeout(600);

    await intentInput.fill(`${baseUrl}/check-profile-cookie`);
    await intentInput.press('Enter');
    await page.waitForTimeout(700);
    const personalCookie = await electronApp.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      const child = win?.contentView.children[0];
      return child ? await child.webContents.executeJavaScript('document.getElementById("c").textContent') : null;
    });

    // Workspace switch inside Personal profile
    await intentInput.fill('Open my Research workspace');
    await intentInput.press('Enter');
    await page.waitForTimeout(400);
    const wsState = await page.evaluate(() => window.verbBrowser.getState());

    report.checks.profileAndWorkspaceIsolation = {
      passed:
        college.profile.name === 'College' &&
        collegeCookie === 'none' &&
        personalCookie?.includes('verb_prof=personal') &&
        wsState.activeWorkspace.name === 'Research',
      details: { collegeCookie, personalCookie, activeWorkspace: wsState.activeWorkspace.name },
    };

    // 7. Downloads manager + open Privacy Center screenshot
    await page.evaluate(
      (u) => window.verbBrowser.createTab({ url: u, activate: false }),
      `${baseUrl}/download-sample`
    );
    await page.waitForTimeout(1000);

    await intentInput.fill('open privacy settings');
    await intentInput.press('Enter');
    await page.getByText(/Verb Privacy Center/).waitFor({ state: 'visible', timeout: 5000 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.waitForTimeout(600);

    report.screenshots.privacyCenter = {
      path: path.join(screenshotDir, '07-privacy-center.png'),
      method: await captureCompositeWindow(
        electronApp,
        page,
        path.join(screenshotDir, '07-privacy-center.png')
      ),
    };

    const dlState = await page.evaluate(() => window.verbBrowser.getState());
    const completedDl = dlState.downloads.find((d) => d.filename === 'verb-phase2-download.txt');
    const physicalExistsBeforeRemove = Boolean(completedDl?.savePath && fs.existsSync(completedDl.savePath));
    if (completedDl) {
      await page.evaluate((id) => window.verbBrowser.downloadAction(id, 'remove'), completedDl.id);
    }
    const physicalExistsAfterRemove = Boolean(completedDl?.savePath && fs.existsSync(completedDl.savePath));

    report.checks.downloadsAndPrivacyPanel = {
      passed:
        completedDl?.state === 'completed' &&
        physicalExistsBeforeRemove &&
        physicalExistsAfterRemove,
      details: { filename: completedDl?.filename, physicalExistsAfterRemove },
    };

    // Close modal before crash test
    await page.keyboard.press('Escape');
    await page.click('button[aria-label="Close panel"]');
    await page.waitForTimeout(200);

    // 8. Controlled Crash Recovery & Lazy Tab Restoration
    await intentInput.fill('Open my Personal workspace');
    await intentInput.press('Enter');
    await page.waitForTimeout(500);
    await intentInput.fill(`${baseUrl}/article`);
    await intentInput.press('Enter');
    await page.waitForTimeout(1600); // Allow debounced session persistence

    // Force-kill Electron (SIGKILL) to simulate unexpected crash!
    const proc = electronApp.process();
    proc.kill('SIGKILL');
    await new Promise((r) => setTimeout(r, 600));
    electronApp = null;

    // Relaunch with same userDataDir -> must detect unclean exit & offer Restore Session
    electronApp = await electron.launch({
      executablePath: electronBin,
      args: [mainEntry],
      env: {
        ...process.env,
        VERB_USER_DATA_DIR: userDataDir,
        VERB_DISABLE_OLLAMA_PROBE: '1',
      },
    });
    const relaunchedPage = await electronApp.firstWindow();
    await relaunchedPage.waitForSelector('text=Verb closed unexpectedly. Restore your previous session?', {
      timeout: 7000,
    });
    await relaunchedPage.click('button:has-text("Restore Session")');
    await relaunchedPage.waitForTimeout(800);

    const restoredState = await relaunchedPage.evaluate(() => window.verbBrowser.getState());
    report.checks.crashRecoveryAndSessionRestore = {
      passed:
        restoredState.crashRecoveryAvailable === false &&
        restoredState.tabs.some((t) => t.url.includes('/article')),
      details: { restoredTabUrls: restoredState.tabs.map((t) => t.url) },
    };

    console.log(JSON.stringify(report, null, 2));
    const failed = Object.entries(report.checks).filter(([, v]) => !v.passed);
    if (failed.length > 0) {
      console.error('Failed Phase 2 E2E checks:', failed.map(([k]) => k));
      process.exitCode = 1;
    }
  } finally {
    if (electronApp) {
      try {
        electronApp.process()?.kill('SIGKILL');
      } catch {
        // Ignore if already killed.
      }
    }
    server.closeAllConnections?.();
    server.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
    fs.rmSync(downloadDir, { recursive: true, force: true });
  }
}

run()
  .then(() => {
    process.exit(process.exitCode ?? 0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
