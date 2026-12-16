import { describe, it, expect } from 'vitest';
import { extractAndSanitizeReaderArticle } from './index.js';

describe('@verb/reader-engine', () => {
  it('extracts article metadata and strips scripts, iframes, event handlers, and javascript: links', () => {
    const html = `<!doctype html>
<html>
  <head><title>Local AI Architecture</title></head>
  <body>
    <nav><a href="/home">Nav</a></nav>
    <article>
      <h1>Local AI Architecture in Verb</h1>
      <p class="byline">By Sumit Jagtap</p>
      <p>Building a privacy-first local AI browser requires isolating untrusted webpages from browser privileges. Every webpage contains potential prompt injection or XSS vectors that must never reach Electron IPC.</p>
      <p>Readability extracts clean prose while our strict sanitizer discards active scripts, iframes, inline handlers, and unsafe URI schemes before rendering inside the reader pane.</p>
      <script>window.__evil = true; alert(1);</script>
      <iframe src="https://evil.example/frame"></iframe>
      <p><a href="javascript:alert(1)" onclick="steal()">Bad Link</a> and <a href="/docs">Good Relative Link</a></p>
      <img src="https://example.com/diagram.png" onerror="alert(2)" alt="Diagram" />
    </article>
  </body>
</html>`;

    const res = extractAndSanitizeReaderArticle({
      html,
      url: 'https://verb.sumitjagtap.dev/blog/local-ai',
    });

    expect(res.available).toBe(true);
    expect(res.title).toContain('Local AI Architecture');
    expect(res.contentHtml).not.toContain('<script');
    expect(res.contentHtml).not.toContain('<iframe');
    expect(res.contentHtml).not.toContain('onclick');
    expect(res.contentHtml).not.toContain('onerror');
    expect(res.contentHtml).not.toContain('javascript:');
    expect(res.contentHtml).toContain('https://verb.sumitjagtap.dev/docs');
    expect(res.contentHtml).toContain('https://example.com/diagram.png');
  });

  it('reports unavailable gracefully when page lacks readable article content', () => {
    const res = extractAndSanitizeReaderArticle({
      html: '<html><body><button>Login</button></body></html>',
      url: 'https://example.com/login',
    });
    expect(res.available).toBe(false);
    expect(res.reason).toBeTruthy();
  });
});
