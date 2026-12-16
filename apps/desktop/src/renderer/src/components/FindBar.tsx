import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';

interface FindBarProps {
  activeMatchOrdinal: number;
  matches: number;
}

export function FindBar({ activeMatchOrdinal, matches }: FindBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  return (
    <div
      className="h-[40px] flex items-center gap-2 px-3 border-b text-xs"
      style={{
        backgroundColor: 'var(--verb-surface)',
        borderColor: 'var(--verb-border)',
      }}
    >
      <input
        ref={inputRef}
        type="text"
        value={query}
        onChange={(e) => {
          const val = e.target.value;
          setQuery(val);
          void window.verbBrowser.findInPage(val, true, false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            void window.verbBrowser.findInPage(query, !e.shiftKey, true);
          } else if (e.key === 'Escape') {
            void window.verbBrowser.closeFind();
          }
        }}
        placeholder="Find in page..."
        className="w-64 h-7 px-2.5 rounded border bg-transparent outline-none focus:border-[#A3E635]"
        style={{ borderColor: 'var(--verb-border)' }}
      />

      <span className="font-mono text-[11px] text-[var(--verb-text-muted)]">
        {query ? `${activeMatchOrdinal}/${matches}` : '0/0'}
      </span>

      <button
        type="button"
        onClick={() => void window.verbBrowser.findInPage(query, false, true)}
        className="h-7 w-7 inline-flex items-center justify-center rounded hover:bg-[var(--verb-surface-elevated)]"
        title="Previous match"
      >
        <ChevronUp className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={() => void window.verbBrowser.findInPage(query, true, true)}
        className="h-7 w-7 inline-flex items-center justify-center rounded hover:bg-[var(--verb-surface-elevated)]"
        title="Next match"
      >
        <ChevronDown className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={() => void window.verbBrowser.closeFind()}
        className="h-7 w-7 inline-flex items-center justify-center rounded hover:bg-[var(--verb-surface-elevated)]"
        title="Close find bar"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
