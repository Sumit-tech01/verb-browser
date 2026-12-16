import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, ExternalLink, Search, Trash2 } from 'lucide-react';
import type { HistoryEntry } from '@verb/shared-types';

interface HistoryPanelProps {
  retentionDays: number;
  onCloseModal: () => void;
}

export function HistoryPanel({ retentionDays, onCloseModal }: HistoryPanelProps) {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [search, setSearch] = useState('');
  const [domainFilter, setDomainFilter] = useState('');
  const [dateRange, setDateRange] = useState<'all' | 'today' | '7d' | '30d'>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const loadHistory = useCallback(async () => {
    const now = Date.now();
    const startTime =
      dateRange === 'today'
        ? new Date(new Date().setHours(0, 0, 0, 0)).getTime()
        : dateRange === '7d'
          ? now - 7 * 86_400_000
          : dateRange === '30d'
            ? now - 30 * 86_400_000
            : undefined;

    const list = await window.verbBrowser.queryHistory({
      search: search.trim() || undefined,
      domain: domainFilter || undefined,
      startTime,
      limit: 500,
    });
    setEntries(list);
  }, [search, domainFilter, dateRange]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const domains = useMemo(() => {
    return Array.from(new Set(entries.map((e) => e.domain))).sort();
  }, [entries]);

  const groupedByDay = useMemo(() => {
    const groups = new Map<string, HistoryEntry[]>();
    for (const item of entries) {
      const label = new Date(item.visitedAt).toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      const arr = groups.get(label) ?? [];
      arr.push(item);
      groups.set(label, arr);
    }
    return Array.from(groups.entries());
  }, [entries]);

  const toggleSelect = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const deleteSelected = async () => {
    if (selectedIds.size === 0) return;
    await window.verbBrowser.deleteHistoryIds(Array.from(selectedIds));
    setSelectedIds(new Set());
    await loadHistory();
  };

  const clearRange = async () => {
    const now = Date.now();
    const startTime =
      dateRange === 'today'
        ? new Date(new Date().setHours(0, 0, 0, 0)).getTime()
        : dateRange === '7d'
          ? now - 7 * 86_400_000
          : dateRange === '30d'
            ? now - 30 * 86_400_000
            : 0;
    await window.verbBrowser.deleteHistoryRange(startTime, now);
    setConfirmClearAll(false);
    setSelectedIds(new Set());
    await loadHistory();
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Browsing History</h3>
          <p className="text-[var(--verb-text-muted)]">
            Private windows are excluded. Retention:{' '}
            {retentionDays === 0 ? 'Keep indefinitely' : `${retentionDays} days`}.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void window.verbBrowser.exportHistory()}
            className="h-8 px-2.5 rounded border inline-flex items-center gap-1.5"
            style={{ borderColor: 'var(--verb-border)' }}
          >
            <Download className="w-3.5 h-3.5" /> Export JSON
          </button>
          {selectedIds.size > 0 && (
            <button
              type="button"
              onClick={() => void deleteSelected()}
              className="h-8 px-2.5 rounded bg-red-500/20 text-red-400 border border-red-500/40 inline-flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete ({selectedIds.size})
            </button>
          )}
          {!confirmClearAll ? (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              className="h-8 px-2.5 rounded border text-red-400"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              Clear {dateRange === 'all' ? 'All' : dateRange}
            </button>
          ) : (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void clearRange()}
                className="h-8 px-2.5 rounded bg-red-600 text-white font-semibold"
              >
                Confirm Clear
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearAll(false)}
                className="h-8 px-2 rounded border"
                style={{ borderColor: 'var(--verb-border)' }}
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <div
          className="flex-1 min-w-[200px] h-8 flex items-center gap-2 px-2.5 rounded border"
          style={{ backgroundColor: 'var(--verb-bg)', borderColor: 'var(--verb-border)' }}
        >
          <Search className="w-3.5 h-3.5 text-[var(--verb-text-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search history by title, URL, or domain..."
            className="flex-1 bg-transparent outline-none"
          />
        </div>

        <select
          value={dateRange}
          onChange={(e) => setDateRange(e.target.value as 'all' | 'today' | '7d' | '30d')}
          className="h-8 px-2 rounded border bg-[var(--verb-bg)]"
          style={{ borderColor: 'var(--verb-border)' }}
        >
          <option value="all">All dates</option>
          <option value="today">Today</option>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
        </select>

        <select
          value={domainFilter}
          onChange={(e) => setDomainFilter(e.target.value)}
          className="h-8 px-2 rounded border bg-[var(--verb-bg)] max-w-[180px]"
          style={{ borderColor: 'var(--verb-border)' }}
        >
          <option value="">All domains</option>
          {domains.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </div>

      {groupedByDay.length === 0 ? (
        <div className="p-8 text-center text-[var(--verb-text-muted)] border rounded-lg" style={{ borderColor: 'var(--verb-border)' }}>
          No history entries match your filters.
        </div>
      ) : (
        <div className="space-y-4">
          {groupedByDay.map(([dayLabel, items]) => (
            <div key={dayLabel} className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--verb-text-muted)]">
                {dayLabel}
              </div>
              <div className="border rounded-lg divide-y" style={{ borderColor: 'var(--verb-border)' }}>
                {items.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center gap-2.5 px-3 py-2 hover:bg-[var(--verb-surface-elevated)]"
                    style={{ borderColor: 'var(--verb-border)' }}
                  >
                    <input
                      type="checkbox"
                      checked={selectedIds.has(entry.id)}
                      onChange={() => toggleSelect(entry.id)}
                      aria-label={`Select ${entry.title}`}
                    />
                    <span className="font-mono text-[10px] text-[var(--verb-text-muted)] w-14 shrink-0">
                      {new Date(entry.visitedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void window.verbBrowser.createTab({ url: entry.url, activate: true });
                        onCloseModal();
                      }}
                      className="flex-1 min-w-0 text-left flex items-center gap-2"
                    >
                      <span className="font-medium truncate">{entry.title}</span>
                      <span className="text-[var(--verb-text-muted)] truncate text-[11px]">
                        {entry.url}
                      </span>
                    </button>
                    <span className="font-mono text-[10px] text-[var(--verb-text-muted)] shrink-0">
                      {entry.visitCount}x
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void window.verbBrowser.createTab({ url: entry.url, activate: true });
                        onCloseModal();
                      }}
                      className="p-1 text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
                      title="Open in new tab"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void window.verbBrowser.deleteHistoryIds([entry.id]).then(loadHistory)
                      }
                      className="p-1 text-[var(--verb-text-muted)] hover:text-red-400"
                      title="Delete entry"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
