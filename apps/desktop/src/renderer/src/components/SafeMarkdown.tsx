import React from 'react';

interface SafeMarkdownProps {
  content: string;
  onCitationClick?: (sourceLabel: string) => void;
  onOpenExternalUrl?: (url: string) => void;
}

function isSafeHttpUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function renderInlineTokens(
  text: string,
  onCitationClick?: (sourceLabel: string) => void,
  onOpenExternalUrl?: (url: string) => void
): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[Source\s+\d+\]|\[[^\]]+\]\([^)]+\))/gi;
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  let keyCounter = 0;

  while ((m = pattern.exec(text)) !== null) {
    if (m.index > lastIndex) {
      tokens.push(text.slice(lastIndex, m.index));
    }
    const token = m[0];
    keyCounter += 1;

    if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push(
        <strong key={`b-${keyCounter}`} className="font-semibold">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push(
        <code
          key={`c-${keyCounter}`}
          className="px-1 py-0.5 rounded text-[11px] font-mono bg-black/20 border border-white/10"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (/^\[Source\s+\d+\]$/i.test(token)) {
      const normalizedLabel = token.slice(1, -1).replace(/\s+/, ' ');
      tokens.push(
        <button
          key={`s-${keyCounter}`}
          type="button"
          onClick={() => onCitationClick?.(normalizedLabel)}
          className="mx-0.5 inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-mono font-semibold bg-[#A3E635]/20 text-[#A3E635] border border-[#A3E635]/40 hover:bg-[#A3E635]/30"
          title={`Inspect ${normalizedLabel}`}
        >
          {normalizedLabel}
        </button>
      );
    } else {
      const linkMatch = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token);
      if (linkMatch) {
        const label = linkMatch[1]!;
        const safe = isSafeHttpUrl(linkMatch[2]!);
        if (safe) {
          tokens.push(
            <button
              key={`l-${keyCounter}`}
              type="button"
              onClick={() => onOpenExternalUrl?.(safe)}
              className="underline text-[#A3E635] hover:opacity-80 break-all text-left"
              title={`Open ${safe}`}
            >
              {label}
            </button>
          );
        } else {
          tokens.push(
            <span key={`u-${keyCounter}`} className="text-amber-400">
              {label} [blocked link]
            </span>
          );
        }
      } else {
        tokens.push(token);
      }
    }

    lastIndex = m.index + token.length;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }
  return tokens;
}

export function SafeMarkdown({
  content,
  onCitationClick,
  onOpenExternalUrl,
}: SafeMarkdownProps) {
  const lines = content.split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    blockKey += 1;

    // Fenced code blocks
    if (line.trim().startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? '').trim().startsWith('```')) {
        codeLines.push(lines[i]!);
        i += 1;
      }
      i += 1;
      blocks.push(
        <pre
          key={`code-${blockKey}`}
          className="my-2 p-2.5 rounded-lg bg-black/30 border border-white/10 overflow-x-auto text-[11px] font-mono leading-relaxed"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    // Markdown table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|/.test(lines[i + 1] ?? '')
    ) {
      const parseCells = (row: string) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());

      const headers = parseCells(line);
      i += 2; // skip header + separator
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? '').includes('|')) {
        rows.push(parseCells(lines[i]!));
        i += 1;
      }

      blocks.push(
        <div key={`tbl-${blockKey}`} className="my-2 overflow-x-auto rounded border border-[var(--verb-border)]">
          <table className="w-full text-[11px] border-collapse">
            <thead>
              <tr className="bg-[var(--verb-surface-elevated)]">
                {headers.map((h, hi) => (
                  <th
                    key={hi}
                    className="text-left px-2 py-1.5 font-semibold border-b border-[var(--verb-border)]"
                  >
                    {renderInlineTokens(h, onCitationClick, onOpenExternalUrl)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className="border-t border-[var(--verb-border)]">
                  {headers.map((_, ci) => (
                    <td key={ci} className="px-2 py-1.5 align-top">
                      {renderInlineTokens(r[ci] ?? '', onCitationClick, onOpenExternalUrl)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const cls =
        level === 1
          ? 'text-sm font-bold mt-2 mb-1'
          : level === 2
            ? 'text-[13px] font-semibold mt-2 mb-1'
            : 'text-xs font-semibold mt-1.5 mb-0.5';
      blocks.push(
        <div key={`h-${blockKey}`} className={cls}>
          {renderInlineTokens(headingMatch[2]!, onCitationClick, onOpenExternalUrl)}
        </div>
      );
      i += 1;
      continue;
    }

    // Bullet list
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i] ?? '')) {
        items.push((lines[i] ?? '').replace(/^\s*[-*]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${blockKey}`} className="my-1.5 pl-4 list-disc space-y-1">
          {items.map((it, idx) => (
            <li key={idx}>
              {renderInlineTokens(it, onCitationClick, onOpenExternalUrl)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Numbered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i] ?? '')) {
        items.push((lines[i] ?? '').replace(/^\s*\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${blockKey}`} className="my-1.5 pl-4 list-decimal space-y-1">
          {items.map((it, idx) => (
            <li key={idx}>
              {renderInlineTokens(it, onCitationClick, onOpenExternalUrl)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    if (!line.trim()) {
      i += 1;
      continue;
    }

    blocks.push(
      <p key={`p-${blockKey}`} className="my-1 leading-relaxed break-words">
        {renderInlineTokens(line, onCitationClick, onOpenExternalUrl)}
      </p>
    );
    i += 1;
  }

  return <div className="text-[12.5px] space-y-0.5">{blocks}</div>;
}
