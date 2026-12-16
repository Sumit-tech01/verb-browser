import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const desktopDir = path.join(rootDir, 'apps/desktop');
const requireFromDesktop = createRequire(path.join(desktopDir, 'package.json'));
const { _electron: electron } = requireFromDesktop('playwright-core');

const electronBin = path.join(desktopDir, 'node_modules/.bin/electron');
const mainEntry = path.join(desktopDir, 'out/main/index.js');
const userDataDir = path.join(__dirname, '.p3-e2e-userdata');
const cachedBenchModel = path.join(
  __dirname,
  '.p3-bench-userdata/models/qwen2.5-0.5b-instruct-q4_k_m.gguf'
);
const screenshotDir = process.env.VERB_SCREENSHOT_DIR || path.join(rootDir, 'docs/reports/screenshots');

function startTestServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      if (u.pathname === '/browsing-check') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><html><head><title>Traditional Web Works</title></head><body><h1>Browsing Responsive</h1></body></html>');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><head><title>Verb E2E Host</title></head><body>OK</body></html>');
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
  fs.rmSync(userDataDir, { recursive: true, force: true });
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(screenshotDir, { recursive: true });

  const { server, baseUrl } = await startTestServer();
  const report = { checks: {}, screenshots: {} };
  let electronApp;

  try {
    electronApp = await electron.launch({
      executablePath: electronBin,
      args: [mainEntry],
      env: {
        ...process.env,
        VERB_USER_DATA_DIR: userDataDir,
      },
    });
    const page = await electronApp.firstWindow();
    await page.waitForSelector('h1');

    // 1. Traditional browsing works with AI disabled by default
    const initPulse = await page.evaluate(() => window.verbBrowser.getPulseSnapshot());
    const intentInput = page.getByLabel('Verb Intent address and command bar');
    await intentInput.fill(`${baseUrl}/browsing-check`);
    await intentInput.press('Enter');
    await page.waitForTimeout(700);
    const tabTitle = await page.evaluate(async () => {
      const s = await window.verbBrowser.getState();
      return s.tabs.find((t) => t.id === s.activeTabId)?.title;
    });
    report.checks.traditionalBrowsingWithAiDisabled = {
      passed: initPulse.settings.aiEnabled === false && tabTitle === 'Traditional Web Works',
      details: { aiEnabled: initPulse.settings.aiEnabled, tabTitle },
    };

    // 2. Open Verb Pulse via deterministic command & verify Hardware report
    await intentInput.fill('open verb pulse');
    await intentInput.press('Enter');
    await page.getByText(/Verb Pulse — Local AI Runtime/).waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(900);
    const hwSnap = await page.evaluate(() => window.verbBrowser.refreshPulseHardware());
    await page.waitForTimeout(400);

    report.screenshots.hardwareTab = {
      path: path.join(screenshotDir, '08-pulse-hardware.png'),
      method: await captureCompositeWindow(
        electronApp,
        page,
        path.join(screenshotDir, '08-pulse-hardware.png')
      ),
    };

    report.checks.hardwareDetectionAndHonestAcceleration = {
      passed:
        Boolean(hwSnap.hardware?.cpuModel) &&
        Boolean(hwSnap.hardware?.embeddedBackend.available) &&
        hwSnap.hardware?.embeddedBackend.supportsGpuOffloading === false &&
        Boolean(hwSnap.hardware?.recommendedModelId),
      details: {
        cpuModel: hwSnap.hardware?.cpuModel,
        accelerationSummary: hwSnap.hardware?.embeddedBackend.accelerationSummary,
        ollamaAvailable: hwSnap.hardware?.ollamaBackend.available,
        recommendedModelId: hwSnap.hardware?.recommendedModelId,
      },
    };

    // 3. Verify Optional Setup Wizard + Skip AI Setup
    await page.getByRole('button', { name: 'Setup Wizard (Optional)' }).click();
    await page.getByText(/Optional First-Time Local AI Setup \(Step 1 of 9\)/).waitFor({ state: 'visible' });
    await page.getByRole('button', { name: /Skip AI Setup/i }).click();
    const skippedSnap = await page.evaluate(() => window.verbBrowser.getPulseSnapshot());
    report.checks.setupWizardCanBeSkipped = {
      passed: skippedSnap.settings.setupSkipped === true && skippedSnap.settings.aiEnabled === false,
    };

    // 4. Models & Downloads tab + Download cancel cleanup + curated registry screenshot
    await page.getByRole('button', { name: 'Models & Downloads' }).click();
    await page.waitForTimeout(400);

    const dlCancelRes = await page.evaluate(async () => {
      const start = await window.verbBrowser.startModelDownload('qwen3.5-0.8b-q4_k_m');
      await new Promise((r) => setTimeout(r, 900));
      const cancel = await window.verbBrowser.controlModelDownload(start.download.id, 'cancel');
      return cancel.snapshot.downloads.find((d) => d.id === start.download.id);
    });
    const partExistsAfterCancel = fs.existsSync(
      path.join(userDataDir, 'models/.tmp/Qwen3.5-0.8B-Q4_K_M.gguf.part')
    );

    report.screenshots.modelsTab = {
      path: path.join(screenshotDir, '09-pulse-models.png'),
      method: await captureCompositeWindow(
        electronApp,
        page,
        path.join(screenshotDir, '09-pulse-models.png')
      ),
    };

    report.checks.downloadCancellationAndCleanup = {
      passed: dlCancelRes?.status === 'cancelled' && !partExistsAfterCancel,
      details: { status: dlCancelRes?.status, partExistsAfterCancel },
    };

    // 5. Real Embedded/Local Streaming Generation + Concurrent Browsing + Screenshot
    // Install cached benchmark GGUF cleanly via SQLite if present; fallback to Ollama if not cached
    let diagProvider = 'ollama';
    let diagModel = hwSnap.hardware?.ollamaBackend.models[0]?.name || '';
    if (fs.existsSync(cachedBenchModel)) {
      const dest = path.join(userDataDir, 'models/qwen2.5-0.5b-instruct-q4_k_m.gguf');
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(cachedBenchModel, dest);
      // Trigger startModelDownload on already-complete file? No, copy into .tmp part so real SHA-256 verifies & installs cleanly!
      const tmpDest = path.join(userDataDir, 'models/.tmp/qwen2.5-0.5b-instruct-q4_k_m.gguf.part');
      fs.mkdirSync(path.dirname(tmpDest), { recursive: true });
      fs.renameSync(dest, tmpDest);
      await page.evaluate(async () => {
        await window.verbBrowser.startModelDownload('qwen2.5-0.5b-instruct-q4_k_m');
        for (let i = 0; i < 30; i++) {
          await new Promise((r) => setTimeout(r, 300));
          const s = await window.verbBrowser.getPulseSnapshot();
          if (s.installedModels.some((m) => m.id === 'qwen2.5-0.5b-instruct-q4_k_m')) break;
        }
      });
      diagProvider = 'embedded';
      diagModel = 'qwen2.5-0.5b-instruct-q4_k_m';
    }

    if (!diagModel) {
      throw new Error('Neither cached GGUF nor local Ollama model is available for real generation E2E.');
    }

    await page.evaluate(
      async ({ p, m }) => {
        await window.verbBrowser.updateAiSettings({
          aiEnabled: true,
          selectedProvider: p,
          selectedModelId: m,
          operatingMode: 'eco',
          enableThinking: false,
        });
      },
      { p: diagProvider, m: diagModel }
    );

    await page.getByRole('button', { name: 'Diagnostic Runner' }).click();
    await page.waitForTimeout(300);

    // Trigger real streaming generation while simultaneously creating a new background tab cleanly
    const streamAndBrowse = await page.evaluate(async ({ p, m, url }) => {
      let reqId = '';
      let streamText = '';
      const genPromise = new Promise((resolve) => {
        const unsub = window.verbBrowser.onDiagnosticChunk((ev) => {
          if (reqId && ev.requestId !== reqId) return;
          if (ev.phase === 'delta' && ev.delta) streamText += ev.delta;
          if (ev.phase === 'done') {
            unsub();
            resolve({ ok: true, text: ev.fullText || streamText, stats: ev.stats });
          } else if (ev.phase === 'error' || ev.phase === 'cancelled') {
            unsub();
            resolve({ ok: false, error: ev.error || ev.phase, stats: ev.stats });
          }
        });
        window.verbBrowser
          .startDiagnosticPrompt({
            prompt: 'Explain why local AI keeps browser passwords safer in two brief sentences.',
            provider: p,
            modelId: m,
            structuredMode: 'text',
          })
          .then((r) => {
            reqId = r.requestId;
          });
      });

      const tabCreated = await window.verbBrowser.createTab({ url, activate: false });
      const genRes = await genPromise;
      return { tabCreated: Boolean(tabCreated.tabId), genRes };
    }, { p: diagProvider, m: diagModel, url: `${baseUrl}/concurrent` });

    await page.waitForTimeout(400);
    report.screenshots.diagnosticTab = {
      path: path.join(screenshotDir, '10-pulse-diagnostic.png'),
      method: await captureCompositeWindow(
        electronApp,
        page,
        path.join(screenshotDir, '10-pulse-diagnostic.png')
      ),
    };

    report.checks.realStreamingAndConcurrentBrowsing = {
      passed:
        streamAndBrowse.tabCreated &&
        streamAndBrowse.genRes.ok &&
        Boolean(streamAndBrowse.genRes.text?.trim()),
      details: {
        provider: diagProvider,
        model: diagModel,
        ttftMs: streamAndBrowse.genRes.stats?.ttftMs,
        totalMs: streamAndBrowse.genRes.stats?.totalDurationMs,
        tokensPerSec: streamAndBrowse.genRes.stats?.tokensPerSec,
      },
    };

    // 6. Unload model cleanly
    const afterUnload = await page.evaluate(() => window.verbBrowser.unloadAiModel());
    report.checks.modelUnloadClean = {
      passed: afterUnload.runtimeStatus.loadedModelId === null,
    };

    // 7. UtilityProcess worker crash isolation & recovery
    // Ensure worker is started via embedded probe, then kill the verb-ai-worker OS process with SIGKILL
    await page.evaluate(() => window.verbBrowser.refreshPulseHardware());
    const workerPids = await electronApp.evaluate(({ app }) =>
      app
        .getAppMetrics()
        .filter((m) => m.name === 'verb-ai-worker' || m.type === 'Utility')
        .filter((m) => !String(m.name || '').includes('Network'))
        .map((m) => m.pid)
    );
    for (const pid of workerPids) {
      process.kill(pid, 'SIGKILL');
    }
    await page.waitForTimeout(500);
    const afterCrash = await page.evaluate(() => window.verbBrowser.getPulseSnapshot());
    const recoveredSnap = await page.evaluate(() => window.verbBrowser.refreshPulseHardware());
    const browserStillWorks = await page.evaluate(() =>
      window.verbBrowser.createTab({ url: 'about:blank', activate: false })
    );

    report.checks.workerCrashSurvivalAndRecovery = {
      passed:
        workerPids.length > 0 &&
        afterCrash.runtimeStatus.workerCrashCount >= 1 &&
        recoveredSnap.hardware?.embeddedBackend.available === true &&
        Boolean(browserStillWorks.tabId),
      details: {
        killedWorkerPids: workerPids,
        crashCount: recoveredSnap.runtimeStatus.workerCrashCount,
        recoveredState: recoveredSnap.runtimeStatus.workerState,
      },
    };

    // 8. Security: Private Window lockdown + Path traversal/unknown model rejection
    const privWinPromise = electronApp.waitForEvent('window');
    await page.evaluate(() => window.verbBrowser.openPrivateWindow());
    const privWin = await privWinPromise;
    await privWin.waitForSelector('h1', { timeout: 5000 });
    const privDiagErr = await privWin.evaluate(async () => {
      try {
        await window.verbBrowser.startDiagnosticPrompt({ prompt: 'leak test' });
        return null;
      } catch (e) {
        return String(e);
      }
    });
    const badModelErr = await page.evaluate(async () => {
      try {
        await window.verbBrowser.startModelDownload('../../etc/passwd');
        return null;
      } catch (e) {
        return String(e);
      }
    });
    report.checks.securityGuards = {
      passed:
        Boolean(privDiagErr && privDiagErr.includes('Private Window')) &&
        Boolean(badModelErr && badModelErr.includes('Unknown or unverified')),
      details: { privDiagErr, badModelErr },
    };

    console.log(JSON.stringify(report, null, 2));
  } finally {
    const proc = electronApp?.process();
    if (proc) proc.kill('SIGKILL');
    server.closeAllConnections?.();
    server.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
