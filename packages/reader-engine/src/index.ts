import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import sanitizeHtml from 'sanitize-html';
import { validateWebUrl } from '@verb/security';
import type { ReaderArticle } from '@verb/shared-types';

const ALLOWED_TAGS = [
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'blockquote',
  'pre',
  'code',
  'ul',
  'ol',
  'li',
  'figure',
  'figcaption',
  'img',
  'a',
  'em',
  'strong',
  'b',
  'i',
  'u',
  's',
  'sub',
  'sup',
  'hr',
  'br',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'div',
  'span',
];

/**
 * Extracts and strictly sanitizes an article from a loaded webpage HTML snapshot.
 * Never executes scripts, never loads external subresources, and never bypasses paywalls.
 */
export function extractAndSanitizeReaderArticle(params: {
  html: string;
  url: string;
  scrollRatio?: number;
}): ReaderArticle {
  const validUrl = validateWebUrl(params.url);
  if (!validUrl.ok || !validUrl.url || validUrl.isInternalNewTab) {
    return {
      available: false,
      url: params.url,
      title: 'Reader Mode Unavailable',
      byline: null,
      publishedTime: null,
      siteName: null,
      excerpt: null,
      contentHtml: '',
      scrollRatio: 0,
      reason: 'Reader mode is only available for loaded http/https webpages.',
    };
  }

  try {
    const { document } = parseHTML(params.html);
    const reader = new Readability(document as unknown as Document);
    const parsed = reader.parse();

    if (!parsed || !parsed.content || (parsed.textContent || '').trim().length < 120) {
      return {
        available: false,
        url: validUrl.url,
        title: parsed?.title || 'Reader Mode Unavailable',
        byline: null,
        publishedTime: null,
        siteName: parsed?.siteName || null,
        excerpt: null,
        contentHtml: '',
        scrollRatio: 0,
        reason: 'This page does not appear to contain a readable article.',
      };
    }

    const sanitizedHtml = sanitizeHtml(parsed.content, {
      allowedTags: ALLOWED_TAGS,
      allowedAttributes: {
        a: ['href', 'title', 'rel'],
        img: ['src', 'alt', 'title', 'width', 'height'],
        td: ['colspan', 'rowspan'],
        th: ['colspan', 'rowspan'],
      },
      allowedSchemes: ['http', 'https'],
      allowedSchemesByTag: {
        a: ['http', 'https'],
        img: ['http', 'https'],
      },
      disallowedTagsMode: 'discard',
      transformTags: {
        a: (tagName, attribs) => {
          const href = resolveSafeHref(attribs.href || '', validUrl.url!);
          if (!href) {
            return { tagName: 'span', attribs: {} };
          }
          return {
            tagName,
            attribs: {
              href,
              ...(attribs.title ? { title: attribs.title } : {}),
              rel: 'noopener noreferrer',
            },
          };
        },
        img: (tagName, attribs) => {
          const src = resolveSafeHref(attribs.src || '', validUrl.url!);
          if (!src) {
            return { tagName: 'span', attribs: {} };
          }
          return {
            tagName,
            attribs: {
              src,
              alt: attribs.alt || '',
              ...(attribs.title ? { title: attribs.title } : {}),
            },
          };
        },
      },
    });

    return {
      available: true,
      url: validUrl.url,
      title: (parsed.title || validUrl.url).trim(),
      byline: parsed.byline ? parsed.byline.trim() : null,
      publishedTime: parsed.publishedTime ? parsed.publishedTime.trim() : null,
      siteName: parsed.siteName ? parsed.siteName.trim() : null,
      excerpt: parsed.excerpt ? parsed.excerpt.trim() : null,
      contentHtml: sanitizedHtml,
      scrollRatio: params.scrollRatio ?? 0,
    };
  } catch (err) {
    return {
      available: false,
      url: validUrl.url,
      title: 'Reader Mode Unavailable',
      byline: null,
      publishedTime: null,
      siteName: null,
      excerpt: null,
      contentHtml: '',
      scrollRatio: 0,
      reason: err instanceof Error ? err.message : 'Article extraction failed.',
    };
  }
}

function resolveSafeHref(raw: string, baseUrl: string): string | null {
  try {
    const resolved = new URL(raw, baseUrl).toString();
    const check = validateWebUrl(resolved);
    return check.ok && check.url && !check.isInternalNewTab ? check.url : null;
  } catch {
    return null;
  }
}
