import { useMemo, useState } from 'react';
import { FolderOpen, Pause, Play, RotateCw, Trash2, X } from 'lucide-react';
import type { DownloadItemSnapshot, PrivacySettings } from '@verb/shared-types';

interface DownloadsPanelProps {
  downloads: DownloadItemSnapshot[];
  privacy: PrivacySettings;
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DownloadsPanel({ downloads, privacy }: DownloadsPanelProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return downloads.filter((d) => {
      if (statusFilter !== 'all' && d.state !== statusFilter) return false;
      if (!q) return true;
      return d.filename.toLowerCase().includes(q) || d.url.toLowerCase().includes(q);
    });
  }, [downloads, search, statusFilter]);

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Downloads Manager</h3>
          <p className="text-[var(--verb-text-muted)]">
            Files are never executed automatically. Removing from history keeps the file on disk.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void window.verbBrowser.pickDownloadDirectory()}
            className="h-8 px-2.5 rounded border"
            style={{ borderColor: 'var(--verb-border)' }}
          >
            Change Folder
          </button>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={privacy.askBeforeDownload}
              onChange={(e) =>
                void window.verbBrowser.updateSettings({
                  privacy: { askBeforeDownload: e.target.checked },
                })
              }
            />
            Ask before saving
          </label>
        </div>
      </div>

      <div className="text-[11px] font-mono text-[var(--verb-text-muted)] truncate">
        Destination: {privacy.downloadDirectory || 'OS Default Downloads'}
      </div>

      <div className="flex gap-2">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search downloads..."
          className="flex-1 h-8 px-2.5 rounded border bg-[var(--verb-bg)] outline-none"
          style={{ borderColor: 'var(--verb-border)' }}
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-8 px-2 rounded border bg-[var(--verb-bg)]"
          style={{ borderColor: 'var(--verb-border)' }}
        >
          <option value="all">All statuses</option>
          <option value="progressing">In progress</option>
          <option value="completed">Completed</option>
          <option value="interrupted">Interrupted</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="p-8 text-center text-[var(--verb-text-muted)] border rounded-lg" style={{ borderColor: 'var(--verb-border)' }}>
          No downloads match the current filter.
        </div>
      ) : (
        <div className="border rounded-lg divide-y" style={{ borderColor: 'var(--verb-border)' }}>
          {filtered.map((dl) => {
            const pct =
              dl.totalBytes > 0 ? Math.min(100, Math.round((dl.receivedBytes / dl.totalBytes) * 100)) : 0;
            return (
              <div key={dl.id} className="p-3 space-y-2" style={{ borderColor: 'var(--verb-border)' }}>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{dl.filename}</div>
                    <div className="text-[11px] text-[var(--verb-text-muted)] truncate">{dl.url}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {dl.state === 'progressing' && !dl.isPaused && (
                      <button
                        type="button"
                        onClick={() => void window.verbBrowser.downloadAction(dl.id, 'pause')}
                        className="p-1.5 rounded border"
                        style={{ borderColor: 'var(--verb-border)' }}
                        title="Pause"
                      >
                        <Pause className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {dl.state === 'progressing' && dl.isPaused && dl.canResume && (
                      <button
                        type="button"
                        onClick={() => void window.verbBrowser.downloadAction(dl.id, 'resume')}
                        className="p-1.5 rounded border"
                        style={{ borderColor: 'var(--verb-border)' }}
                        title="Resume"
                      >
                        <Play className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {dl.state === 'progressing' && (
                      <button
                        type="button"
                        onClick={() => void window.verbBrowser.downloadAction(dl.id, 'cancel')}
                        className="p-1.5 rounded border text-red-400"
                        style={{ borderColor: 'var(--verb-border)' }}
                        title="Cancel"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {(dl.state === 'interrupted' || dl.state === 'cancelled') && (
                      <button
                        type="button"
                        onClick={() => void window.verbBrowser.downloadAction(dl.id, 'retry')}
                        className="p-1.5 rounded border"
                        style={{ borderColor: 'var(--verb-border)' }}
                        title="Retry"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {dl.state === 'completed' && (
                      <>
                        <button
                          type="button"
                          onClick={() => void window.verbBrowser.downloadAction(dl.id, 'open')}
                          className="h-7 px-2 rounded bg-[#A3E635] text-[#111111] font-semibold"
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.verbBrowser.downloadAction(dl.id, 'reveal')}
                          className="p-1.5 rounded border"
                          style={{ borderColor: 'var(--verb-border)' }}
                          title="Reveal in folder"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => void window.verbBrowser.downloadAction(dl.id, 'remove')}
                      className="p-1.5 rounded border text-[var(--verb-text-muted)] hover:text-red-400"
                      style={{ borderColor: 'var(--verb-border)' }}
                      title="Remove from download history"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {dl.state === 'progressing' && (
                  <div className="w-full h-1.5 rounded bg-[var(--verb-bg)] overflow-hidden">
                    <div className="h-full bg-[#A3E635]" style={{ width: `${pct}%` }} />
                  </div>
                )}

                <div className="flex items-center justify-between font-mono text-[10px] text-[var(--verb-text-muted)]">
                  <span>
                    {dl.state.toUpperCase()} · {formatBytes(dl.receivedBytes)}
                    {dl.totalBytes > 0 ? ` / ${formatBytes(dl.totalBytes)} (${pct}%)` : ''}
                  </span>
                  <span>
                    {dl.speedBytesPerSec ? `${formatBytes(dl.speedBytesPerSec)}/s` : ''}
                    {typeof dl.etaSeconds === 'number' && dl.etaSeconds > 0
                      ? ` · ${dl.etaSeconds}s left`
                      : ''}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
