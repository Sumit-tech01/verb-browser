import { useState } from 'react';
import { Copy, ExternalLink, Plus, Trash2 } from 'lucide-react';
import type { ProfileRecord, WorkspaceRecord } from '@verb/shared-types';

const COLOR_SWATCHES = ['#A3E635', '#38BDF8', '#A78BFA', '#FBBF24', '#FB7185'];

export function ProfilesPanel({
  profiles,
  activeProfileId,
  isPrivateWindow,
}: {
  profiles: ProfileRecord[];
  activeProfileId: string;
  isPrivateWindow: boolean;
}) {
  const [name, setName] = useState('');
  const [color, setColor] = useState('#38BDF8');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const createProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await window.verbBrowser.createProfile({ name: name.trim(), color, icon: 'user' });
    setName('');
  };

  return (
    <div className="space-y-4 text-xs">
      <div>
        <h3 className="text-sm font-semibold">Browser Profiles</h3>
        <p className="text-[var(--verb-text-muted)]">
          Each profile uses an isolated Chromium session partition (cookies, storage, history, bookmarks, downloads, workspaces, permissions). Profiles do not protect against other programs running under the same OS user account.
        </p>
      </div>

      {isPrivateWindow && (
        <div className="p-2.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-400">
          Profile switching is disabled inside a Private Window. Use &ldquo;Open Window&rdquo; to launch a profile window.
        </div>
      )}

      {notice && <div className="text-amber-400">{notice}</div>}

      <form onSubmit={(e) => void createProfile(e)} className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New profile (e.g. College, Work, Dev)..."
          className="flex-1 min-w-[180px] h-8 px-2.5 rounded border bg-[var(--verb-bg)] outline-none"
          style={{ borderColor: 'var(--verb-border)' }}
        />
        <div className="flex items-center gap-1">
          {COLOR_SWATCHES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              className={`w-5 h-5 rounded-full border-2 ${
                color === c ? 'border-white scale-110' : 'border-transparent'
              }`}
              style={{ backgroundColor: c }}
              aria-label={`Color ${c}`}
            />
          ))}
        </div>
        <button
          type="submit"
          className="h-8 px-3 rounded bg-[#A3E635] text-[#111111] font-semibold inline-flex items-center gap-1"
        >
          <Plus className="w-3.5 h-3.5" /> Create Profile
        </button>
      </form>

      <div className="grid grid-cols-1 gap-2.5">
        {profiles.map((p) => {
          const isActive = p.id === activeProfileId && !isPrivateWindow;
          return (
            <div
              key={p.id}
              className={`p-3 rounded-lg border flex flex-wrap items-center justify-between gap-2 ${
                isActive ? 'border-[#A3E635]' : ''
              }`}
              style={{
                backgroundColor: 'var(--verb-bg)',
                borderColor: isActive ? '#A3E635' : 'var(--verb-border)',
              }}
            >
              <div className="flex items-center gap-2.5">
                <span className="w-3 h-3 rounded-full" style={{ backgroundColor: p.color }} />
                <div>
                  <div className="font-semibold">
                    {p.name}{' '}
                    {isActive && (
                      <span className="ml-1 font-mono text-[10px] text-[#A3E635]">ACTIVE</span>
                    )}
                  </div>
                  <div className="font-mono text-[10px] text-[var(--verb-text-muted)]">
                    Partition: {p.partition}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {!isActive && !isPrivateWindow && (
                  <button
                    type="button"
                    onClick={() => void window.verbBrowser.switchProfile(p.id)}
                    className="h-7 px-2.5 rounded bg-[#A3E635] text-[#111111] font-semibold"
                  >
                    Switch
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void window.verbBrowser.openProfileWindow(p.id)}
                  className="h-7 px-2.5 rounded border inline-flex items-center gap-1"
                  style={{ borderColor: 'var(--verb-border)' }}
                >
                  <ExternalLink className="w-3 h-3" /> New Window
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void window.verbBrowser.clearProfileData(p.id).then(() => {
                      setNotice(`Cleared browsing data for profile "${p.name}".`);
                    })
                  }
                  className="h-7 px-2.5 rounded border"
                  style={{ borderColor: 'var(--verb-border)' }}
                >
                  Clear Data
                </button>
                {profiles.length > 1 &&
                  (confirmDeleteId === p.id ? (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          void window.verbBrowser.deleteProfile(p.id).then((res) => {
                            setConfirmDeleteId(null);
                            if (!res.deleted && res.reason) setNotice(res.reason);
                          })
                        }
                        className="h-7 px-2.5 rounded bg-red-600 text-white font-semibold"
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="h-7 px-2 rounded border"
                        style={{ borderColor: 'var(--verb-border)' }}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(p.id)}
                      className="p-1.5 rounded border text-[var(--verb-text-muted)] hover:text-red-400"
                      style={{ borderColor: 'var(--verb-border)' }}
                      title="Delete profile"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SpacesPanel({
  workspaces,
  activeWorkspaceId,
  profileName,
  isPrivateWindow,
}: {
  workspaces: WorkspaceRecord[];
  activeWorkspaceId: string;
  profileName: string;
  isPrivateWindow: boolean;
}) {
  const [name, setName] = useState('');
  const [color, setColor] = useState('#A3E635');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const createSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await window.verbBrowser.createWorkspace({ name: name.trim(), color, icon: 'layers' });
    setName('');
  };

  return (
    <div className="space-y-4 text-xs">
      <div>
        <h3 className="text-sm font-semibold">Verb Spaces — {profileName}</h3>
        <p className="text-[var(--verb-text-muted)]">
          Spaces organize tabs, pinned tabs, and groups inside the current profile without changing your authenticated browser identity.
        </p>
      </div>

      {isPrivateWindow ? (
        <div className="p-3 rounded border border-amber-500/40 bg-amber-500/10 text-amber-400">
          Workspaces are not persisted in Private Windows.
        </div>
      ) : (
        <>
          <form onSubmit={(e) => void createSpace(e)} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="New space (e.g. Exam Prep, Open Source)..."
              className="flex-1 min-w-[180px] h-8 px-2.5 rounded border bg-[var(--verb-bg)] outline-none"
              style={{ borderColor: 'var(--verb-border)' }}
            />
            <div className="flex items-center gap-1">
              {COLOR_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`w-5 h-5 rounded-full border-2 ${
                    color === c ? 'border-white scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <button
              type="submit"
              className="h-8 px-3 rounded bg-[#A3E635] text-[#111111] font-semibold inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Create Space
            </button>
          </form>

          <div className="grid grid-cols-1 gap-2">
            {workspaces.map((ws) => {
              const active = ws.id === activeWorkspaceId;
              return (
                <div
                  key={ws.id}
                  className="p-3 rounded-lg border flex items-center justify-between gap-2"
                  style={{
                    backgroundColor: 'var(--verb-bg)',
                    borderColor: active ? '#A3E635' : 'var(--verb-border)',
                  }}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-3 h-3 rounded-full" style={{ backgroundColor: ws.color }} />
                    <span className="font-semibold">{ws.name}</span>
                    {active && (
                      <span className="font-mono text-[10px] text-[#A3E635]">ACTIVE</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {!active && (
                      <button
                        type="button"
                        onClick={() => void window.verbBrowser.switchWorkspace(ws.id)}
                        className="h-7 px-2.5 rounded bg-[#A3E635] text-[#111111] font-semibold"
                      >
                        Switch
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void window.verbBrowser.duplicateWorkspace(ws.id)}
                      className="p-1.5 rounded border"
                      style={{ borderColor: 'var(--verb-border)' }}
                      title="Duplicate space"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    {workspaces.length > 1 &&
                      (confirmDeleteId === ws.id ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              void window.verbBrowser.deleteWorkspace(ws.id);
                              setConfirmDeleteId(null);
                            }}
                            className="h-7 px-2.5 rounded bg-red-600 text-white font-semibold"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-7 px-2 rounded border"
                            style={{ borderColor: 'var(--verb-border)' }}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(ws.id)}
                          className="p-1.5 rounded border text-[var(--verb-text-muted)] hover:text-red-400"
                          style={{ borderColor: 'var(--verb-border)' }}
                          title="Delete space"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ))}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
