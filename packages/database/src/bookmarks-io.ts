import { validateWebUrl } from '@verb/security';
import type { BookmarkFolder, BookmarkImportEntry, BookmarkImportPreview, BookmarkItem } from '@verb/shared-types';

const MAX_IMPORT_ENTRIES = 5000;

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Parses Netscape Bookmark HTML files as strictly untrusted input.
 * Rejects javascript:, file:, data:, vbscript: URLs and ignores any scripts/credentials.
 */
export function parseBookmarksHtmlPreview(
  html: string,
  existingUrls: Set<string>
): BookmarkImportPreview {
  const entries: BookmarkImportEntry[] = [];
  let totalFound = 0;
  let duplicateCount = 0;
  let rejectedUnsafeCount = 0;

  const folderStack: string[] = [];
  const tokenRegex = /<H3\b[^>]*>([\s\S]*?)<\/H3>|<\/DL>|<A\b([^>]*)>([\s\S]*?)<\/A>/gi;

  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(html)) !== null) {
    if (entries.length >= MAX_IMPORT_ENTRIES) break;

    const full = match[0];
    if (/^<H3\b/i.test(full)) {
      const folderTitle = stripHtmlTags(match[1] || '').slice(0, 120);
      if (folderTitle) {
        folderStack.push(folderTitle);
      }
      continue;
    }

    if (/^<\/DL>/i.test(full)) {
      if (folderStack.length > 0) folderStack.pop();
      continue;
    }

    // <A ...>Title</A>
    totalFound += 1;
    const attrs = match[2] || '';
    const hrefMatch = /\bHREF\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
    const rawHref = stripHtmlTags(hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? '');
    const valid = validateWebUrl(rawHref);

    if (!valid.ok || !valid.url || valid.isInternalNewTab) {
      rejectedUnsafeCount += 1;
      continue;
    }

    const title = stripHtmlTags(match[3] || '').slice(0, 240) || valid.url;
    const isDuplicate = existingUrls.has(valid.url);
    if (isDuplicate) duplicateCount += 1;

    entries.push({
      title,
      url: valid.url,
      folderTitle: folderStack[folderStack.length - 1] ?? null,
      isDuplicate,
    });
  }

  return {
    totalFound,
    validCount: entries.length,
    duplicateCount,
    rejectedUnsafeCount,
    entries,
  };
}

export function exportBookmarksToNetscapeHtml(
  bookmarks: BookmarkItem[],
  folders: BookmarkFolder[]
): string {
  const folderChildren = new Map<string | null, BookmarkFolder[]>();
  for (const f of folders) {
    const key = f.parentId ?? null;
    const arr = folderChildren.get(key) ?? [];
    arr.push(f);
    folderChildren.set(key, arr);
  }

  const bookmarksByFolder = new Map<string | null, BookmarkItem[]>();
  for (const b of bookmarks) {
    const key = b.folderId ?? null;
    const arr = bookmarksByFolder.get(key) ?? [];
    arr.push(b);
    bookmarksByFolder.set(key, arr);
  }

  const lines: string[] = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<!-- This is an automatically generated file. It will be read and overwritten. -->',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Verb Bookmarks</TITLE>',
    '<H1>Verb Bookmarks</H1>',
    '<DL><p>',
  ];

  const renderFolder = (parentId: string | null, indent: string) => {
    const subFolders = (folderChildren.get(parentId) ?? []).sort((a, b) => a.position - b.position);
    for (const f of subFolders) {
      lines.push(`${indent}<DT><H3>${escapeHtml(f.title)}</H3>`);
      lines.push(`${indent}<DL><p>`);
      renderFolder(f.id, `${indent}    `);
      lines.push(`${indent}</DL><p>`);
    }
    const items = (bookmarksByFolder.get(parentId) ?? []).sort((a, b) => a.position - b.position);
    for (const item of items) {
      const addDate = Math.floor(item.createdAt / 1000);
      lines.push(
        `${indent}<DT><A HREF="${escapeHtml(item.url)}" ADD_DATE="${addDate}">${escapeHtml(item.title)}</A>`
      );
    }
  };

  renderFolder(null, '    ');
  lines.push('</DL><p>');
  return lines.join('\n');
}

export function exportBookmarksToJson(
  bookmarks: BookmarkItem[],
  folders: BookmarkFolder[]
): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      source: 'Verb Browser',
      folders,
      bookmarks,
    },
    null,
    2
  );
}
