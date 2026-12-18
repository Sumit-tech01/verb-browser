import { CheckCircle2, Download, HardDrive, Loader2, Trash2, X } from 'lucide-react';
import type {
  InstalledVoiceModelRecord,
  VoiceModelDownloadState,
  VoiceModelManifestEntry,
} from '@verb/shared-types';

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return 'Unknown';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export interface VoiceModelCatalogProps {
  catalog: VoiceModelManifestEntry[];
  installed: InstalledVoiceModelRecord[];
  downloads: VoiceModelDownloadState[];
  disabled?: boolean;
  disabledReason?: string;
  onDownload: (modelId: string) => void;
  onCancel: (modelId: string) => void;
  onDelete: (modelId: string) => void;
}

export function VoiceModelCatalog({
  catalog,
  installed,
  downloads,
  disabled = false,
  disabledReason,
  onDownload,
  onCancel,
  onDelete,
}: VoiceModelCatalogProps) {
  return (
    <div className="space-y-2">
      {disabled && disabledReason && (
        <div className="text-[11px] rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-300">
          {disabledReason}
        </div>
      )}
      {catalog.map((model) => {
        const record = installed.find((m) => m.modelId === model.id);
        const download = downloads.find((d) => d.modelId === model.id);
        const busy =
          download &&
          ['queued', 'downloading', 'verifying', 'cancelling'].includes(download.status);
        const progress =
          download && download.totalBytes > 0
            ? Math.min(100, Math.round((download.bytesDownloaded / download.totalBytes) * 100))
            : 0;
        return (
          <div
            key={model.id}
            className="rounded-lg border p-3 space-y-2"
            style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-bg)' }}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-xs">{model.name}</span>
                  <span className="font-mono text-[10px] text-[var(--verb-text-muted)]">
                    {model.id}
                  </span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)]">
                    {model.runtime} · {model.quantization}
                  </span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#A3E635]/15 text-[#A3E635]">
                    {model.license}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--verb-text-muted)] mt-1 leading-relaxed">
                  {model.description}
                </p>
                <div className="text-[10px] text-[var(--verb-text-muted)] mt-1 font-mono break-all">
                  {formatBytes(model.sizeBytes)} · languages: {model.languages.join(', ')} ·{' '}
                  {model.qualityClass} · ~{model.recommendedRamMb} MB RAM
                </div>
                <div className="text-[10px] text-[var(--verb-text-muted)] mt-0.5">
                  Source: {model.sourceAttribution} · SHA-256 verified after download and before use.
                </div>
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                {record ? (
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#A3E635]">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Installed for this profile
                  </span>
                ) : busy ? (
                  <span className="inline-flex items-center gap-1 text-[11px] text-amber-300">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> {download?.status}
                  </span>
                ) : (
                  <span className="text-[11px] text-[var(--verb-text-muted)]">Not installed</span>
                )}
                <div className="flex items-center gap-1.5">
                  {!record && !busy && (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onDownload(model.id)}
                      className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md bg-[#A3E635] text-[#111111] text-[11px] font-semibold disabled:opacity-40"
                      title="Download over HTTPS from the verified allowlisted catalog and verify SHA-256"
                    >
                      <Download className="w-3.5 h-3.5" /> Download &amp; Verify
                    </button>
                  )}
                  {busy && (
                    <button
                      type="button"
                      onClick={() => onCancel(model.id)}
                      className="h-7 px-2 inline-flex items-center gap-1 rounded-md border text-[11px]"
                      style={{ borderColor: 'var(--verb-border)' }}
                    >
                      <X className="w-3.5 h-3.5" /> Cancel
                    </button>
                  )}
                  {record && (
                    <>
                      <span className="inline-flex items-center gap-1 text-[10px] text-[var(--verb-text-muted)]">
                        <HardDrive className="w-3 h-3" /> {formatBytes(record.sizeBytes)}
                      </span>
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => onDelete(model.id)}
                        className="h-7 px-2 inline-flex items-center gap-1 rounded-md border text-[11px] text-red-300 disabled:opacity-40"
                        style={{ borderColor: 'var(--verb-border)' }}
                        title="Delete this profile's verified copy"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
            {busy && download && (
              <div className="space-y-1">
                <div className="h-1.5 rounded bg-[var(--verb-surface-elevated)] overflow-hidden">
                  <div
                    className="h-full bg-[#A3E635] transition-all"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <div className="flex items-center justify-between font-mono text-[10px] text-[var(--verb-text-muted)]">
                  <span>
                    {formatBytes(download.bytesDownloaded)} / {formatBytes(download.totalBytes)} ({progress}%)
                  </span>
                  <span>
                    {download.speedBps > 0
                      ? `${formatBytes(download.speedBps)}/s`
                      : 'starting'}{' '}
                    {download.etaSeconds !== null ? `· ETA ${download.etaSeconds}s` : ''}
                  </span>
                </div>
              </div>
            )}
            {download?.error && (
              <div className="text-[11px] text-red-300">{download.error}</div>
            )}
          </div>
        );
      })}
    </div>
  );
}
