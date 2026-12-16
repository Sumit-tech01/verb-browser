import { useRef } from 'react';
import { ArrowLeftRight, X } from 'lucide-react';
import { VERB_NEWTAB_URL, type SplitViewState, type TabSnapshot } from '@verb/shared-types';

interface SplitViewBarProps {
  splitView: SplitViewState;
  tabs: TabSnapshot[];
  leftOffset: number;
}

export function SplitViewBar({ splitView, tabs, leftOffset }: SplitViewBarProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  if (!splitView.enabled) return null;

  const leftTab = tabs.find((t) => t.id === splitView.leftTabId) ?? null;
  const rightTab = tabs.find((t) => t.id === splitView.rightTabId) ?? null;

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const onMove = (ev: MouseEvent) => {
      const availWidth = Math.max(400, window.innerWidth - leftOffset);
      const relX = ev.clientX - leftOffset;
      const ratio = Math.max(0.2, Math.min(0.8, relX / availWidth));
      void window.verbBrowser.setSplitRatio(ratio);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <>
      <div
        className="h-[30px] shrink-0 flex items-center justify-between px-3 border-b text-[11px]"
        style={{
          backgroundColor: 'var(--verb-surface)',
          borderColor: 'var(--verb-border)',
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => void window.verbBrowser.focusSplitPane('left')}
            className={`px-2 py-0.5 rounded border truncate max-w-[200px] ${
              splitView.focusedPane === 'left'
                ? 'border-[#A3E635] text-[var(--verb-text)] font-medium'
                : 'border-transparent text-[var(--verb-text-muted)]'
            }`}
          >
            Left: {leftTab?.title || 'Tab'}
          </button>
          <select
            aria-label="Select right pane tab"
            value={splitView.rightTabId || ''}
            onChange={(e) => {
              if (e.target.value) void window.verbBrowser.assignSplitTab('right', e.target.value);
            }}
            className="h-5 px-1.5 rounded border bg-[var(--verb-bg)] text-[11px]"
            style={{ borderColor: 'var(--verb-border)' }}
          >
            {tabs.map((t) => (
              <option key={t.id} value={t.id} disabled={t.id === splitView.leftTabId}>
                Right: {t.title}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[10px] text-[var(--verb-text-muted)]">
            {Math.round(splitView.ratio * 100)}/{Math.round((1 - splitView.ratio) * 100)}
          </span>
          <button
            type="button"
            onClick={() => void window.verbBrowser.swapSplitPanes()}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border hover:bg-[var(--verb-surface-elevated)]"
            style={{ borderColor: 'var(--verb-border)' }}
            title="Swap left and right panes"
          >
            <ArrowLeftRight className="w-3 h-3" /> Swap
          </button>
          <button
            type="button"
            onClick={() => void window.verbBrowser.closeSplitView()}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border hover:bg-[var(--verb-surface-elevated)]"
            style={{ borderColor: 'var(--verb-border)' }}
            title="Close split view"
          >
            <X className="w-3 h-3" /> Close
          </button>
        </div>
      </div>

      {/* Interactive split viewport placeholder & divider when one or both panes show New Tab */}
      <div ref={containerRef} className="flex-1 flex relative min-h-0">
        <div
          style={{ width: `calc(${splitView.ratio * 100}% - 3px)` }}
          onClick={() => void window.verbBrowser.focusSplitPane('left')}
          className={`h-full flex items-center justify-center ${
            splitView.focusedPane === 'left' ? 'ring-1 ring-inset ring-[#A3E635]/40' : ''
          }`}
        >
          {leftTab?.url === VERB_NEWTAB_URL && (
            <div className="text-center space-y-2 p-6 text-xs text-[var(--verb-text-muted)]">
              <div className="font-semibold text-[var(--verb-text)]">Left Pane (New Tab)</div>
              <p>Focus this pane and enter a URL in the Intent Bar.</p>
            </div>
          )}
        </div>

        <div
          role="separator"
          aria-orientation="vertical"
          onMouseDown={startResize}
          className="w-[6px] h-full cursor-col-resize bg-[var(--verb-border)] hover:bg-[#A3E635] transition-colors shrink-0"
          title="Drag to resize split panes"
        />

        <div
          style={{ width: `calc(${(1 - splitView.ratio) * 100}% - 3px)` }}
          onClick={() => void window.verbBrowser.focusSplitPane('right')}
          className={`h-full flex items-center justify-center ${
            splitView.focusedPane === 'right' ? 'ring-1 ring-inset ring-[#A3E635]/40' : ''
          }`}
        >
          {rightTab?.url === VERB_NEWTAB_URL && (
            <div className="text-center space-y-2 p-6 text-xs text-[var(--verb-text-muted)]">
              <div className="font-semibold text-[var(--verb-text)]">Right Pane (New Tab)</div>
              <p>Click here and enter a URL or search query above.</p>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
