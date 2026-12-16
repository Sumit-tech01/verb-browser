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
    let totalPrivateKB = 0;
    let totalCpuPct = 0;
    for (const m of metrics) {
      totalWorkingSetKB += m.memory?.workingSetSize || 0;
      totalPrivateKB += m.memory?.privateBytes || 0;
      totalCpuPct += m.cpu?.percentCPUUsage || 0;
    }
    return {
      processCount: metrics.length,
      workingSetMB: Math.round((totalWorkingSetKB / 1024) * 10) / 10,
      privateMB: Math.round((totalPrivateKB / 1024) * 10) / 10,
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
  const coldDir = path.join(__dirname, '.bench-cold');
  const warmDir = path.join(__dirname, '.bench-warm');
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
    measurements: {},
  };

  try {
    // 1. Cold startup (fresh userData)
    const coldRun = await launchAndMeasureStartup(coldDir);
    results.measurements.coldStartupMs = coldRun.startupMs;
    await coldRun.app.close();

    // 2. Warm startup (reuse profile / OS file cache warm)
    const warmPre = await launchAndMeasureStartup(warmDir);
    await warmPre.app.close();
    const warmRun = await launchAndMeasureStartup(warmDir);
    results.measurements.warmStartupMs = warmRun.startupMs;

    const { app: electronApp, win: page } = warmRun;
    results.environment.electronVersion = await electronApp.evaluate(() => process.versions.electron);
    results.environment.chromiumVersion = await electronApp.evaluate(() => process.versions.chrome);

    // 3. Idle memory & CPU at New Tab (let settle 2s)
    await page.waitForTimeout(2000);
    // Call getAppMetrics twice to get fresh CPU window
    await sampleAppMetrics(electronApp);
    await page.waitForTimeout(1500);
    results.measurements.idleNewTab = await sampleAppMetrics(electronApp);

    // 4. 1 Web Tab memory
    const intentInput = page.getByLabel('Verb Intent address and command bar');
    await intentInput.fill(`${baseUrl}/?n=1`);
    await intentInput.press('Enter');
    await page.waitForTimeout(1000);
    results.measurements.oneTab = await sampleAppMetrics(electronApp);

    // 5. 5 Web Tabs memory
    for (let i = 2; i <= 5; i++) {
      await page.evaluate(
        (u) => window.verbBrowser.createTab({ url: u, activate: true }),
        `${baseUrl}/?n=${i}`
      );
      await page.waitForTimeout(350);
    }
    await page.waitForTimeout(1000);
    results.measurements.fiveTabs = await sampleAppMetrics(electronApp);

    // 6. 10 Web Tabs memory
    for (let i = 6; i <= 10; i++) {
      await page.evaluate(
        (u) => window.verbBrowser.createTab({ url: u, activate: true }),
        `${baseUrl}/?n=${i}`
      );
      await page.waitForTimeout(350);
    }
    await page.waitForTimeout(1200);
    results.measurements.tenTabs = await sampleAppMetrics(electronApp);

    // 7. Tab switching latency (average over 10 switches)
    const tabIds = await page.evaluate(async () => {
      const st = await window.verbBrowser.getState();
      return st.tabs.map((t) => t.id);
    });
    const swStart = performance.now();
    for (let i = 0; i < tabIds.length; i++) {
      await page.evaluate((id) => window.verbBrowser.switchTab(id), tabIds[i]);
    }
    results.measurements.tabSwitchAvgMs =
      Math.round(((performance.now() - swStart) / tabIds.length) * 10) / 10;

    // 8. Window resize responsiveness (3 resize cycles)
    const rStart = performance.now();
    for (const [w, h] of [
      [1100, 740],
      [1440, 900],
      [1280, 820],
    ]) {
      await electronApp.evaluate(({ BrowserWindow }, dims) => {
        BrowserWindow.getAllWindows()[0]?.setSize(dims[0], dims[1]);
      }, [w, h]);
      await page.waitForTimeout(100);
    }
    results.measurements.resizeCycleTotalMs = Math.round(performance.now() - rStart);

    // 9. Resource cleanup after closing 9 of 10 tabs
    for (let i = 1; i < tabIds.length; i++) {
      await page.evaluate((id) => window.verbBrowser.closeTab(id), tabIds[i]);
    }
    await page.waitForTimeout(1500);
    results.measurements.afterClosingNineTabs = await sampleAppMetrics(electronApp);

    // 10. Application shutdown time
    const shutStart = performance.now();
    await electronApp.close();
    results.measurements.shutdownMs = Math.round(performance.now() - shutStart);

    console.log(JSON.stringify(results, null, 2));
  } finally {
    server.close();
    fs.rmSync(coldDir, { recursive: true, force: true });
    fs.rmSync(warmDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
