import { AlertTriangle, ArrowLeft, Plus, RotateCw } from 'lucide-react';
import { VERB_NEWTAB_URL, type WebsiteErrorInfo } from '@verb/shared-types';

interface WebsiteErrorViewProps {
  error: WebsiteErrorInfo;
  canGoBack: boolean;
}

export function WebsiteErrorView({ error, canGoBack }: WebsiteErrorViewProps) {
  return (
    <div
      className="flex-1 flex items-center justify-center p-8"
      style={{ backgroundColor: 'var(--verb-bg)', color: 'var(--verb-text)' }}
    >
      <div
        className="w-full max-w-lg rounded-xl border p-6 space-y-4"
        style={{
          backgroundColor: 'var(--verb-surface)',
          borderColor: 'var(--verb-border)',
        }}
      >
        <div className="flex items-center gap-2.5 text-amber-400">
          <AlertTriangle className="w-5 h-5" />
          <h2 className="text-base font-semibold">This webpage could not be loaded</h2>
        </div>

        <div className="space-y-1 text-xs">
          <div className="text-[var(--verb-text-muted)] break-all">{error.validatedURL}</div>
          <div className="font-mono text-red-400">
            {error.errorDescription} (code {error.errorCode})
          </div>
        </div>

        <div className="flex items-center gap-2 pt-2">
          <button
            type="button"
            onClick={() => void window.verbBrowser.reload()}
            className="h-8 px-3 rounded-md bg-[#A3E635] text-[#111111] font-semibold text-xs inline-flex items-center gap-1.5"
          >
            <RotateCw className="w-3.5 h-3.5" /> Retry
          </button>
          {canGoBack && (
            <button
              type="button"
              onClick={() => void window.verbBrowser.goBack()}
              className="h-8 px-3 rounded-md border text-xs inline-flex items-center gap-1.5"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Go Back
            </button>
          )}
          <button
            type="button"
            onClick={() => void window.verbBrowser.submitIntent(VERB_NEWTAB_URL)}
            className="h-8 px-3 rounded-md border text-xs inline-flex items-center gap-1.5"
            style={{ borderColor: 'var(--verb-border)' }}
          >
            <Plus className="w-3.5 h-3.5" /> New Tab Home
          </button>
        </div>
      </div>
    </div>
  );
}
