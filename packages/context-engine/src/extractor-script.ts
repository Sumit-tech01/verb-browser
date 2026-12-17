/**
 * Application-controlled, fixed-purpose DOM extraction scripts.
 * SECURITY INVARIANT: These strings are constants owned by Verb main process.
 * Language models NEVER construct, modify, or supply scripts executed in WebContentsView.
 *
 * Explicitly excludes:
 * - password / hidden / OTP / credit-card input elements
 * - <script>, <style>, <noscript>, <template>
 * - document.cookie, localStorage, sessionStorage
 * - hidden nodes (display:none, visibility:hidden, aria-hidden="true")
 */
export const SAFE_SELECTION_SCRIPT = `(() => {
  try {
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
      const type = String(active.getAttribute('type') || '').toLowerCase();
      const auto = String(active.getAttribute('autocomplete') || '').toLowerCase();
      if (type === 'password' || type === 'hidden' || auto.includes('one-time-code') || auto.includes('cc-')) {
        return '';
      }
    }
    return String(window.getSelection ? (window.getSelection().toString() || '') : '').trim().slice(0, 12000);
  } catch {
    return '';
  }
})()`;

export const SAFE_PAGE_CONTEXT_SCRIPT = `(() => {
  try {
    const isHidden = (el) => {
      if (!el || el.nodeType !== 1) return true;
      if (el.closest('script,style,noscript,template,dialog[hidden],[hidden],[aria-hidden="true"]')) return true;
      if (el.matches('input,textarea,select')) return true;
      const cs = window.getComputedStyle(el);
      if (!cs || cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return true;
      return false;
    };

    const title = String(document.title || '').trim().slice(0, 300);
    const url = String(location.href || '');
    const selectedText = (() => {
      const active = document.activeElement;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
        const type = String(active.getAttribute('type') || '').toLowerCase();
        if (type === 'password' || type === 'hidden') return '';
      }
      return String(window.getSelection ? (window.getSelection().toString() || '') : '').trim().slice(0, 4000);
    })();

    const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
      .filter((el) => !isHidden(el))
      .map((el) => String(el.innerText || el.textContent || '').trim())
      .filter((t) => t.length > 0 && t.length <= 240)
      .slice(0, 20);

    const root = document.querySelector('article, main, [role="main"]') || document.body;
    const textChunks = [];
    let totalLen = 0;

    if (root) {
      const blocks = root.querySelectorAll('h1,h2,h3,h4,p,li,blockquote,pre,td,th,div');
      const seen = new Set();
      for (const node of blocks) {
        if (totalLen >= 18000 || textChunks.length >= 120) break;
        if (isHidden(node)) continue;
        if (
          node.tagName === 'DIV' &&
          node.querySelector('h1,h2,h3,h4,p,li,blockquote,pre,td,th,div')
        ) {
          continue;
        }
        const txt = String(node.innerText || node.textContent || '').replace(/\\s+/g, ' ').trim();
        if (txt.length < 2 || seen.has(txt)) continue;
        seen.add(txt);
        textChunks.push(txt);
        totalLen += txt.length + 1;
      }

      if (textChunks.length === 0 && !isHidden(root)) {
        const fallback = String(root.innerText || root.textContent || '').replace(/\\s+/g, ' ').trim();
        if (fallback) textChunks.push(fallback.slice(0, 18000));
      }
    }

    const links = Array.from(document.querySelectorAll('a[href]'))
      .filter((a) => !isHidden(a))
      .map((a) => ({
        text: String(a.innerText || a.textContent || '').trim().slice(0, 120),
        url: String(a.href || ''),
      }))
      .filter((l) => l.text && /^https?:\\/\\//i.test(l.url))
      .slice(0, 15);

    const metaDesc = document.querySelector('meta[name="description"]')?.getAttribute('content') || '';

    return {
      title,
      url,
      selectedText,
      headings,
      bodyText: textChunks.join('\\n'),
      links,
      description: String(metaDesc).trim().slice(0, 400),
    };
  } catch {
    return null;
  }
})()`;
