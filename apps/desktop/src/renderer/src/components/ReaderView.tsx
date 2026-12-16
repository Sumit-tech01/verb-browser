import { useEffect, useRef } from 'react';
import { ExternalLink, X } from 'lucide-react';
import type { ReaderArticle, ReaderSettings, ReaderTheme } from '@verb/shared-types';

interface ReaderViewProps {
  article: ReaderArticle;
  settings: ReaderSettings;
}

const THEME_STYLES: Record<ReaderTheme, { bg: string; fg: string; muted: string; border: string }> = {
  dark: { bg: '#111111', fg: '#F5F5F5', muted: '#9CA3AF', border: '#2A2A2A' },
  light: { bg: '#F5F5F5', fg: '#111111', muted: '#525252', border: '#D4D4D4' },
  sepia: { bg: '#F4ECD8', fg: '#3B2F2F', muted: '#6E5A4F', border: '#DDD0B8' },
};

export function ReaderView({ article, settings }: ReaderViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const saveTimerRef = useRef<number | null>(null);
  const palette = THEME_STYLES[settings.theme] ?? THEME_STYLES.dark;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !article.available || article.scrollRatio <= 0) return;
    const maxScroll = el.scrollHeight - el.clientHeight;
    if (maxScroll > 0) {
      el.scrollTop = Math.round(maxScroll * article.scrollRatio);
    }
  }, [article.url, article.available, article.scrollRatio]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el || !article.available) return;
    const maxScroll = el.scrollHeight - el.clientHeight;
    if (maxScroll <= 0) return;
    const ratio = el.scrollTop / maxScroll;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void window.verbBrowser.saveReaderScroll(article.url, ratio);
    }, 350);
  };

  if (!article.available) {
    return (
      <div
        className="flex-1 flex items-center justify-center p-8"
        style={{ backgroundColor: 'var(--verb-bg)', color: 'var(--verb-text)' }}
      >
        <div
          className="max-w-md w-full rounded-xl border p-6 space-y-4"
          style={{ backgroundColor: 'var(--verb-surface)', borderColor: 'var(--verb-border)' }}
        >
          <h2 className="text-base font-semibold">Reader Mode Unavailable</h2>
          <p className="text-xs text-[var(--verb-text-muted)]">
            {article.reason || 'This webpage could not be converted into a clean article view.'}
          </p>
          <button
            type="button"
            onClick={() => void window.verbBrowser.closeReaderMode()}
            className="h-8 px-3 rounded-md bg-[#A3E635] text-[#111111] font-semibold text-xs"
          >
            Return to Original Webpage
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="flex-1 flex flex-col min-h-0"
      style={{ backgroundColor: palette.bg, color: palette.fg }}
    >
      <div
        className="h-[42px] shrink-0 flex items-center justify-between px-4 border-b text-xs"
        style={{ borderColor: palette.border }}
      >
        <div className="flex items-center gap-3">
          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#A3E635] text-[#111111] font-semibold">
            READER
          </span>
          <div className="flex items-center gap-1">
            {(['dark', 'light', 'sepia'] as ReaderTheme[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => void window.verbBrowser.updateSettings({ reader: { theme: t } })}
                className={`px-2 py-1 rounded border capitalize ${
                  settings.theme === t ? 'border-[#A3E635] font-semibold' : 'opacity-70'
                }`}
                style={{ borderColor: settings.theme === t ? '#A3E635' : palette.border }}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 ml-2">
            <button
              type="button"
              onClick={() =>
                void window.verbBrowser.updateSettings({
                  reader: { fontSizePx: Math.max(12, settings.fontSizePx - 2) },
                })
              }
              className="px-2 py-1 rounded border"
              style={{ borderColor: palette.border }}
              title="Decrease font size"
            >
              A-
            </button>
            <span className="font-mono text-[11px] px-1">{settings.fontSizePx}px</span>
            <button
              type="button"
              onClick={() =>
                void window.verbBrowser.updateSettings({
                  reader: { fontSizePx: Math.min(32, settings.fontSizePx + 2) },
                })
              }
              className="px-2 py-1 rounded border"
              style={{ borderColor: palette.border }}
              title="Increase font size"
            >
              A+
            </button>
          </div>

          <div className="hidden sm:flex items-center gap-1 ml-2">
            <button
              type="button"
              onClick={() =>
                void window.verbBrowser.updateSettings({
                  reader: {
                    lineHeight: Math.round(Math.max(1.2, settings.lineHeight - 0.1) * 10) / 10,
                  },
                })
              }
              className="px-2 py-1 rounded border"
              style={{ borderColor: palette.border }}
              title="Tighter line spacing"
            >
              LH-
            </button>
            <button
              type="button"
              onClick={() =>
                void window.verbBrowser.updateSettings({
                  reader: {
                    lineHeight: Math.round(Math.min(2.4, settings.lineHeight + 0.1) * 10) / 10,
                  },
                })
              }
              className="px-2 py-1 rounded border"
              style={{ borderColor: palette.border }}
              title="Wider line spacing"
            >
              LH+
            </button>
            <button
              type="button"
              onClick={() =>
                void window.verbBrowser.updateSettings({
                  reader: {
                    maxWidthPx: settings.maxWidthPx >= 860 ? 640 : settings.maxWidthPx + 110,
                  },
                })
              }
              className="px-2 py-1 rounded border"
              style={{ borderColor: palette.border }}
              title="Cycle reading column width"
            >
              Width: {settings.maxWidthPx}px
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void window.verbBrowser.closeReaderMode()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border"
            style={{ borderColor: palette.border }}
          >
            <ExternalLink className="w-3 h-3" /> Original Page
          </button>
          <button
            type="button"
            onClick={() => void window.verbBrowser.closeReaderMode()}
            className="p-1.5 rounded hover:opacity-80"
            aria-label="Exit reader mode"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-6 py-10">
        <article
          className="mx-auto space-y-6"
          style={{
            maxWidth: `${settings.maxWidthPx}px`,
            fontSize: `${settings.fontSizePx}px`,
            lineHeight: settings.lineHeight,
          }}
        >
          <header className="space-y-2 border-b pb-6" style={{ borderColor: palette.border }}>
            {article.siteName && (
              <div className="text-xs uppercase tracking-wider font-mono" style={{ color: palette.muted }}>
                {article.siteName}
              </div>
            )}
            <h1 className="text-3xl font-bold leading-tight">{article.title}</h1>
            {(article.byline || article.publishedTime) && (
              <div className="text-xs flex flex-wrap gap-3" style={{ color: palette.muted }}>
                {article.byline && <span>{article.byline}</span>}
                {article.publishedTime && <span>{article.publishedTime}</span>}
              </div>
            )}
          </header>

          {/* contentHtml is strictly allowlist-sanitized by @verb/reader-engine (ADR-007) */}
          <div
            className="space-y-4 [&_a]:underline [&_a]:text-[#A3E635] [&_blockquote]:border-l-2 [&_blockquote]:pl-4 [&_blockquote]:opacity-85 [&_pre]:p-3 [&_pre]:rounded-lg [&_pre]:overflow-x-auto [&_pre]:bg-black/25 [&_img]:max-w-full [&_img]:rounded-lg [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:pt-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6"
            dangerouslySetInnerHTML={{ __html: article.contentHtml }}
          />
        </article>
      </div>
    </div>
  );
}
