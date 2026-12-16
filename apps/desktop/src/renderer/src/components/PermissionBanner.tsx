import { ShieldAlert } from 'lucide-react';
import type { PermissionPrompt } from '@verb/shared-types';

export function PermissionBanner({ prompt }: { prompt: PermissionPrompt }) {
  return (
    <div
      className="h-[42px] flex items-center justify-between px-4 border-b text-xs"
      style={{
        backgroundColor: 'var(--verb-surface)',
        borderColor: 'var(--verb-border)',
      }}
    >
      <div className="flex items-center gap-2">
        <ShieldAlert className="w-4 h-4 text-amber-400" />
        <span>
          <strong>{prompt.origin}</strong> requests <strong>{prompt.permission}</strong> access.
        </span>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void window.verbBrowser.resolvePermission(prompt.id, false)}
          className="h-7 px-3 rounded border text-xs"
          style={{ borderColor: 'var(--verb-border)' }}
        >
          Deny
        </button>
        <button
          type="button"
          onClick={() => void window.verbBrowser.resolvePermission(prompt.id, true)}
          className="h-7 px-3 rounded bg-[#A3E635] text-[#111111] font-semibold text-xs"
        >
          Allow
        </button>
      </div>
    </div>
  );
}
