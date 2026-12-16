import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const desktopDir = path.join(rootDir, 'apps/desktop');
const requireFromDesktop = createRequire(path.join(desktopDir, 'package.json'));
const { _electron: electron } = requireFromDesktop('playwright-core');

const electronBin = path.join(desktopDir, 'node_modules/.bin/electron');
const mainEntry = path.join(desktopDir, 'out/main/index.js');

function startBenchServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      const idx = u.searchParams.get('n') || '0';
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        `<!doctype html><html><head><title>Bench Tab ${idx}</title></head><body><h1>Tab ${idx}</h1><p>${'Verb benchmark content block. '.repeat(25)}</p></body></html>`
      );
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function sampleAppMetrics(electronApp) {
  return await electronApp.evaluate(({ app }) => {
    const metrics = app.getAppMetrics();
    let totalWorkingSetKB = 0;
    let totalCpuPct = 0;
    for (const m of metrics) {
      totalWorkingSetKB += m.memory?.workingSetSize || 0;
      totalCpuPct += m.cpu?.percentCPUUsage || 0;
    }
    return {
      processCount: metrics.length,
      workingSetMB: Math.round((totalWorkingSetKB / 1024) * 10) / 10,
      cpuPercent: Math.round(totalCpuPct * 10) / 10,
    };
  });
}

async function launchAndMeasureStartup(userDataDir) {
  const t0 = performance.now();
  const app = await electron.launch({
    executablePath: electronBin,
    args: [mainEntry],
    env: {
      ...process.env,
      VERB_USER_DATA_DIR: userDataDir,
      VERB_DISABLE_OLLAMA_PROBE: '1',
    },
  });
  const win = await app.firstWindow();
  await win.waitForSelector('h1');
  const startupMs = Math.round(performance.now() - t0);
  return { app, win, startupMs };
}

async function run() {
  const { server, baseUrl } = await startBenchServer();
  const coldDir = path.join(__dirname, '.p2-bench-cold');
  const warmDir = path.join(__dirname, '.p2-bench-warm');
  fs.rmSync(coldDir, { recursive: true, force: true });
  fs.rmSync(warmDir, { recursive: true, force: true });

  const results = {
    environment: {
      platform: process.platform,
      arch: process.arch,
      osRelease: os.release(),
      cpuModel: os.cpus()[0]?.model || 'unknown',
      cpuCores: os.cpus().length,
      totalRamGB: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
      ollamaProbeDisabled: true,
    },
    databaseMeasurements: {},
    measurements: {},
  };

  try {
    // 1. Database init benchmark via Electron built-in node:sqlite
    console.error('[bench] 1. cold launch');
    const dbFile = path.join(coldDir, 'verb-browser.sqlite');
    const coldRun = await launchAndMeasureStartup(coldDir);
    results.measurements.coldStartupMs = coldRun.startupMs;
    results.databaseMeasurements.sqliteFileBytesAfterInit = fs.existsSync(dbFile)
      ? fs.statSync(dbFile).size
      : 0;
    const coldProc = coldRun.app.process();
    const coldExit = new Promise((r) => coldProc?.once('exit', r));
    coldProc?.kill('SIGKILL');
    await Promise.race([coldExit, new Promise((r) => setTimeout(r, 1500))]);

    console.error('[bench] 2. warm pre-seed launch');
    const warmPre = await launchAndMeasureStartup(warmDir);
    const warmPreProc = warmPre.app.process();
    const warmPreExit = new Promise((resolve) => warmPreProc?.once('exit', resolve));
    void warmPre.app.evaluate(({ app }) => setTimeout(() => app.quit(), 25)).catch(() => {});
    await Promise.race([warmPreExit, new Promise((r) => setTimeout(r, 4000))]);
    if (warmPreProc && !warmPreProc.killed) warmPreProc.kill('SIGKILL');

    console.error('[bench] 3. warm startup');
    const warmRun = await launchAndMeasureStartup(warmDir);
    results.measurements.warmStartupMs = warmRun.startupMs;

    const { app: electronApp, win: page } = warmRun;
    results.environment.electronVersion = await electronApp.evaluate(() => process.versions.electron);
    results.environment.chromiumVersion = await electronApp.evaluate(() => process.versions.chrome);

    console.error('[bench] 4. dbBench (seed 200 bookmarks + search + history query)');
    // Benchmark bookmark insertion & search + history query via renderer IPC
    const dbBench = await page.evaluate(async () => {
      const tSeed0 = performance.now();
      for (let i = 0; i < 200; i++) {
        await window.verbBrowser.createBookmark({
          title: `Docs Entry ${i}`,
          url: `https://docs.example.com/${i}`,
        });
      }
      const seed200BookmarksMs = Math.round(performance.now() - tSeed0);

      const tSearch0 = performance.now();
      const bmState = await window.verbBrowser.getState();
      const matches = bmState.bookmarks.filter((b) => b.title.includes('Entry 42'));
      const bookmarkFilterMs = Math.round((performance.now() - tSearch0) * 100) / 100;

      return {
        seed200BookmarksMs,
        bookmarkCount: bmState.bookmarks.length,
        bookmarkMatches: matches.length,
        bookmarkFilterMs,
      };
    });
    results.databaseMeasurements = { ...results.databaseMeasurements, ...dbBench };
    console.error('[bench] 5. idle & tabs');

    await page.waitForTimeout(1600);
    await sampleAppMetrics(electronApp);
    await page.waitForTimeout(1200);
    results.measurements.idleNewTab = await sampleAppMetrics(electronApp);

    const intentInput = page.getByLabel('Verb Intent address and command bar');
    await intentInput.fill(`${baseUrl}/?n=1`);
    await intentInput.press('Enter');
    await page.waitForTimeout(800);
    results.measurements.oneTab = await sampleAppMetrics(electronApp);

    for (let i = 2; i <= 5; i++) {
      await page.evaluate(
        (u) => window.verbBrowser.createTab({ url: u, activate: true }),
        `${baseUrl}/?n=${i}`
      );
      await page.waitForTimeout(250);
    }
    await page.waitForTimeout(800);
    results.measurements.fiveTabs = await sampleAppMetrics(electronApp);

    for (let i = 6; i <= 10; i++) {
      await page.evaluate(
        (u) => window.verbBrowser.createTab({ url: u, activate: true }),
        `${baseUrl}/?n=${i}`
      );
      await page.waitForTimeout(250);
    }
    await page.waitForTimeout(1000);
    results.measurements.tenTabs = await sampleAppMetrics(electronApp);

    const histPost = await page.evaluate(async () => {
      const t0 = performance.now();
      const entries = await window.verbBrowser.queryHistory({ search: 'Bench Tab' });
      const historySearchIpcMs = Math.round((performance.now() - t0) * 100) / 100;
      return { historySearchIpcMs, historyCount: entries.length };
    });
    results.databaseMeasurements = { ...results.databaseMeasurements, ...histPost };

    const tabIds = await page.evaluate(async () => {
      const st = await window.verbBrowser.getState();
      return st.tabs.map((t) => t.id);
    });
    const sw0 = performance.now();
    for (const id of tabIds) {
      await page.evaluate((tid) => window.verbBrowser.switchTab(tid), id);
    }
    results.measurements.tabSwitchAvgMs =
      Math.round(((performance.now() - sw0) / tabIds.length) * 10) / 10;

    await page.evaluate((pair) => window.verbBrowser.openSplitView({ rightTabId: pair[1] }), tabIds);
    await page.waitForTimeout(600);
    results.measurements.splitViewMemory = await sampleAppMetrics(electronApp);
    await page.evaluate(() => window.verbBrowser.closeSplitView());

    for (let i = 1; i < tabIds.length; i++) {
      await page.evaluate((id) => window.verbBrowser.closeTab(id), tabIds[i]);
    }
    await page.waitForTimeout(1500);
    results.measurements.afterClosingNineTabs = await sampleAppMetrics(electronApp);

    const ws0 = performance.now();
    await page.evaluate(async () => {
      const st = await window.verbBrowser.getState();
      const alt = st.workspaces.find((w) => w.id !== st.activeWorkspace.id);
      if (alt) await window.verbBrowser.switchWorkspace(alt.id);
    });
    results.measurements.workspaceSwitchMs = Math.round((performance.now() - ws0) * 10) / 10;

    const pCreated = await page.evaluate(() =>
      window.verbBrowser.createProfile({ name: 'BenchProfile', color: '#38BDF8', icon: 'user' })
    );
    const pr0 = performance.now();
    await page.evaluate((pid) => window.verbBrowser.switchProfile(pid), pCreated.profile.id);
    results.measurements.profileSwitchMs = Math.round((performance.now() - pr0) * 10) / 10;

    console.error('[bench] 6. shutdown & session restore');
    const shutProc = electronApp.process();
    const shutExit = new Promise((resolve) => shutProc?.once('exit', resolve));
    const shut0 = performance.now();
    void electronApp.evaluate(({ app }) => setTimeout(() => app.quit(), 25)).catch(() => {});
    await Promise.race([shutExit, new Promise((r) => setTimeout(r, 4000))]);
    results.measurements.shutdownMs = Math.round(performance.now() - shut0);
    if (shutProc && !shutProc.killed) shutProc.kill('SIGKILL');

    const restLaunch = await launchAndMeasureStartup(warmDir);
    results.measurements.sessionRestoreStartupMs = restLaunch.startupMs;
    const restProc = restLaunch.app.process();
    const restExit = new Promise((resolve) => restProc?.once('exit', resolve));
    restProc?.kill('SIGKILL');
    await Promise.race([restExit, new Promise((r) => setTimeout(r, 1500))]);

    console.log(JSON.stringify(results, null, 2));
  } finally {
    server.closeAllConnections?.();
    server.close();
    fs.rmSync(coldDir, { recursive: true, force: true });
    fs.rmSync(warmDir, { recursive: true, force: true });
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
