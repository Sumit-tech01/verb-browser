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
const userDataDir = path.join(__dirname, '.smoke-userdata');

fs.rmSync(userDataDir, { recursive: true, force: true });
fs.mkdirSync(screenshotDir, { recursive: true });

function startTestServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      if (u.pathname === '/page1') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
<html>
  <head><title>Verb Smoke Home</title></head>
  <body style="margin:0;padding:40px;font-family:-apple-system,sans-serif;background:#161616;color:#f5f5f5;">
    <h1 style="color:#a3e635;margin-top:0;">Verb Real WebContentsView Rendering</h1>
    <p>This page is rendered inside an isolated, sandboxed Chromium WebContentsView.</p>
    <p id="api-check"></p>
    <a href="/page2" style="color:#a3e635;">Continue to Page 2</a>
    <script>
      document.getElementById('api-check').textContent = 'verbBrowser=' + typeof window.verbBrowser + ', require=' + typeof require;
    </script>
  </body>
</html>`);
        return;
      }
      if (u.pathname === '/page2') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><html><head><title>Verb Page Two</title></head><body style="padding:40px;font-family:sans-serif;"><h1>Page Two</h1></body></html>');
        return;
      }
      if (u.pathname === '/set-cookie') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Set-Cookie': 'verb_smoke_cookie=persisted_123; Path=/; SameSite=Lax',
        });
        res.end('<!doctype html><html><head><title>Cookie Set</title></head><body>Cookie set</body></html>');
        return;
      }
      if (u.pathname === '/check-cookie') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><html><head><title>Cookie Check</title></head><body><pre id="c">${req.headers.cookie || 'none'}</pre></body></html>`);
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
  // On macOS, BrowserWindow.capturePage() captures chrome renderer only;
  // check getMediaSourceId or native screencapture by window id if available,
  // falling back to Playwright page.screenshot().
  if (process.platform === 'darwin') {
    try {
      const winHandleInfo = await electronApp.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
        if (!win) return null;
        const buf = win.getNativeWindowHandle();
        // On macOS 64-bit, NSView* pointer; BrowserWindow.getMediaSourceId() returns "window:<CGWindowID>:0"
        const mediaId = win.getMediaSourceId();
        const match = /^window:(\d+):/.exec(mediaId);
        return { cgWindowId: match ? match[1] : null, mediaId };
      });
      if (winHandleInfo?.cgWindowId) {
        execFileSync('screencapture', ['-x', '-o', '-l', winHandleInfo.cgWindowId, outFile], {
          timeout: 5000,
        });
        if (fs.existsSync(outFile) && fs.statSync(outFile).size > 1000) {
          return 'screencapture-cgwindow';
        }
      }
    } catch {
      // Fallback below if Screen Recording permission isn't granted in daemon context.
    }
  }
  await page.screenshot({ path: outFile });
  return 'playwright-page';
}

async function run() {
  const { server, baseUrl } = await startTestServer();
  let electronApp;
  const report = { checks: {}, screenshots: {} };

  try {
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
    await page.waitForTimeout(400);

    const heroText = await page.locator('h1').textContent();
    const ollamaOfflineNote = await page.locator('body').innerText();
    report.checks.startupAndNewTab = {
      passed:
        heroText?.includes('verb.') &&
        ollamaOfflineNote.includes('The browser that does.') &&
        ollamaOfflineNote.includes('Local AI offline (browsing unaffected)'),
      heroText,
    };

    report.screenshots.newTabDark = {
      path: path.join(screenshotDir, '01-newtab-dark.png'),
      method: await captureCompositeWindow(
        electronApp,
        page,
        path.join(screenshotDir, '01-newtab-dark.png')
      ),
    };

    // Navigate via Intent Bar to local webpage
    const intentInput = page.getByLabel('Verb Intent address and command bar');
    await intentInput.fill(`${baseUrl}/page1`);
    await intentInput.press('Enter');
    await page.waitForTimeout(900);

    const webCheck = await electronApp.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      const child = win?.contentView.children[0];
      if (!child) return { hasChild: false };
      const wc = child.webContents;
      const bodyText = await wc.executeJavaScript('document.body.innerText');
      return {
        hasChild: true,
        url: wc.getURL(),
        title: wc.getTitle(),
        bodyText,
      };
    });

    report.checks.webContentsRenderingAndIsolation = {
      passed:
        webCheck.hasChild === true &&
        webCheck.title === 'Verb Smoke Home' &&
        webCheck.bodyText?.includes('verbBrowser=undefined, require=undefined'),
      details: webCheck,
    };

    report.screenshots.webHorizontalDark = {
      path: path.join(screenshotDir, '02-web-horizontal-dark.png'),
      method: await captureCompositeWindow(
        electronApp,
        page,
        path.join(screenshotDir, '02-web-horizontal-dark.png')
      ),
    };

    // Test deterministic Tier 1 commands without LLM: vertical tabs + light theme
    await intentInput.fill('use vertical tabs');
    await intentInput.press('Enter');
    await page.waitForTimeout(300);

    await intentInput.fill('enable light mode');
    await intentInput.press('Enter');
    await page.waitForTimeout(400);

    const themeAttr = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    const hasVerticalAside = (await page.locator('aside[aria-label="Vertical tabs"]').count()) === 1;
    report.checks.tier1CommandsLayoutAndTheme = {
      passed: themeAttr === 'light' && hasVerticalAside,
      details: { themeAttr, hasVerticalAside },
    };

    report.screenshots.verticalLight = {
      path: path.join(screenshotDir, '03-vertical-light.png'),
      method: await captureCompositeWindow(
        electronApp,
        page,
        path.join(screenshotDir, '03-vertical-light.png')
      ),
    };

    // Switch back to dark mode + horizontal for error & private checks
    await intentInput.fill('enable dark mode');
    await intentInput.press('Enter');
    await intentInput.fill('use horizontal tabs');
    await intentInput.press('Enter');
    await page.waitForTimeout(250);

    // Website Error Screen check (unreachable port 1)
    await intentInput.fill('http://127.0.0.1:1');
    await intentInput.press('Enter');
    await page.waitForSelector('text=This webpage could not be loaded', { timeout: 6000 });
    const errText = await page.locator('body').innerText();
    report.checks.websiteErrorScreen = {
      passed: errText.includes('This webpage could not be loaded') && errText.includes('Retry'),
    };

    report.screenshots.websiteError = {
      path: path.join(screenshotDir, '04-website-error.png'),
      method: await captureCompositeWindow(
        electronApp,
        page,
        path.join(screenshotDir, '04-website-error.png')
      ),
    };

    // Unsupported AI request must not silently execute unrelated search
    await intentInput.fill('Summarize this webpage');
    await intentInput.press('Enter');
    await page.waitForTimeout(300);
    const aiNoticeVisible = await page
      .locator('text=AI Intelligence and Autopilot execution arrive in Phases 3–5')
      .isVisible();
    report.checks.unsupportedAiGuard = { passed: aiNoticeVisible };

    // Persistent vs Private window cookie isolation
    await intentInput.fill(`${baseUrl}/set-cookie`);
    await intentInput.press('Enter');
    await page.waitForTimeout(500);

    await intentInput.fill('open a private window');
    await intentInput.press('Enter');
    await page.waitForTimeout(900);

    const winCount = await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
    const privCookieResult = await electronApp.evaluate(async ({ BrowserWindow }, target) => {
      const wins = BrowserWindow.getAllWindows();
      const privWin = wins.find((w) => w.getTitle().includes('Private'));
      if (!privWin) return { foundPrivateWindow: false };
      await privWin.webContents.executeJavaScript(
        `window.verbBrowser.submitIntent(${JSON.stringify(target)})`
      );
      await new Promise((r) => setTimeout(r, 700));
      const child = privWin.contentView.children[0];
      const text = child ? await child.webContents.executeJavaScript('document.body.innerText') : 'no-child';
      return { foundPrivateWindow: true, cookieText: text };
    }, `${baseUrl}/check-cookie`);

    report.checks.privateWindowIsolation = {
      passed:
        winCount === 2 &&
        privCookieResult.foundPrivateWindow === true &&
        privCookieResult.cookieText === 'none',
      details: { winCount, ...privCookieResult },
    };

    console.log(JSON.stringify(report, null, 2));
    const failed = Object.entries(report.checks).filter(([, v]) => !v.passed);
    if (failed.length > 0) {
      console.error('Failed smoke checks:', failed.map(([k]) => k));
      process.exitCode = 1;
    }
  } finally {
    if (electronApp) {
      await electronApp.close();
    }
    server.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
