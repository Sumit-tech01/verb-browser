import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, WebContentsView, session } from 'electron';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const tempUserData = path.resolve(__dirname, '.compat-userdata');
const tempDownloadDir = path.resolve(__dirname, '.compat-downloads');

fs.rmSync(tempUserData, { recursive: true, force: true });
fs.rmSync(tempDownloadDir, { recursive: true, force: true });
fs.mkdirSync(tempDownloadDir, { recursive: true });
app.setPath('userData', tempUserData);

// Minimal valid 1-page PDF for built-in Chromium PDF viewer check.
const MINIMAL_PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000052 00000 n \n0000000101 00000 n \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n164\n%%EOF\n',
  'utf8'
);

function startLocalFixtureServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (url.pathname === '/login') {
        if (req.method === 'POST') {
          res.writeHead(302, {
            Location: '/dashboard',
            'Set-Cookie': 'verb_local_auth=user_ok; Path=/; HttpOnly; SameSite=Lax',
          });
          res.end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><html><head><title>Ordinary Auth Test</title></head><body>
          <form method="POST" action="/login">
            <input name="username" type="text" value="testuser" />
            <input name="password" type="password" value="demo" />
            <button id="login-btn" type="submit">Sign In</button>
          </form>
        </body></html>`);
        return;
      }
      if (url.pathname === '/dashboard') {
        const authed = (req.headers.cookie || '').includes('verb_local_auth=user_ok');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><html><head><title>${authed ? 'Auth Dashboard' : 'Denied'}</title></head><body>${authed ? 'Authenticated' : 'Not authenticated'}</body></html>`);
        return;
      }
      if (url.pathname === '/sample.pdf') {
        res.writeHead(200, { 'Content-Type': 'application/pdf' });
        res.end(MINIMAL_PDF);
        return;
      }
      if (url.pathname === '/download.txt') {
        res.writeHead(200, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': 'attachment; filename="verb-compat-test.txt"',
        });
        res.end('Verb download test payload');
        return;
      }
      if (url.pathname === '/capabilities') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><html><head><title>Media Capabilities</title></head><body><video id="v"></video><audio id="a"></audio></body></html>');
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

async function probeUrl(win, tabSession, targetUrl, timeoutMs = 15000) {
  const view = new WebContentsView({
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      session: tabSession,
    },
  });
  win.contentView.addChildView(view);
  view.setBounds({ x: 0, y: 0, width: 1200, height: 800 });

  const wc = view.webContents;
  let loadError = null;
  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (isMainFrame) loadError = { code, desc, url };
  });

  const startedAt = Date.now();
  try {
    try {
      await Promise.race([
        wc.loadURL(targetUrl),
        new Promise((_, reject) => setTimeout(() => reject(new Error(`Timeout after ${timeoutMs}ms`)), timeoutMs)),
      ]);
    } catch (navErr) {
      // Sites like YouTube trigger an immediate client-side redirect (?themeRefresh=1)
      // that emits ERR_ABORTED (-3) on the initial loadURL promise. Wait for the redirected load.
      if (String(navErr?.message || navErr).includes('ERR_ABORTED')) {
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 6000);
          wc.once('did-finish-load', () => {
            clearTimeout(timer);
            resolve();
          });
        });
      } else {
        throw navErr;
      }
    }
    await new Promise((r) => setTimeout(r, 1500));

    const snapshot = await wc.executeJavaScript(`(() => {
      const text = (document.body?.innerText || '').replace(/\\s+/g, ' ').trim();
      const inputs = Array.from(document.querySelectorAll('input')).map(i => ({ type: i.type, name: i.name || i.id || '' }));
      const videos = document.querySelectorAll('video').length;
      return {
        finalUrl: location.href,
        title: document.title,
        textSnippet: text.slice(0, 320),
        inputCount: inputs.length,
        hasPasswordInput: inputs.some(i => i.type === 'password'),
        hasEmailOrTextInput: inputs.some(i => i.type === 'email' || i.type === 'text'),
        videoElements: videos,
        userAgent: navigator.userAgent,
      };
    })()`);

    return {
      targetUrl,
      ok: !loadError,
      loadError,
      elapsedMs: Date.now() - startedAt,
      ...snapshot,
    };
  } catch (err) {
    return {
      targetUrl,
      ok: false,
      loadError,
      elapsedMs: Date.now() - startedAt,
      error: err instanceof Error ? err.message : String(err),
      finalUrl: wc.getURL(),
      title: wc.getTitle(),
    };
  } finally {
    win.contentView.removeChildView(view);
    wc.close({ waitForBeforeUnload: false });
  }
}

app.whenReady().then(async () => {
  const { server, baseUrl } = await startLocalFixtureServer();
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    show: true,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
  });

  const compatSession = session.fromPartition('persist:verb-compat-test');
  const results = {
    electronVersion: process.versions.electron,
    chromiumVersion: process.versions.chrome,
    platform: `${process.platform}-${process.arch}`,
    userAgent: win.webContents.getUserAgent(),
    authSites: [],
    ordinaryLocalAuth: null,
    mediaCapabilities: null,
    pdfViewer: null,
    fileDownload: null,
  };

  try {
    const urls = [
      'https://accounts.google.com/',
      'https://mail.google.com/',
      'https://github.com/login',
      'https://www.linkedin.com/login',
      'https://login.microsoftonline.com/',
      'https://www.youtube.com/',
    ];

    for (const u of urls) {
      results.authSites.push(await probeUrl(win, compatSession, u));
    }

    // Ordinary local username/password auth + session persistence check
    const authView = new WebContentsView({
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, session: compatSession },
    });
    win.contentView.addChildView(authView);
    authView.setBounds({ x: 0, y: 0, width: 1200, height: 800 });
    await authView.webContents.loadURL(`${baseUrl}/login`);
    const navDone = new Promise((resolve) => authView.webContents.once('did-finish-load', resolve));
    await authView.webContents.executeJavaScript('document.getElementById("login-btn").click()');
    await navDone;
    const postAuthTitle = authView.webContents.getTitle();
    await authView.webContents.reload();
    const afterReloadTitle = authView.webContents.getTitle();
    results.ordinaryLocalAuth = {
      passed: postAuthTitle === 'Auth Dashboard' && afterReloadTitle === 'Auth Dashboard',
      postAuthTitle,
      afterReloadTitle,
    };
    win.contentView.removeChildView(authView);
    authView.webContents.close({ waitForBeforeUnload: false });

    // Media & WebRTC capabilities check
    const capView = new WebContentsView({
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, session: compatSession },
    });
    win.contentView.addChildView(capView);
    capView.setBounds({ x: 0, y: 0, width: 1200, height: 800 });
    await capView.webContents.loadURL(`${baseUrl}/capabilities`);
    results.mediaCapabilities = await capView.webContents.executeJavaScript(`(() => {
      const v = document.getElementById('v');
      const a = document.getElementById('a');
      return {
        h264Mp4: v.canPlayType('video/mp4; codecs="avc1.42E01E"'),
        vp9Webm: v.canPlayType('video/webm; codecs="vp9"'),
        av1Mp4: v.canPlayType('video/mp4; codecs="av01.0.04M.08"'),
        aacMp4: a.canPlayType('audio/mp4; codecs="mp4a.40.2"'),
        opusWebm: a.canPlayType('audio/webm; codecs="opus"'),
        mp3: a.canPlayType('audio/mpeg'),
        hasWebRTC: typeof RTCPeerConnection === 'function',
        hasMediaDevices: Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
        hasAudioContext: typeof AudioContext === 'function',
      };
    })()`);
    win.contentView.removeChildView(capView);
    capView.webContents.close({ waitForBeforeUnload: false });

    // PDF viewer check
    const pdfView = new WebContentsView({
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, plugins: true, session: compatSession },
    });
    win.contentView.addChildView(pdfView);
    pdfView.setBounds({ x: 0, y: 0, width: 1200, height: 800 });
    await pdfView.webContents.loadURL(`${baseUrl}/sample.pdf`);
    await new Promise((r) => setTimeout(r, 600));
    results.pdfViewer = await pdfView.webContents.executeJavaScript(`(() => ({
      url: location.href,
      contentType: document.contentType,
      bodyHtml: (document.body?.innerHTML || '').slice(0, 300),
      hasEmbedOrViewer: Boolean(document.querySelector('embed, pdf-viewer, iframe')),
    }))()`);
    win.contentView.removeChildView(pdfView);
    pdfView.webContents.close({ waitForBeforeUnload: false });

    // Download test
    const dlPromise = new Promise((resolve) => {
      compatSession.once('will-download', (_event, item) => {
        const dest = path.join(tempDownloadDir, item.getFilename());
        item.setSavePath(dest);
        item.once('done', (_e, state) => {
          resolve({
            state,
            filename: item.getFilename(),
            receivedBytes: item.getReceivedBytes(),
            exists: fs.existsSync(dest),
          });
        });
      });
    });
    const dlView = new WebContentsView({
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, session: compatSession },
    });
    dlView.webContents.loadURL(`${baseUrl}/download.txt`).catch(() => {});
    results.fileDownload = await Promise.race([
      dlPromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Download timeout')), 5000)),
    ]);
    dlView.webContents.close({ waitForBeforeUnload: false });
  } finally {
    server.close();
    console.log(`__COMPAT_RESULT__${JSON.stringify(results, null, 2)}`);
    fs.rmSync(tempUserData, { recursive: true, force: true });
    fs.rmSync(tempDownloadDir, { recursive: true, force: true });
    app.exit(0);
  }
});
