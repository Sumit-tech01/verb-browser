import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Lock,
  Mic,
  MicOff,
  Pause,
  Play,
  RefreshCw,
  Save,
  Send,
  ShieldAlert,
  Square,
  StickyNote,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  VoiceLanguage,
  VoiceNoteRecord,
  VoiceSessionMode,
  VoiceSnapshot,
} from '@verb/shared-types';
import { useBrowserStore } from '../store/useBrowserStore.js';
import {
  cancelVoiceModelDownloadAction,
  clearVoiceHistoryAction,
  createVoiceNoteAction,
  deleteVoiceModelAction,
  deleteVoiceNoteAction,
  downloadVoiceModelAction,
  exportVoiceNoteAction,
  interruptVoiceAction,
  readAloudAction,
  refreshVoiceSnapshot,
  sendVoiceTextAction,
  setPushToTalkHeld,
  startVoiceMode,
  stopDictationAction,
  stopVoiceNotesAction,
  stopVoiceSessionById,
  toggleVoiceConversation,
  toggleVoiceMute,
  updateVoiceNoteAction,
  updateVoiceSettings,
  enableVoice,
} from '../voice/voice-actions.js';
import { VoiceModelCatalog, formatBytes } from './VoiceModelCatalog.js';

type VoiceTab = 'voice' | 'notes' | 'models' | 'settings';

const STATE_LABELS: Record<string, string> = {
  idle: 'Idle',
  initializing: 'Initializing',
  requesting_permission: 'Waiting for microphone permission',
  connecting_engine: 'Connecting local engine',
  listening: 'Listening locally',
  detecting_speech: 'Hearing speech',
  transcribing: 'Transcribing on-device',
  processing: 'Routing locally',
  waiting_response: 'Waiting for local assistant',
  speaking: 'Speaking',
  interrupted: 'Interrupted',
  paused: 'Paused',
  muted: 'Microphone muted',
  error: 'Error',
  ending: 'Ending',
  ended: 'Ended',
};

function parseTags(raw: string): string[] {
  return raw
    .split(/[,\n]/)
    .map((t) => t.trim().replace(/^#/, ''))
    .filter(Boolean)
    .slice(0, 20);
}

function sessionTurnsText(snap: VoiceSnapshot, mode: 'notes' | 'dictation'): string {
  if (!snap.sessionId) return '';
  const route = mode === 'dictation' ? 'dictation' : 'notes_start';
  const matching = snap.turns.filter(
    (t) => t.sessionId === snap.sessionId && t.role === 'user' && t.routeKind === route
  );
  const joined = matching.map((t) => t.text).join(mode === 'dictation' ? ' ' : '\n');
  if (joined) return joined;
  if (snap.mode !== mode) return '';
  return snap.finalTranscript || '';
}

function toggleRowClass(active: boolean): string {
  return `relative w-9 h-5 rounded-full transition-colors shrink-0 ${
    active ? 'bg-[#A3E635]' : 'bg-[var(--verb-border)]'
  }`;
}

function Toggle({
  checked,
  onChange,
  disabled,
  label,
  testId,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
  testId?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-testid={testId}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`${toggleRowClass(checked)} disabled:opacity-40`}
    >
      <span
        className={`absolute top-0.5 w-4 h-4 rounded-full bg-[#111111] transition-transform ${
          checked ? 'translate-x-[18px]' : 'translate-x-0.5'
        }`}
      />
    </button>
  );
}

function RangeSetting({
  label,
  value,
  min,
  max,
  step,
  suffix,
  disabled,
  onCommit,
  testId,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix?: string;
  disabled?: boolean;
  onCommit: (value: number) => void;
  testId?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);
  const commit = () => {
    if (draft !== value) onCommit(draft);
  };
  return (
    <label className="block space-y-1 text-[11px]">
      <div className="flex justify-between text-[var(--verb-text-muted)]">
        <span>{label}</span>
        <span className="font-mono text-[var(--verb-text)]">
          {draft}
          {suffix ?? ''}
        </span>
      </div>
      <input
        type="range"
        data-testid={testId}
        min={min}
        max={max}
        step={step}
        value={draft}
        disabled={disabled}
        onChange={(e) => setDraft(Number(e.target.value))}
        onPointerUp={commit}
        onTouchEnd={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="w-full accent-[#A3E635]"
      />
    </label>
  );
}

function VoiceNoteItem({
  note,
  disabled,
  onDone,
}: {
  note: VoiceNoteRecord;
  disabled: boolean;
  onDone: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(note.title);
  const [transcript, setTranscript] = useState(note.transcript);
  const [tags, setTags] = useState(note.tags.join(', '));
  const [exported, setExported] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setTitle(note.title);
    setTranscript(note.transcript);
    setTags(note.tags.join(', '));
  }, [note]);

  return (
    <div
      className="rounded-lg border p-3 space-y-2"
      style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-bg)' }}
      data-testid={`voice-note-${note.id}`}
    >
      {editing ? (
        <div className="space-y-2">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Note title"
            className="w-full h-7 px-2 rounded border bg-[var(--verb-surface)] text-xs outline-none"
            style={{ borderColor: 'var(--verb-border)' }}
          />
          <textarea
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            rows={4}
            aria-label="Note transcript"
            className="w-full p-2 rounded border bg-[var(--verb-surface)] text-xs outline-none resize-y"
            style={{ borderColor: 'var(--verb-border)' }}
          />
          <input
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="tags, comma separated"
            aria-label="Note tags"
            className="w-full h-7 px-2 rounded border bg-[var(--verb-surface)] text-xs outline-none"
            style={{ borderColor: 'var(--verb-border)' }}
          />
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={async () => {
                await updateVoiceNoteAction({
                  noteId: note.id,
                  title: title.trim() || undefined,
                  transcript: transcript.trim() || undefined,
                  tags: parseTags(tags),
                });
                setEditing(false);
                onDone();
              }}
              className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md bg-[#A3E635] text-[#111111] text-[11px] font-semibold"
            >
              <Save className="w-3.5 h-3.5" /> Save Changes
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="h-7 px-2.5 rounded-md border text-[11px]"
              style={{ borderColor: 'var(--verb-border)' }}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="font-semibold text-xs truncate">{note.title}</div>
              <div className="text-[10px] text-[var(--verb-text-muted)] font-mono">
                {new Date(note.createdAt).toLocaleString()} · {note.language.toUpperCase()} ·{' '}
                {note.durationMs > 0 ? `${Math.round(note.durationMs / 1000)}s` : 'typed'} ·{' '}
                {note.audioAvailable ? 'local WAV audio saved' : 'text only (no audio stored)'}
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={disabled}
                onClick={() => setEditing(true)}
                className="h-6 px-2 rounded border text-[10px] disabled:opacity-40"
                style={{ borderColor: 'var(--verb-border)' }}
              >
                Edit
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() =>
                  void navigator.clipboard?.writeText(note.transcript).catch(() => {})
                }
                className="h-6 px-2 rounded border text-[10px] disabled:opacity-40"
                style={{ borderColor: 'var(--verb-border)' }}
                title="Copy transcript"
              >
                Copy
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={async () => {
                  const res = await exportVoiceNoteAction(note.id, 'markdown');
                  if (res?.saved) setExported(res.path ?? 'Saved');
                }}
                className="h-6 px-2 rounded border text-[10px] disabled:opacity-40"
                style={{ borderColor: 'var(--verb-border)' }}
                title="Export as Markdown"
              >
                Export .md
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={async () => {
                  const res = await exportVoiceNoteAction(note.id, 'text');
                  if (res?.saved) setExported(res.path ?? 'Saved');
                }}
                className="h-6 px-2 rounded border text-[10px] disabled:opacity-40"
                style={{ borderColor: 'var(--verb-border)' }}
                title="Export as plain text"
              >
                Export .txt
              </button>
              {confirmDelete ? (
                <>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={async () => {
                      await deleteVoiceNoteAction(note.id);
                      setConfirmDelete(false);
                      onDone();
                    }}
                    className="h-6 px-2 rounded bg-red-500/20 text-red-300 text-[10px] disabled:opacity-40"
                  >
                    Confirm delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="h-6 px-2 rounded border text-[10px]"
                    style={{ borderColor: 'var(--verb-border)' }}
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => setConfirmDelete(true)}
                  className="h-6 px-2 rounded border text-[10px] text-red-300 disabled:opacity-40"
                  style={{ borderColor: 'var(--verb-border)' }}
                  title="Delete note"
                >
                  Delete
                </button>
              )}
            </div>
          </div>
          <p className="text-xs whitespace-pre-wrap leading-relaxed text-[var(--verb-text)]">
            {note.transcript}
          </p>
          {note.tags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {note.tags.map((tag) => (
                <span
                  key={tag}
                  className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)]"
                >
                  #{tag}
                </span>
              ))}
            </div>
          )}
          {exported && (
            <div className="text-[10px] text-[#A3E635] break-all">Exported: {exported}</div>
          )}
        </>
      )}
    </div>
  );
}

export function VoicePanel({ isPrivateWindow = false }: { isPrivateWindow?: boolean }) {
  const voiceSnapshot = useBrowserStore((s) => s.voiceSnapshot);
  const voiceLevel = useBrowserStore((s) => s.voiceLevel);
  const voicePlaying = useBrowserStore((s) => s.voicePlaying);
  const voiceError = useBrowserStore((s) => s.voiceError);
  const voiceAutopilotStatus = useBrowserStore((s) => s.voiceAutopilotStatus);
  const voiceAudioFallback = useBrowserStore((s) => s.voiceAudioFallback);
  const setVoiceError = useBrowserStore((s) => s.setVoiceError);
  const setVoiceAudioFallback = useBrowserStore((s) => s.setVoiceAudioFallback);

  const [tab, setTab] = useState<VoiceTab>('voice');
  const [textDraft, setTextDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteTags, setNoteTags] = useState('');
  const [saveNoteAudio, setSaveNoteAudio] = useState(false);
  const [lastSavedNote, setLastSavedNote] = useState<VoiceNoteRecord | null>(null);
  const [dictationResult, setDictationResult] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [search, setSearch] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newTranscript, setNewTranscript] = useState('');
  const [newTags, setNewTags] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [voiceNameDraft, setVoiceNameDraft] = useState('');
  const [retentionDraft, setRetentionDraft] = useState(30);
  const [notice, setNotice] = useState<string | null>(null);
  const pttHeldRef = useRef(false);

  useEffect(() => {
    if (!voiceSnapshot) void refreshVoiceSnapshot();
  }, [voiceSnapshot]);

  useEffect(() => {
    if (voiceSnapshot) {
      setSaveNoteAudio(voiceSnapshot.settings.retainNoteAudioDefault);
      setVoiceNameDraft(voiceSnapshot.settings.synthesisVoice ?? '');
      setRetentionDraft(voiceSnapshot.settings.transcriptRetentionDays);
    }
  }, [
    voiceSnapshot?.profileId,
    voiceSnapshot?.settings.retainNoteAudioDefault,
    voiceSnapshot?.settings.synthesisVoice,
    voiceSnapshot?.settings.transcriptRetentionDays,
  ]);

  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName.toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat || isTypingTarget(event.target)) return;
      const snap = useBrowserStore.getState().voiceSnapshot;
      if (!snap || snap.mode !== 'push_to_talk' || !snap.sessionId) return;
      if (snap.isPrivateWindow || snap.safeMode || snap.lockdownActive) return;
      event.preventDefault();
      if (pttHeldRef.current) return;
      pttHeldRef.current = true;
      void setPushToTalkHeld(true);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || isTypingTarget(event.target)) return;
      if (!pttHeldRef.current) return;
      pttHeldRef.current = false;
      void setPushToTalkHeld(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const snap = voiceSnapshot;
  const disabledWindow = isPrivateWindow || Boolean(snap?.isPrivateWindow);
  const guardBlocked = Boolean(snap?.safeMode || snap?.lockdownActive);
  const voiceEnabled = Boolean(snap?.settings.enabled);
  const sessionActive = Boolean(
    snap?.sessionId && !['ended', 'idle', 'error', 'ending'].includes(snap.state)
  );
  const controlsDisabled = disabledWindow || guardBlocked || !voiceEnabled || busy;
  const notesDisabled = disabledWindow || guardBlocked || busy;

  const liveNotesText = useMemo(
    () => (snap && snap.mode === 'notes' ? sessionTurnsText(snap, 'notes') : ''),
    [snap]
  );
  const liveDictationText = useMemo(
    () => (snap && snap.mode === 'dictation' ? sessionTurnsText(snap, 'dictation') : ''),
    [snap]
  );
  const filteredNotes = useMemo(() => {
    const list = snap?.notes ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.transcript.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [snap?.notes, search]);

  if (!snap) {
    return (
      <div className="space-y-3 text-xs">
        <div className="font-semibold text-sm">Verb Voice</div>
        <div className="text-[var(--verb-text-muted)]">Loading local voice status…</div>
        <button
          type="button"
          onClick={() => void refreshVoiceSnapshot()}
          className="h-7 px-2.5 rounded-md border text-[11px]"
          style={{ borderColor: 'var(--verb-border)' }}
        >
          Retry
        </button>
      </div>
    );
  }

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const startMode = (mode: VoiceSessionMode, trigger: 'ui' | 'push_to_talk' = 'ui') =>
    run(async () => {
      setNotice(null);
      setDictationResult(null);
      setLastSavedNote(null);
      await startVoiceMode(mode, { trigger });
    });

  const pttDown = () => {
    if (controlsDisabled) return;
    pttHeldRef.current = true;
    void run(async () => {
      const state = useBrowserStore.getState().voiceSnapshot;
      if (!state?.sessionId || state.mode !== 'push_to_talk') {
        await startVoiceMode('push_to_talk', { trigger: 'push_to_talk' });
      }
      if (pttHeldRef.current) await setPushToTalkHeld(true);
    });
  };
  const pttUp = () => {
    if (!pttHeldRef.current) return;
    pttHeldRef.current = false;
    void setPushToTalkHeld(false);
  };

  const handleCopy = (text: string) => {
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => {});
  };

  const diagnostics = snap.diagnostics;

  return (
    <div className="space-y-4 text-xs" data-testid="voice-panel">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Mic className="w-4 h-4 text-[#A3E635]" /> Verb Voice — Local, Private, On-Device
          </h2>
          <p className="text-[11px] text-[var(--verb-text-muted)] mt-0.5">
            Whisper speech recognition and local OS speech synthesis. No registration, no paid
            cloud speech APIs, no background recording.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[10px] uppercase tracking-wide text-[var(--verb-text-muted)]">
            Voice
          </span>
          <Toggle
            checked={voiceEnabled}
            disabled={disabledWindow || guardBlocked || busy}
            label="Enable local Voice"
            testId="voice-enable-toggle"
            onChange={(next) =>
              void run(async () => {
                if (next) await enableVoice();
                else await updateVoiceSettings({ enabled: false });
              })
            }
          />
          <button
            type="button"
            onClick={() => void refreshVoiceSnapshot()}
            className="h-7 w-7 inline-flex items-center justify-center rounded-md border"
            style={{ borderColor: 'var(--verb-border)' }}
            title="Refresh voice status"
            aria-label="Refresh voice status"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-1 border-b" style={{ borderColor: 'var(--verb-border)' }}>
        {(
          [
            ['voice', 'Voice'],
            ['notes', `Notes (${snap.notes.length})`],
            ['models', 'Models & Diagnostics'],
            ['settings', 'Settings'],
          ] as Array<[VoiceTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            data-testid={`voice-tab-${id}`}
            onClick={() => setTab(id)}
            className={`h-8 px-3 text-[11px] border-b-2 -mb-px ${
              tab === id
                ? 'border-[#A3E635] text-[#A3E635] font-semibold'
                : 'border-transparent text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {disabledWindow && (
        <div className="rounded-lg border border-[#A3E635]/30 bg-[#A3E635]/5 px-3 py-2 text-[11px] flex gap-2">
          <Lock className="w-4 h-4 text-[#A3E635] shrink-0" />
          <div>
            Voice, dictation, voice notes, read-aloud, transcripts and models are disabled in
            Private Windows. Shortcuts and microphone capture do not run here; traditional private
            browsing is unaffected.
          </div>
        </div>
      )}
      {guardBlocked && (
        <div
          className={`rounded-lg border px-3 py-2 text-[11px] flex gap-2 ${
            snap.lockdownActive
              ? 'border-red-500/40 bg-red-500/10 text-red-300'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
          }`}
        >
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <div>
            {snap.lockdownActive
              ? 'Emergency Lockdown is active. Voice capture, transcription, speech synthesis, voice notes, model downloads and queued spoken actions are stopped.'
              : 'Safe Mode is active. Voice capture, transcription, speech synthesis, voice notes, model downloads and queued spoken actions are stopped.'}{' '}
            Stop/mute controls remain available; unlock in Verb Guard to resume.
          </div>
        </div>
      )}
      {!voiceEnabled && !disabledWindow && !guardBlocked && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-300">
          Voice is turned off for this profile. Turn on the Voice switch to start conversations,
          dictation, notes or read-aloud.
        </div>
      )}
      {(voiceError || snap.error) && (
        <div
          className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-[11px] text-red-300 flex items-start justify-between gap-2"
          data-testid="voice-error"
        >
          <span className="flex gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {voiceError ?? snap.error}
          </span>
          <button
            type="button"
            onClick={() => setVoiceError(null)}
            className="underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-[#A3E635]/40 bg-[#A3E635]/10 px-3 py-2 text-[11px] text-[#A3E635]">
          {notice}
        </div>
      )}

      {tab === 'voice' && (
        <div className="space-y-4">
          <section
            className="rounded-lg border p-3 space-y-3"
            style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-bg)' }}
          >
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 flex-wrap" data-testid="voice-status" data-state={snap.state}>
                <span
                  className={`px-2 py-0.5 rounded font-mono text-[10px] ${
                    guardBlocked || disabledWindow
                      ? 'bg-red-500/15 text-red-300'
                      : sessionActive
                        ? 'bg-[#A3E635]/20 text-[#A3E635]'
                        : 'bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)]'
                  }`}
                >
                  {disabledWindow ? 'DISABLED IN PRIVATE WINDOW' : STATE_LABELS[snap.state] ?? snap.state}
                </span>
                {snap.mode && (
                  <span className="px-2 py-0.5 rounded bg-[var(--verb-surface-elevated)] text-[10px] font-mono">
                    {snap.mode}
                  </span>
                )}
                {snap.isMuted && (
                  <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px]">
                    Muted
                  </span>
                )}
                {snap.isListening && (
                  <span className="px-2 py-0.5 rounded bg-[#A3E635]/10 text-[#A3E635] text-[10px]">
                    Listening
                  </span>
                )}
                {(snap.isSpeaking || voicePlaying) && (
                  <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px]">
                    Speaking
                  </span>
                )}
                {snap.activeRouteKind && (
                  <span className="px-2 py-0.5 rounded bg-[var(--verb-surface-elevated)] text-[10px] font-mono">
                    route: {snap.activeRouteKind}
                  </span>
                )}
                {snap.activeAutopilotTaskId && (
                  <span className="px-2 py-0.5 rounded bg-[#A3E635]/10 text-[#A3E635] text-[10px] font-mono">
                    Autopilot: {snap.activeAutopilotTaskId.slice(0, 12)}
                  </span>
                )}
              </div>
              <div className="text-[10px] font-mono text-[var(--verb-text-muted)]">
                {snap.settings.language.toUpperCase()} · model {snap.settings.recognitionModelId}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Mic className="w-3.5 h-3.5 text-[var(--verb-text-muted)] shrink-0" />
              <div className="flex-1 h-2 rounded bg-[var(--verb-surface-elevated)] overflow-hidden">
                <div
                  className="h-full bg-[#A3E635] transition-[width] duration-75"
                  style={{ width: `${Math.min(100, Math.round(voiceLevel * 500))}%` }}
                />
              </div>
              <span className="font-mono text-[10px] text-[var(--verb-text-muted)] w-16 text-right">
                {voiceLevel > 0 ? voiceLevel.toFixed(3) : 'quiet'}
              </span>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                data-testid="voice-mode-conversation"
                disabled={controlsDisabled}
                onClick={() => void run(() => toggleVoiceConversation('ui'))}
                className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-md text-[11px] font-semibold disabled:opacity-40 ${
                  sessionActive && snap.mode === 'conversation'
                    ? 'bg-[#A3E635] text-[#111111]'
                    : 'border hover:bg-[var(--verb-surface-elevated)]'
                }`}
                style={
                  sessionActive && snap.mode === 'conversation'
                    ? undefined
                    : { borderColor: 'var(--verb-border)' }
                }
              >
                {sessionActive && snap.mode === 'conversation' ? (
                  <Square className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                {sessionActive && snap.mode === 'conversation'
                  ? 'Stop Conversation'
                  : 'Start Conversation'}
              </button>

              <button
                type="button"
                data-testid="voice-mode-push_to_talk"
                disabled={controlsDisabled}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  pttDown();
                }}
                onPointerUp={pttUp}
                onPointerCancel={pttUp}
                className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-md text-[11px] font-semibold disabled:opacity-40 ${
                  snap.mode === 'push_to_talk' && sessionActive
                    ? 'bg-[#A3E635] text-[#111111]'
                    : 'border hover:bg-[var(--verb-surface-elevated)]'
                }`}
                style={
                  snap.mode === 'push_to_talk' && sessionActive
                    ? undefined
                    : { borderColor: 'var(--verb-border)' }
                }
                title="Hold to talk; or start Push-to-Talk and hold Space"
              >
                <Mic className="w-3.5 h-3.5" /> Push-to-Talk {snap.pushToTalkHeld ? '(active)' : ''}
              </button>

              <button
                type="button"
                data-testid="voice-mode-dictation"
                disabled={controlsDisabled}
                onClick={() =>
                  void run(async () => {
                    if (sessionActive && snap.mode === 'dictation') {
                      const res = await stopDictationAction({
                        sessionId: snap.sessionId!,
                        save: false,
                      });
                      if (res) {
                        setDictationResult(res.text);
                        setNotice(
                          res.note
                            ? 'Dictation stopped and saved to Notes.'
                            : 'Dictation stopped. Copy the text or save it as a note.'
                        );
                      }
                    } else {
                      setDictationResult(null);
                      await startVoiceMode('dictation', { trigger: 'ui' });
                    }
                  })
                }
                className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-md text-[11px] font-semibold disabled:opacity-40 ${
                  sessionActive && snap.mode === 'dictation'
                    ? 'bg-[#A3E635] text-[#111111]'
                    : 'border hover:bg-[var(--verb-surface-elevated)]'
                }`}
                style={
                  sessionActive && snap.mode === 'dictation'
                    ? undefined
                    : { borderColor: 'var(--verb-border)' }
                }
              >
                <FileText className="w-3.5 h-3.5" />
                {sessionActive && snap.mode === 'dictation' ? 'Stop Dictation' : 'Dictation'}
              </button>

              <button
                type="button"
                data-testid="voice-mode-notes"
                disabled={controlsDisabled}
                onClick={() =>
                  void run(async () => {
                    if (sessionActive && snap.mode === 'notes') {
                      const res = await stopVoiceNotesAction({
                        sessionId: snap.sessionId!,
                        title: noteTitle.trim() || undefined,
                        saveAudio: saveNoteAudio,
                        tags: parseTags(noteTags),
                      });
                      if (res) {
                        setLastSavedNote(res.note);
                        setNotice(
                          res.note
                            ? `Voice note saved${res.note.audioAvailable ? ' with local WAV audio' : ' (text only, no raw audio stored)'}.`
                            : 'Stopped voice notes (no speech transcribed).'
                        );
                        setNoteTitle('');
                        setNoteTags('');
                      }
                    } else {
                      await startVoiceMode('notes', { trigger: 'ui' });
                    }
                  })
                }
                className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-md text-[11px] font-semibold disabled:opacity-40 ${
                  sessionActive && snap.mode === 'notes'
                    ? 'bg-[#A3E635] text-[#111111]'
                    : 'border hover:bg-[var(--verb-surface-elevated)]'
                }`}
                style={
                  sessionActive && snap.mode === 'notes'
                    ? undefined
                    : { borderColor: 'var(--verb-border)' }
                }
              >
                <StickyNote className="w-3.5 h-3.5" />
                {sessionActive && snap.mode === 'notes' ? 'Save & Stop Voice Note' : 'Voice Note'}
              </button>

              <button
                type="button"
                data-testid="voice-read-selection"
                disabled={controlsDisabled}
                onClick={() => void run(() => readAloudAction('selection'))}
                className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md border text-[11px] disabled:opacity-40"
                style={{ borderColor: 'var(--verb-border)' }}
                title="Read selected webpage text or open Reader article aloud"
              >
                <Volume2 className="w-3.5 h-3.5" /> Read Aloud
              </button>

              <button
                type="button"
                data-testid="voice-read-article"
                disabled={controlsDisabled}
                onClick={() => void run(() => readAloudAction('article'))}
                className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md border text-[11px] disabled:opacity-40"
                style={{ borderColor: 'var(--verb-border)' }}
                title="Read the open Reader Mode article aloud"
              >
                <Volume2 className="w-3.5 h-3.5" /> Read Article
              </button>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                data-testid="voice-interrupt"
                disabled={disabledWindow || !snap.sessionId}
                onClick={() => void run(() => interruptVoiceAction())}
                className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md border text-[11px] disabled:opacity-40"
                style={{ borderColor: 'var(--verb-border)' }}
                title="Interrupt current speech or response"
              >
                <Pause className="w-3.5 h-3.5" /> Interrupt
              </button>
              <button
                type="button"
                data-testid="voice-mute"
                disabled={disabledWindow || !snap.sessionId}
                onClick={() => void run(() => toggleVoiceMute())}
                className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md border text-[11px] disabled:opacity-40"
                style={{ borderColor: 'var(--verb-border)' }}
              >
                {snap.isMuted ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                {snap.isMuted ? 'Unmute' : 'Mute'}
              </button>
              <button
                type="button"
                data-testid="voice-stop"
                disabled={disabledWindow || !snap.sessionId}
                onClick={() => void run(() => stopVoiceSessionById(snap.sessionId ?? undefined))}
                className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md border text-[11px] text-red-300 disabled:opacity-40"
                style={{ borderColor: 'var(--verb-border)' }}
              >
                <Square className="w-3.5 h-3.5" /> Stop Voice
              </button>
              {snap.settings.conversationMode === 'full_duplex_experimental' && (
                <span className="text-[10px] text-amber-300">
                  Experimental full-duplex setting stored; turn-based with barge-in is the verified
                  mode.
                </span>
              )}
            </div>

            {snap.state === 'requesting_permission' && (
              <div className="text-[11px] text-amber-300">
                Waiting for microphone permission. Verb only captures while a voice session is
                active; capture stops on Stop, Mute, Safe Mode, Lockdown or window close.
              </div>
            )}

            {snap.mode === 'push_to_talk' && sessionActive && (
              <div className="text-[11px] text-[var(--verb-text-muted)]">
                Push-to-Talk: hold the button or hold Space to talk; release to transcribe. Keep
                holding through the permission prompt.
              </div>
            )}

            {(snap.mode === 'dictation') && sessionActive && (
              <div
                className="rounded-md border p-2.5 space-y-1.5"
                style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-surface)' }}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[11px]">Live dictation</span>
                  <button
                    type="button"
                    onClick={() => handleCopy(liveDictationText)}
                    className="h-6 px-2 rounded border text-[10px] inline-flex items-center gap-1"
                    style={{ borderColor: 'var(--verb-border)' }}
                  >
                    {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="text-xs whitespace-pre-wrap min-h-[24px]" data-testid="voice-dictation-text">
                  {liveDictationText || (
                    <span className="text-[var(--verb-text-muted)]">
                      Speak after granting microphone access…
                    </span>
                  )}
                  {snap.partialTranscript && (
                    <span className="text-[var(--verb-text-muted)]"> {snap.partialTranscript}</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="voice-dictation-save"
                    onClick={() =>
                      void run(async () => {
                        if (!snap.sessionId) return;
                        const res = await stopDictationAction({
                          sessionId: snap.sessionId,
                          save: true,
                        });
                        if (res) {
                          setDictationResult(res.text);
                          setNotice(
                            res.note
                              ? 'Dictation stopped and saved as a voice note.'
                              : 'Dictation stopped (nothing to save).'
                          );
                        }
                      })
                    }
                    className="h-7 px-2.5 rounded-md bg-[#A3E635] text-[#111111] text-[11px] font-semibold"
                  >
                    Stop &amp; Save Note
                  </button>
                </div>
              </div>
            )}

            {dictationResult !== null && !(snap.mode === 'dictation' && sessionActive) && (
              <div
                className="rounded-md border p-2.5 space-y-1.5"
                style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-surface)' }}
                data-testid="voice-dictation-result"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[11px]">Dictation result</span>
                  <button
                    type="button"
                    onClick={() => handleCopy(dictationResult)}
                    className="h-6 px-2 rounded border text-[10px] inline-flex items-center gap-1"
                    style={{ borderColor: 'var(--verb-border)' }}
                  >
                    {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="text-xs whitespace-pre-wrap">
                  {dictationResult || (
                    <span className="text-[var(--verb-text-muted)]">No speech recognized.</span>
                  )}
                </div>
                {dictationResult.trim() && (
                  <button
                    type="button"
                    onClick={() =>
                      void run(async () => {
                        const res = await createVoiceNoteAction({
                          title: `Dictation ${new Date().toLocaleString()}`,
                          transcript: dictationResult,
                          language: snap.settings.language === 'auto' ? 'en' : snap.settings.language,
                        });
                        if (res?.note) setNotice('Dictation saved to Voice Notes.');
                      })
                    }
                    className="h-7 px-2.5 rounded-md border text-[11px]"
                    style={{ borderColor: 'var(--verb-border)' }}
                  >
                    Save as Note
                  </button>
                )}
              </div>
            )}

            {(snap.mode === 'notes' && sessionActive) && (
              <div
                className="rounded-md border p-2.5 space-y-2"
                style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-surface)' }}
              >
                <div className="font-semibold text-[11px]">Recording voice note (local)</div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    placeholder="Note title (optional)"
                    aria-label="Voice note title"
                    className="h-7 px-2 rounded border bg-[var(--verb-bg)] text-xs outline-none"
                    style={{ borderColor: 'var(--verb-border)' }}
                  />
                  <input
                    value={noteTags}
                    onChange={(e) => setNoteTags(e.target.value)}
                    placeholder="tags, comma separated"
                    aria-label="Voice note tags"
                    className="h-7 px-2 rounded border bg-[var(--verb-bg)] text-xs outline-none"
                    style={{ borderColor: 'var(--verb-border)' }}
                  />
                </div>
                <label className="flex items-center justify-between gap-2 text-[11px]">
                  <span>
                    Also save raw audio for this note as a local WAV (off by default, max 10 min,
                    private profile storage).
                  </span>
                  <input
                    type="checkbox"
                    data-testid="voice-note-save-audio"
                    checked={saveNoteAudio}
                    onChange={(e) => setSaveNoteAudio(e.target.checked)}
                    className="accent-[#A3E635]"
                  />
                </label>
                <div
                  className="text-xs whitespace-pre-wrap min-h-[40px] rounded border p-2 bg-[var(--verb-bg)]"
                  style={{ borderColor: 'var(--verb-border)' }}
                  data-testid="voice-notes-live-text"
                >
                  {liveNotesText || (
                    <span className="text-[var(--verb-text-muted)]">
                      Listening locally… speak to capture note text.
                    </span>
                  )}
                  {snap.partialTranscript && (
                    <span className="text-[var(--verb-text-muted)]"> {snap.partialTranscript}</span>
                  )}
                </div>
                <button
                  type="button"
                  data-testid="voice-notes-save"
                  onClick={() =>
                    void run(async () => {
                      if (!snap.sessionId) return;
                      const res = await stopVoiceNotesAction({
                        sessionId: snap.sessionId,
                        title: noteTitle.trim() || undefined,
                        saveAudio: saveNoteAudio,
                        tags: parseTags(noteTags),
                      });
                      if (res) {
                        setLastSavedNote(res.note);
                        setNotice(
                          res.note
                            ? `Voice note saved${res.note.audioAvailable ? ' with local WAV audio' : ' (text only, no raw audio stored)'}.`
                            : 'Stopped voice notes (no speech transcribed).'
                        );
                        setNoteTitle('');
                        setNoteTags('');
                      }
                    })
                  }
                  className="h-7 px-2.5 rounded-md bg-[#A3E635] text-[#111111] text-[11px] font-semibold"
                >
                  <Save className="w-3.5 h-3.5 inline mr-1" /> Save &amp; Stop Voice Note
                </button>
              </div>
            )}
            {lastSavedNote && !(snap.mode === 'notes' && sessionActive) && (
              <div className="text-[11px] text-[#A3E635]">
                Saved note “{lastSavedNote.title}” — {lastSavedNote.audioAvailable ? 'audio stored locally' : 'text only, no audio stored'}.
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div
                className="rounded-md border p-2.5"
                style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-surface)' }}
              >
                <div className="text-[10px] uppercase text-[var(--verb-text-muted)] mb-1">
                  Latest speech transcript
                </div>
                <div className="whitespace-pre-wrap min-h-[20px]" data-testid="voice-transcript">
                  {snap.finalTranscript || (
                    <span className="text-[var(--verb-text-muted)]">No speech yet.</span>
                  )}
                  {snap.partialTranscript && (
                    <span className="text-[var(--verb-text-muted)]"> {snap.partialTranscript}</span>
                  )}
                </div>
              </div>
              <div
                className="rounded-md border p-2.5"
                style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-surface)' }}
              >
                <div className="text-[10px] uppercase text-[var(--verb-text-muted)] mb-1">
                  Last assistant / spoken response
                </div>
                <div className="whitespace-pre-wrap min-h-[20px]" data-testid="voice-assistant-text">
                  {snap.lastAssistantText || (
                    <span className="text-[var(--verb-text-muted)]">No response yet.</span>
                  )}
                </div>
                {voiceAudioFallback && (
                  <div className="text-[10px] text-amber-300 mt-1">
                    Text only: {voiceAudioFallback}
                  </div>
                )}
              </div>
            </div>

            {voiceAutopilotStatus && (
              <div className="text-[11px] text-[var(--verb-text-muted)]">
                Autopilot update: {voiceAutopilotStatus} — spoken words cannot approve Autopilot
                actions; review approvals in Verb Guard.
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const text = textDraft.trim();
                if (!text) return;
                void run(async () => {
                  await sendVoiceTextAction(text, {
                    ...(snap.sessionId ? { sessionId: snap.sessionId } : {}),
                  });
                  setTextDraft('');
                });
              }}
              className="flex items-center gap-1.5"
            >
              <input
                data-testid="voice-text-input"
                value={textDraft}
                onChange={(e) => setTextDraft(e.target.value)}
                disabled={controlsDisabled}
                placeholder="Type a command or question for local Voice (e.g. 'open bookmarks', 'start autopilot …')"
                aria-label="Voice text input"
                className="flex-1 h-8 px-2.5 rounded-md border bg-[var(--verb-surface)] text-xs outline-none focus:border-[#A3E635] disabled:opacity-40"
                style={{ borderColor: 'var(--verb-border)' }}
              />
              <button
                type="submit"
                data-testid="voice-text-submit"
                disabled={controlsDisabled || !textDraft.trim()}
                className="h-8 px-3 rounded-md bg-[#A3E635] text-[#111111] text-[11px] font-semibold disabled:opacity-40 inline-flex items-center gap-1"
              >
                <Send className="w-3.5 h-3.5" /> Send
              </button>
            </form>

            {snap.turns.length > 0 && (
              <div className="space-y-1">
                <div className="text-[10px] uppercase text-[var(--verb-text-muted)]">
                  Recent local transcript turns (profile-scoped)
                </div>
                <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                  {snap.turns.slice(-6).map((turn) => (
                    <div key={turn.id} className="text-[11px] flex gap-2">
                      <span className="font-mono text-[10px] text-[var(--verb-text-muted)] shrink-0">
                        {turn.role}:
                      </span>
                      <span className="min-w-0 break-words">
                        {turn.text}
                        {turn.routeKind && (
                          <span className="ml-1 text-[10px] text-[var(--verb-text-muted)]">
                            [{turn.routeLabel ?? turn.routeKind}]
                          </span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          <div className="text-[11px] text-[var(--verb-text-muted)] leading-relaxed">
            Voice replies follow the same Verb Guard rules as typed input: spoken words cannot
            approve external actions, bypass login/CAPTCHA walls, or grant the agent OS/terminal
            access. Autopilot approvals stay visual in Verb Guard. Private Windows disable voice.
          </div>
        </div>
      )}

      {tab === 'notes' && (
        <div className="space-y-4">
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="font-semibold text-xs">Profile Voice Notes ({snap.notes.length})</div>
              <div className="flex items-center gap-1.5">
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search notes or tags"
                  aria-label="Search voice notes"
                  data-testid="voice-notes-search"
                  className="h-7 px-2 rounded border bg-[var(--verb-surface)] text-[11px] outline-none"
                  style={{ borderColor: 'var(--verb-border)' }}
                />
                <button
                  type="button"
                  onClick={() => void refreshVoiceSnapshot()}
                  className="h-7 w-7 inline-flex items-center justify-center rounded border"
                  style={{ borderColor: 'var(--verb-border)' }}
                  title="Refresh notes"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            {disabledWindow ? (
              <div className="text-[11px] text-[var(--verb-text-muted)]">
                Voice notes are not shown in Private Windows.
              </div>
            ) : filteredNotes.length === 0 ? (
              <div
                className="text-[11px] text-[var(--verb-text-muted)] rounded-lg border p-3"
                style={{ borderColor: 'var(--verb-border)' }}
              >
                {snap.notes.length === 0
                  ? 'No voice notes yet. Start a Voice Note or dictation, or create a typed note below.'
                  : 'No notes match your search.'}
              </div>
            ) : (
              <div className="space-y-2">
                {filteredNotes.map((note) => (
                  <VoiceNoteItem
                    key={note.id}
                    note={note}
                    disabled={notesDisabled}
                    onDone={() => void refreshVoiceSnapshot()}
                  />
                ))}
              </div>
            )}
          </section>

          {!disabledWindow && (
            <section
              className="rounded-lg border p-3 space-y-2"
              style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-bg)' }}
            >
              <div className="font-semibold text-xs">Create Typed Note</div>
              <input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Title (optional)"
                aria-label="New note title"
                data-testid="voice-note-new-title"
                className="w-full h-7 px-2 rounded border bg-[var(--verb-surface)] text-xs outline-none"
                style={{ borderColor: 'var(--verb-border)' }}
              />
              <textarea
                value={newTranscript}
                onChange={(e) => setNewTranscript(e.target.value)}
                rows={3}
                placeholder="Note text…"
                aria-label="New note transcript"
                data-testid="voice-note-new-transcript"
                className="w-full p-2 rounded border bg-[var(--verb-surface)] text-xs outline-none resize-y"
                style={{ borderColor: 'var(--verb-border)' }}
              />
              <div className="flex items-center gap-2">
                <input
                  value={newTags}
                  onChange={(e) => setNewTags(e.target.value)}
                  placeholder="tags, comma separated"
                  aria-label="New note tags"
                  className="flex-1 h-7 px-2 rounded border bg-[var(--verb-surface)] text-xs outline-none"
                  style={{ borderColor: 'var(--verb-border)' }}
                />
                <button
                  type="button"
                  data-testid="voice-note-create"
                  disabled={notesDisabled || !newTranscript.trim()}
                  onClick={() =>
                    void run(async () => {
                      const res = await createVoiceNoteAction({
                        ...(newTitle.trim() ? { title: newTitle.trim() } : {}),
                        transcript: newTranscript.trim(),
                        language: snap.settings.language === 'auto' ? 'en' : snap.settings.language,
                        tags: parseTags(newTags),
                      });
                      if (res?.note) {
                        setNewTitle('');
                        setNewTranscript('');
                        setNewTags('');
                        setNotice('Note saved locally for this profile.');
                      }
                    })
                  }
                  className="h-7 px-3 rounded-md bg-[#A3E635] text-[#111111] text-[11px] font-semibold disabled:opacity-40"
                >
                  Save Note
                </button>
              </div>
            </section>
          )}

          {!disabledWindow && (
            <section
              className="rounded-lg border border-red-500/30 p-3 space-y-2"
              style={{ backgroundColor: 'var(--verb-bg)' }}
            >
              <div className="font-semibold text-xs text-red-300">Clear Local Voice History</div>
              <div className="text-[11px] text-[var(--verb-text-muted)]">
                Default: no raw audio is stored. Transcripts are profile-scoped; retention runs
                automatically according to settings.
              </div>
              {confirmClear ? (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() =>
                      void run(async () => {
                        await clearVoiceHistoryAction(false);
                        setConfirmClear(false);
                        setNotice('Local voice transcripts and sessions cleared.');
                      })
                    }
                    className="h-7 px-2.5 rounded-md border border-red-500/50 text-red-300 text-[11px]"
                  >
                    Confirm: Clear Transcripts &amp; Sessions
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void run(async () => {
                        await clearVoiceHistoryAction(true);
                        setConfirmClear(false);
                        setNotice('Local voice transcripts, sessions, notes and saved note audio cleared.');
                      })
                    }
                    className="h-7 px-2.5 rounded-md bg-red-500/20 text-red-300 text-[11px]"
                  >
                    Confirm: Also Delete All Notes &amp; Audio
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="h-7 px-2.5 rounded-md border text-[11px]"
                    style={{ borderColor: 'var(--verb-border)' }}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  data-testid="voice-clear-history"
                  onClick={() => setConfirmClear(true)}
                  className="h-7 px-2.5 rounded-md border border-red-500/40 text-red-300 text-[11px] inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Clear Voice History…
                </button>
              )}
            </section>
          )}
        </div>
      )}

      {tab === 'models' && (
        <div className="space-y-4">
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-semibold text-xs">Local Speech Recognition Models</div>
                <div className="text-[11px] text-[var(--verb-text-muted)]">
                  Each model is downloaded from the allowlisted catalog and must pass size + SHA-256
                  verification before it can be used. Existing verified files in the local whisper
                  cache are adopted offline after re-verification (opt out with
                  VERB_VOICE_DISABLE_LOCAL_CACHE=1).
                </div>
              </div>
              <button
                type="button"
                onClick={() => void refreshVoiceSnapshot()}
                className="h-7 w-7 inline-flex items-center justify-center rounded border shrink-0"
                style={{ borderColor: 'var(--verb-border)' }}
                title="Refresh models"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
            <VoiceModelCatalog
              catalog={snap.modelCatalog}
              installed={snap.installedModels}
              downloads={snap.downloads}
              disabled={controlsDisabled}
              disabledReason={
                disabledWindow
                  ? 'Models and downloads are disabled in Private Windows.'
                  : guardBlocked
                    ? 'Models and downloads are disabled during Safe Mode / Emergency Lockdown.'
                    : !voiceEnabled
                      ? 'Turn on Voice to manage model downloads.'
                      : undefined
              }
              onDownload={(modelId) => void run(() => downloadVoiceModelAction(modelId))}
              onCancel={(modelId) => void run(() => cancelVoiceModelDownloadAction(modelId))}
              onDelete={(modelId) => void run(() => deleteVoiceModelAction(modelId))}
            />
          </section>

          <section
            className="rounded-lg border p-3 space-y-2"
            style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-bg)' }}
          >
            <div className="font-semibold text-xs">Local Capabilities &amp; Diagnostics</div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div>
                <span className="text-[var(--verb-text-muted)]">Platform: </span>
                <span className="font-mono">
                  {diagnostics.platform} / {diagnostics.architecture}
                </span>
              </div>
              <div>
                <span className="text-[var(--verb-text-muted)]">CPU-only inference forced: </span>
                <span className="font-mono">{diagnostics.cpuOnlyForced ? 'yes' : 'no'}</span>
              </div>
              <div className="col-span-2">
                <span className="text-[var(--verb-text-muted)]">STT: </span>
                <span className="font-mono">{diagnostics.sttProvider}</span>{' '}
                <span className={diagnostics.sttBinaryAvailable ? 'text-[#A3E635]' : 'text-red-300'}>
                  {diagnostics.sttBinaryAvailable ? 'binary available' : 'binary unavailable'}
                </span>{' '}
                — {diagnostics.sttBinaryDetail}
              </div>
              <div className="col-span-2">
                <span className="text-[var(--verb-text-muted)]">TTS: </span>
                <span className="font-mono">{diagnostics.ttsProvider}</span>{' '}
                <span className={diagnostics.ttsAvailable ? 'text-[#A3E635]' : 'text-amber-300'}>
                  {diagnostics.ttsAvailable ? 'available' : 'unavailable — text-only fallback'}
                </span>{' '}
                — {diagnostics.ttsDetail}
              </div>
              <div className="col-span-2">
                <span className="text-[var(--verb-text-muted)]">Selected model: </span>
                <span className="font-mono">{diagnostics.selectedModelId}</span> ·{' '}
                {diagnostics.selectedModelInstalled
                  ? diagnostics.selectedModelVerified
                    ? 'installed & verified'
                    : 'installed but failing verification'
                  : 'not installed for this profile'}
              </div>
            </div>
            <div className="space-y-1.5 pt-1">
              {diagnostics.languages.map((lang) => (
                <div
                  key={lang.language}
                  className="rounded-md border p-2 text-[11px]"
                  style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-surface)' }}
                  data-testid={`voice-lang-${lang.language}`}
                >
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold">{lang.label}</span>
                    <span className="font-mono text-[10px]">{lang.language}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] ${
                        lang.recognitionSupported
                          ? 'bg-[#A3E635]/15 text-[#A3E635]'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      STT {lang.recognitionSupported ? 'supported' : 'needs model'}
                      {lang.recognitionVerifiedOnHost ? ' · verified this host' : ' · not verified this host'}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] ${
                        lang.synthesisSupported
                          ? 'bg-[#A3E635]/15 text-[#A3E635]'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      TTS {lang.synthesisSupported ? `voice: ${lang.synthesisVoice}` : 'text-only fallback'}
                      {lang.synthesisVerifiedOnHost ? ' · verified this host' : ' · not verified this host'}
                    </span>
                  </div>
                  <div className="text-[10px] text-[var(--verb-text-muted)] mt-1">{lang.note}</div>
                </div>
              ))}
            </div>
            {diagnostics.limitations.length > 0 && (
              <div className="text-[11px] text-amber-300 space-y-1">
                {diagnostics.limitations.map((limit) => (
                  <div key={limit}>• {limit}</div>
                ))}
              </div>
            )}
            <div className="text-[10px] text-[var(--verb-text-muted)]">{diagnostics.privacyNote}</div>
          </section>
        </div>
      )}

      {tab === 'settings' && (
        <div className="space-y-4">
          <section
            className="rounded-lg border p-3 space-y-3"
            style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-bg)' }}
          >
            <div className="font-semibold text-xs">Language &amp; Engine</div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1 text-[11px]">
                <span className="text-[var(--verb-text-muted)]">Spoken language</span>
                <select
                  data-testid="voice-setting-language"
                  value={snap.settings.language}
                  disabled={controlsDisabled}
                  onChange={(e) =>
                    void updateVoiceSettings({ language: e.target.value as VoiceLanguage })
                  }
                  className="w-full h-8 px-2 rounded border bg-[var(--verb-surface)] text-xs outline-none disabled:opacity-40"
                  style={{ borderColor: 'var(--verb-border)' }}
                >
                  <option value="auto">Auto-detect (English / Hindi / Marathi)</option>
                  <option value="en">English</option>
                  <option value="hi">Hindi</option>
                  <option value="mr">Marathi (text-only TTS without local voice)</option>
                </select>
              </label>
              <label className="block space-y-1 text-[11px]">
                <span className="text-[var(--verb-text-muted)]">Recognition model</span>
                <select
                  data-testid="voice-setting-model"
                  value={snap.settings.recognitionModelId}
                  disabled={controlsDisabled}
                  onChange={(e) =>
                    void updateVoiceSettings({ recognitionModelId: e.target.value })
                  }
                  className="w-full h-8 px-2 rounded border bg-[var(--verb-surface)] text-xs outline-none disabled:opacity-40"
                  style={{ borderColor: 'var(--verb-border)' }}
                >
                  {snap.modelCatalog.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.name} ({formatBytes(model.sizeBytes)})
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1 text-[11px]">
                <span className="text-[var(--verb-text-muted)]">
                  Preferred local system voice (optional)
                </span>
                <div className="flex gap-1.5">
                  <input
                    value={voiceNameDraft}
                    disabled={controlsDisabled}
                    onChange={(e) => setVoiceNameDraft(e.target.value)}
                    placeholder="Automatic"
                    aria-label="Preferred system voice"
                    className="flex-1 h-8 px-2 rounded border bg-[var(--verb-surface)] text-xs outline-none disabled:opacity-40"
                    style={{ borderColor: 'var(--verb-border)' }}
                  />
                  <button
                    type="button"
                    disabled={controlsDisabled}
                    onClick={() =>
                      void updateVoiceSettings({
                        synthesisVoice: voiceNameDraft.trim() || null,
                      })
                    }
                    className="h-8 px-2.5 rounded border text-[11px] disabled:opacity-40"
                    style={{ borderColor: 'var(--verb-border)' }}
                  >
                    Save
                  </button>
                </div>
              </label>
              <div className="space-y-2">
                <RangeSetting
                  label="Speech rate (words per minute)"
                  value={snap.settings.speechRate}
                  min={100}
                  max={320}
                  step={5}
                  disabled={controlsDisabled}
                  testId="voice-setting-rate"
                  onCommit={(value) => void updateVoiceSettings({ speechRate: value })}
                />
                <RangeSetting
                  label="Microphone VAD sensitivity"
                  value={Number(snap.settings.sensitivity.toFixed(2))}
                  min={0}
                  max={1}
                  step={0.05}
                  disabled={controlsDisabled}
                  testId="voice-setting-sensitivity"
                  onCommit={(value) => void updateVoiceSettings({ sensitivity: value })}
                />
              </div>
            </div>
            <div className="text-[10px] text-[var(--verb-text-muted)]">
              Marathi recognition works with a local Whisper model; local Marathi (mr_IN) speech
              synthesis requires an installed OS voice. Without one, replies are shown as text only
              — Verb never substitutes Hindi or a paid cloud voice.
            </div>
          </section>

          <section
            className="rounded-lg border p-3 space-y-2.5"
            style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-bg)' }}
          >
            <div className="font-semibold text-xs">Conversation &amp; Privacy Behavior</div>
            {(
              [
                [
                  'autoSpeakResponses',
                  'Speak assistant replies aloud',
                  'Uses local OS speech synthesis; unsupported languages stay text-only.',
                ],
                [
                  'bargeInEnabled',
                  'Barge-in (interrupt speech by talking)',
                  'Microphone stays available during spoken replies so new speech can interrupt.',
                ],
                [
                  'partialTranscripts',
                  'Show advisory partial transcripts',
                  'Partials are hints only; the finalized transcript is authoritative.',
                ],
                [
                  'autopilotSpokenUpdates',
                  'Speak Autopilot progress updates',
                  'Spoken updates are informational only; approvals remain visual in Verb Guard.',
                ],
                [
                  'persistTranscripts',
                  'Persist local transcripts for this profile',
                  'Stored in the profile-scoped local database; private windows are excluded.',
                ],
              ] as Array<[keyof VoiceSnapshot['settings'], string, string]>
            ).map(([key, label, hint]) => (
              <div key={key} className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[11px]">{label}</div>
                  <div className="text-[10px] text-[var(--verb-text-muted)]">{hint}</div>
                </div>
                <Toggle
                  checked={Boolean(snap.settings[key])}
                  disabled={controlsDisabled}
                  label={label}
                  testId={`voice-setting-${key}`}
                  onChange={(next) => void updateVoiceSettings({ [key]: next })}
                />
              </div>
            ))}
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px]">
                  Save raw audio for voice notes by default (local WAV)
                </div>
                <div className="text-[10px] text-[var(--verb-text-muted)]">
                  Off by default. When enabled per note, a 16 kHz mono WAV is stored locally for
                  that profile (max 10 minutes) and deleted with the note.
                </div>
              </div>
              <Toggle
                checked={snap.settings.retainNoteAudioDefault}
                disabled={controlsDisabled}
                label="Save raw audio for voice notes by default"
                testId="voice-setting-retainNoteAudioDefault"
                onChange={(next) => void updateVoiceSettings({ retainNoteAudioDefault: next })}
              />
            </div>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px]">Persist saved dictation history as notes</div>
                <div className="text-[10px] text-[var(--verb-text-muted)]">
                  When off, dictation stays transient unless you choose Stop &amp; Save Note.
                </div>
              </div>
              <Toggle
                checked={snap.settings.saveDictationHistory}
                disabled={controlsDisabled}
                label="Persist saved dictation history"
                testId="voice-setting-saveDictationHistory"
                onChange={(next) => void updateVoiceSettings({ saveDictationHistory: next })}
              />
            </div>
            <div className="flex items-end gap-2">
              <label className="block space-y-1 text-[11px] flex-1">
                <span className="text-[var(--verb-text-muted)]">
                  Transcript &amp; session retention (days; 0 = keep until manual clear)
                </span>
                <input
                  type="number"
                  min={0}
                  max={3650}
                  value={retentionDraft}
                  disabled={controlsDisabled}
                  onChange={(e) => setRetentionDraft(Number(e.target.value))}
                  onBlur={() => {
                    if (retentionDraft !== snap.settings.transcriptRetentionDays) {
                      void updateVoiceSettings({
                        transcriptRetentionDays: Math.max(
                          0,
                          Math.min(3650, Math.round(retentionDraft || 0))
                        ),
                      });
                    }
                  }}
                  data-testid="voice-setting-retention"
                  className="w-28 h-8 px-2 rounded border bg-[var(--verb-surface)] text-xs outline-none disabled:opacity-40"
                  style={{ borderColor: 'var(--verb-border)' }}
                />
              </label>
              <div className="text-[10px] text-[var(--verb-text-muted)]">
                Retention cleanup runs on startup, every 10 minutes, and when opening Voice.
              </div>
            </div>
            <div className="text-[10px] text-[var(--verb-text-muted)]">
              Full-duplex setting: {snap.settings.conversationMode === 'full_duplex_experimental' ? 'experimental (stored, not claimed verified)' : 'turn-based (verified mode with barge-in)'}.
            </div>
          </section>

          <section
            className="rounded-lg border p-3 space-y-2"
            style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-bg)' }}
          >
            <div className="font-semibold text-xs">Reset / Clear</div>
            <div className="text-[11px] text-[var(--verb-text-muted)]">
              Terminal shortcuts: Cmd/Ctrl+Shift+V toggles Conversation, Cmd/Ctrl+Shift+D starts
              Dictation, Cmd/Ctrl+Alt+N starts a Voice Note, Cmd/Ctrl+Alt+R reads aloud,
              Cmd/Ctrl+Shift+M mutes, Cmd/Ctrl+Shift+Backspace stops voice.
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={notesDisabled}
                onClick={() =>
                  void run(async () => {
                    await clearVoiceHistoryAction(false);
                    setNotice('Voice transcripts and session history cleared for this profile.');
                  })
                }
                className="h-7 px-2.5 rounded border text-[11px] text-red-300 disabled:opacity-40"
                style={{ borderColor: 'var(--verb-border)' }}
              >
                Clear Voice Transcript History
              </button>
              <button
                type="button"
                disabled={controlsDisabled}
                onClick={() =>
                  void updateVoiceSettings({
                    setupCompleted: true,
                    setupSkipped: false,
                  })
                }
                className="h-7 px-2.5 rounded border text-[11px] disabled:opacity-40"
                style={{ borderColor: 'var(--verb-border)' }}
              >
                Mark Local Voice Setup Reviewed
              </button>
            </div>
          </section>
        </div>
      )}

      <div className="flex items-center gap-2 text-[10px] text-[var(--verb-text-muted)]">
        {snap.voiceAllowedInWindow ? (
          <CheckCircle2 className="w-3.5 h-3.5 text-[#A3E635]" />
        ) : (
          <AlertTriangle className="w-3.5 h-3.5 text-amber-300" />
        )}
        {snap.voiceAllowedInWindow
          ? 'Voice is available in this window for the active profile.'
          : 'Voice is currently disabled in this window (see status above).'}
        {voicePlaying && <span>· Audio playing locally</span>}
      </div>
    </div>
  );
}
