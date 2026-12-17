import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  Copy,
  Download,
  Edit2,
  EyeOff,
  FileText,
  Layers,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Shield,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ActivePanelId,
  AssistantLanguage,
  AssistantSnapshot,
  ContextSourceRecord,
  ExplainDepth,
  IntelligenceTaskMode,
  SummaryLength,
  TabSnapshot,
  VerbPulseSnapshot,
  WriteTone,
} from '@verb/shared-types';
import { SafeMarkdown } from './SafeMarkdown.js';

interface IntelligenceSidebarProps {
  open: boolean;
  width: number;
  snapshot: AssistantSnapshot | null;
  pulseSnapshot: VerbPulseSnapshot | null;
  tabs: TabSnapshot[];
  activeTabId: string | null;
  streamingTextByMessageId: Record<string, string>;
  onClose: () => void;
  onWidthChange: (nextWidth: number) => void;
  onOpenPanel: (panel: ActivePanelId) => void;
}

const MODE_LABELS: Array<{ id: IntelligenceTaskMode; label: string }> = [
  { id: 'chat', label: 'Chat' },
  { id: 'explain', label: 'Explain' },
  { id: 'summarize', label: 'Summarize' },
  { id: 'translate', label: 'Translate' },
  { id: 'compare', label: 'Compare' },
  { id: 'study', label: 'Study' },
  { id: 'write', label: 'Write' },
];

export function IntelligenceSidebar({
  open,
  width,
  snapshot,
  pulseSnapshot,
  tabs,
  activeTabId,
  streamingTextByMessageId,
  onClose,
  onWidthChange,
  onOpenPanel,
}: IntelligenceSidebarProps) {
  const [taskMode, setTaskMode] = useState<IntelligenceTaskMode>('chat');
  const [prompt, setPrompt] = useState('');
  const [explainDepth, setExplainDepth] = useState<ExplainDepth>('detailed');
  const [summaryLength, setSummaryLength] = useState<SummaryLength>('bullets');
  const [targetLanguage, setTargetLanguage] = useState<AssistantLanguage>('en');
  const [writeTone, setWriteTone] = useState<WriteTone>('professional');
  const [studyKind, setStudyKind] = useState<'notes' | 'quiz' | 'flashcards'>('notes');
  const [writeKind, setWriteKind] = useState<
    'email' | 'message' | 'note' | 'cover_letter' | 'summary' | 'report' | 'rewrite'
  >('email');
  const [compareCriteria, setCompareCriteria] = useState('');
  const [showComparePicker, setShowComparePicker] = useState(false);
  const [selectedCompareTabIds, setSelectedCompareTabIds] = useState<string[]>([]);
  const [inspectedSourceId, setInspectedSourceId] = useState<string | null>(null);
  const [convSearch, setConvSearch] = useState('');
  const [editingConvTitle, setEditingConvTitle] = useState<string | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (snapshot?.preferences) {
      setExplainDepth(snapshot.preferences.explainDepth);
      setSummaryLength(snapshot.preferences.summaryLength);
      setTargetLanguage(snapshot.preferences.defaultLanguage);
      setWriteTone(snapshot.preferences.writeTone);
    }
  }, [snapshot?.preferences]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [snapshot?.messages.length, streamingTextByMessageId]);

  const filteredConversations = useMemo(() => {
    const list = snapshot?.conversations ?? [];
    const q = convSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((c) => c.title.toLowerCase().includes(q));
  }, [snapshot?.conversations, convSearch]);

  const inspectedSource: ContextSourceRecord | null = useMemo(() => {
    if (!inspectedSourceId || !snapshot) return null;
    return snapshot.attachedSources.find((s) => s.id === inspectedSourceId) ?? null;
  }, [inspectedSourceId, snapshot]);

  const startResizeDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = width;
    const onMove = (moveEv: MouseEvent) => {
      const delta = startX - moveEv.clientX;
      const clamped = Math.max(280, Math.min(620, startWidth + delta));
      onWidthChange(clamped);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      void window.verbBrowser.updateAssistantPrefs({ sidebarWidth: width });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const currentRecommendation = useMemo(() => {
    if (!snapshot || snapshot.recommendations.length === 0) return null;
    const lockedId = snapshot.preferences.lockedModelId;
    if (lockedId) {
      return snapshot.recommendations.find((r) => r.modelId === lockedId) ?? snapshot.recommendations[0]!;
    }
    const pulseSelected = pulseSnapshot?.settings.selectedModelId;
    if (pulseSelected) {
      return (
        snapshot.recommendations.find((r) => r.modelId === pulseSelected) ??
        snapshot.recommendations[0]!
      );
    }
    return snapshot.recommendations[0]!;
  }, [snapshot, pulseSnapshot?.settings.selectedModelId]);

  if (!open) return null;

  const aiEnabled = Boolean(pulseSnapshot?.settings.aiEnabled);
  const hasModels = Boolean(snapshot && snapshot.recommendations.length > 0);
  const isBusy = Boolean(snapshot?.activeRequestId);
  const staleCount = snapshot?.attachedSources.filter((s) => s.stale).length ?? 0;

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = prompt.trim();
    if (!clean || isBusy) return;
    setLocalError(null);
    const editId = editingMessageId ?? undefined;
    setPrompt('');
    setEditingMessageId(null);
    try {
      await window.verbBrowser.sendAssistantMessage({
        conversationId: snapshot?.activeConversationId ?? undefined,
        prompt: clean,
        taskMode,
        explainDepth,
        summaryLength,
        targetLanguage,
        writeTone,
        studyKind: taskMode === 'study' ? studyKind : undefined,
        writeKind: taskMode === 'write' ? writeKind : undefined,
        compareCriteria: taskMode === 'compare' && compareCriteria.trim() ? compareCriteria.trim() : undefined,
        editMessageId: editId,
      });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAttachCurrentTab = async () => {
    if (!activeTabId) return;
    setLocalError(null);
    try {
      await window.verbBrowser.attachAssistantTabs({
        conversationId: snapshot?.activeConversationId ?? undefined,
        tabIds: [activeTabId],
        sourceType: 'webpage',
      });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAttachCompareTabs = async () => {
    if (selectedCompareTabIds.length < 2) {
      setLocalError('Select at least 2 tabs to run Verb Compare.');
      return;
    }
    setLocalError(null);
    try {
      await window.verbBrowser.attachAssistantTabs({
        conversationId: snapshot?.activeConversationId ?? undefined,
        tabIds: selectedCompareTabIds,
        sourceType: 'tab_comparison',
      });
      setTaskMode('compare');
      setShowComparePicker(false);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  };

  const activeConv =
    snapshot?.conversations.find((c) => c.id === snapshot.activeConversationId) ?? null;

  return (
    <aside
      aria-label="Verb Intelligence Sidebar"
      style={{
        width: `${width}px`,
        backgroundColor: 'var(--verb-bg)',
        borderColor: 'var(--verb-border)',
        color: 'var(--verb-text)',
      }}
      className="relative h-full shrink-0 border-l flex flex-col select-text z-30"
    >
      {/* Left-edge drag resize handle */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize Verb Intelligence Sidebar"
        onMouseDown={startResizeDrag}
        className="absolute left-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-[#A3E635]/60 transition-colors"
      />

      {/* Header */}
      <div
        className="px-3 py-2 border-b flex items-center justify-between gap-2"
        style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-surface)' }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles className="w-4 h-4 text-[#A3E635] shrink-0" />
          <span className="text-xs font-semibold tracking-tight truncate">
            verb<span className="text-[#A3E635]">.</span> intelligence
          </span>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)]">
            READ-ONLY
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onOpenPanel('pulse')}
            className="p-1 rounded hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[#A3E635]"
            title="Open Verb Pulse Model Center"
          >
            <Activity className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Verb Intelligence"
            className="p-1 rounded hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Private Window boundary notice */}
      {snapshot?.isPrivateWindow && (
        <div className="px-3 py-1.5 text-[11px] bg-amber-500/10 border-b border-amber-500/30 text-amber-500 flex items-center gap-1.5">
          <Shield className="w-3.5 h-3.5 shrink-0" />
          <span>
            Private session: Ephemeral memory only. Private tab contents and chats are never saved.
          </span>
        </div>
      )}

      {/* Conversation selector & actions */}
      {snapshot && (
        <div
          className="px-2.5 py-2 border-b space-y-1.5"
          style={{ borderColor: 'var(--verb-border)' }}
        >
          <div className="flex items-center gap-1">
            {editingConvTitle !== null && activeConv ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const nextTitle = editingConvTitle.trim();
                  setEditingConvTitle(null);
                  if (nextTitle) {
                    void window.verbBrowser.renameAssistantConversation(activeConv.id, nextTitle);
                  }
                }}
                className="flex-1 flex items-center gap-1"
              >
                <input
                  type="text"
                  value={editingConvTitle}
                  onChange={(e) => setEditingConvTitle(e.target.value)}
                  className="flex-1 h-7 px-2 rounded border text-xs bg-[var(--verb-surface)] border-[#A3E635] outline-none"
                  autoFocus
                />
                <button
                  type="submit"
                  className="px-2 h-7 rounded bg-[#A3E635] text-[#111111] text-[11px] font-semibold"
                >
                  Save
                </button>
              </form>
            ) : (
              <select
                aria-label="Active Conversation"
                value={snapshot.activeConversationId ?? ''}
                onChange={(e) => {
                  if (e.target.value) {
                    void window.verbBrowser.selectAssistantConversation(e.target.value);
                  }
                }}
                className="flex-1 h-7 px-2 rounded border text-xs bg-[var(--verb-surface)] border-[var(--verb-border)] min-w-0"
              >
                {filteredConversations.length === 0 && (
                  <option value="">No active conversation</option>
                )}
                {filteredConversations.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.isEphemeral ? '[Ephemeral] ' : ''}
                    {c.title}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() =>
                void window.verbBrowser.createAssistantConversation({
                  title: 'New Chat',
                  taskMode,
                })
              }
              title="New conversation"
              aria-label="New conversation"
              className="h-7 w-7 inline-flex items-center justify-center rounded border border-[var(--verb-border)] hover:border-[#A3E635]"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                void window.verbBrowser.createAssistantConversation({
                  title: 'Ephemeral Chat',
                  isEphemeral: true,
                  taskMode,
                })
              }
              title="New Ephemeral Chat (never saved to SQLite)"
              className="h-7 w-7 inline-flex items-center justify-center rounded border border-[var(--verb-border)] hover:border-[#A3E635]"
            >
              <EyeOff className="w-3.5 h-3.5" />
            </button>
            {activeConv && (
              <>
                <button
                  type="button"
                  onClick={() => setEditingConvTitle(activeConv.title)}
                  title="Rename conversation"
                  className="h-7 w-7 inline-flex items-center justify-center rounded border border-[var(--verb-border)] hover:border-[#A3E635]"
                >
                  <Edit2 className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => void window.verbBrowser.exportAssistantConversation(activeConv.id)}
                  title="Export conversation to Markdown"
                  className="h-7 w-7 inline-flex items-center justify-center rounded border border-[var(--verb-border)] hover:border-[#A3E635]"
                >
                  <Download className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => void window.verbBrowser.deleteAssistantConversation(activeConv.id)}
                  title="Delete conversation"
                  className="h-7 w-7 inline-flex items-center justify-center rounded border border-[var(--verb-border)] hover:border-red-400 text-[var(--verb-text-muted)] hover:text-red-400"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </>
            )}
          </div>

          {snapshot.conversations.length > 2 && (
            <input
              type="text"
              value={convSearch}
              onChange={(e) => setConvSearch(e.target.value)}
              placeholder="Filter conversations..."
              className="w-full h-6 px-2 rounded border text-[11px] bg-[var(--verb-surface)] border-[var(--verb-border)] outline-none"
            />
          )}
        </div>
      )}

      {/* Mode Switcher */}
      <div
        className="px-2.5 py-1.5 border-b space-y-1.5"
        style={{ borderColor: 'var(--verb-border)' }}
      >
        <div className="flex flex-wrap gap-1">
          {MODE_LABELS.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setTaskMode(m.id)}
              className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                taskMode === m.id
                  ? 'bg-[#A3E635] text-[#111111] font-semibold'
                  : 'bg-[var(--verb-surface)] text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Mode sub-options */}
        {taskMode === 'explain' && (
          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="text-[var(--verb-text-muted)]">Depth:</span>
            <select
              value={explainDepth}
              onChange={(e) => setExplainDepth(e.target.value as ExplainDepth)}
              className="h-6 px-1.5 rounded border bg-[var(--verb-surface)] border-[var(--verb-border)]"
            >
              <option value="simple">Simple</option>
              <option value="beginner">Beginner-Friendly</option>
              <option value="detailed">Detailed</option>
              <option value="technical">Technical</option>
              <option value="educational">Educational</option>
            </select>
          </div>
        )}

        {taskMode === 'summarize' && (
          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="text-[var(--verb-text-muted)]">Length:</span>
            <select
              value={summaryLength}
              onChange={(e) => setSummaryLength(e.target.value as SummaryLength)}
              className="h-6 px-1.5 rounded border bg-[var(--verb-surface)] border-[var(--verb-border)]"
            >
              <option value="brief">Brief</option>
              <option value="bullets">Key Takeaways / Bullets</option>
              <option value="detailed">Detailed</option>
            </select>
          </div>
        )}

        {taskMode === 'translate' && (
          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="text-[var(--verb-text-muted)]">Target Language:</span>
            <select
              value={targetLanguage}
              onChange={(e) => setTargetLanguage(e.target.value as AssistantLanguage)}
              className="h-6 px-1.5 rounded border bg-[var(--verb-surface)] border-[var(--verb-border)]"
            >
              <option value="en">English</option>
              <option value="hi">Hindi (हिन्दी)</option>
              <option value="mr">Marathi (मराठी - verify output)</option>
            </select>
          </div>
        )}

        {taskMode === 'study' && (
          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="text-[var(--verb-text-muted)]">Output:</span>
            <select
              value={studyKind}
              onChange={(e) =>
                setStudyKind(e.target.value as 'notes' | 'quiz' | 'flashcards')
              }
              className="h-6 px-1.5 rounded border bg-[var(--verb-surface)] border-[var(--verb-border)]"
            >
              <option value="notes">Study Notes</option>
              <option value="quiz">Practice Quiz</option>
              <option value="flashcards">Flashcards</option>
            </select>
          </div>
        )}

        {taskMode === 'write' && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <select
              value={writeKind}
              onChange={(e) =>
                setWriteKind(
                  e.target.value as
                    | 'email'
                    | 'message'
                    | 'note'
                    | 'cover_letter'
                    | 'summary'
                    | 'report'
                    | 'rewrite'
                )
              }
              className="h-6 px-1.5 rounded border bg-[var(--verb-surface)] border-[var(--verb-border)]"
            >
              <option value="email">Email Draft</option>
              <option value="message">Message</option>
              <option value="cover_letter">Cover Letter</option>
              <option value="note">Structured Note</option>
              <option value="summary">Summary</option>
              <option value="report">Short Report</option>
              <option value="rewrite">Rewrite / Improve</option>
            </select>
            <select
              value={writeTone}
              onChange={(e) => setWriteTone(e.target.value as WriteTone)}
              className="h-6 px-1.5 rounded border bg-[var(--verb-surface)] border-[var(--verb-border)]"
            >
              <option value="professional">Professional</option>
              <option value="friendly">Friendly</option>
              <option value="concise">Concise</option>
              <option value="academic">Academic</option>
            </select>
          </div>
        )}

        {taskMode === 'compare' && (
          <input
            type="text"
            value={compareCriteria}
            onChange={(e) => setCompareCriteria(e.target.value)}
            placeholder="Criteria (e.g. price, deadline, specs)"
            className="w-full h-6 px-2 rounded border text-[11px] bg-[var(--verb-surface)] border-[var(--verb-border)] outline-none"
          />
        )}
      </div>

      {/* Verb Context Manager Strip */}
      <div
        className="px-2.5 py-2 border-b space-y-1.5"
        style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-surface)' }}
      >
        <div className="flex items-center justify-between gap-1 text-[11px]">
          <div className="flex items-center gap-1 flex-wrap">
            <button
              type="button"
              onClick={() => void handleAttachCurrentTab()}
              className="px-2 py-0.5 rounded border border-[var(--verb-border)] hover:border-[#A3E635] inline-flex items-center gap-1"
              title="Attach visible text from active tab (never automatic)"
            >
              <FileText className="w-3 h-3 text-[#A3E635]" /> + Page
            </button>
            <button
              type="button"
              onClick={() => void window.verbBrowser.attachActiveSelectionToAssistant()}
              className="px-2 py-0.5 rounded border border-[var(--verb-border)] hover:border-[#A3E635]"
              title="Run Verb Lens on highlighted webpage text"
            >
              + Selection
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedCompareTabIds(
                  tabs.filter((t) => t.url.startsWith('http')).slice(0, 3).map((t) => t.id)
                );
                setShowComparePicker((v) => !v);
              }}
              className="px-2 py-0.5 rounded border border-[var(--verb-border)] hover:border-[#A3E635] inline-flex items-center gap-1"
              title="Select tabs for Verb Compare"
            >
              <Layers className="w-3 h-3" /> Compare Tabs
            </button>
            {staleCount > 0 && (
              <button
                type="button"
                onClick={() => void window.verbBrowser.refreshAssistantSources()}
                className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 inline-flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" /> Refresh Stale ({staleCount})
              </button>
            )}
          </div>
          {snapshot && snapshot.attachedSources.length > 0 && (
            <button
              type="button"
              onClick={() => void window.verbBrowser.clearAssistantSources()}
              className="text-[10px] text-[var(--verb-text-muted)] hover:text-red-400"
            >
              Clear
            </button>
          )}
        </div>

        {/* Multi-tab Compare Picker */}
        {showComparePicker && (
          <div className="p-2 rounded border border-[var(--verb-border)] bg-[var(--verb-bg)] space-y-1.5 text-[11px]">
            <div className="font-semibold">Select open http(s) tabs to attach:</div>
            <div className="max-h-28 overflow-y-auto space-y-1">
              {tabs
                .filter((t) => t.url.startsWith('http') && !t.isPrivate)
                .map((t) => {
                  const checked = selectedCompareTabIds.includes(t.id);
                  return (
                    <label key={t.id} className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(ev) => {
                          setSelectedCompareTabIds((prev) =>
                            ev.target.checked
                              ? [...prev, t.id].slice(0, 6)
                              : prev.filter((id) => id !== t.id)
                          );
                        }}
                      />
                      <span className="truncate">{t.title || t.url}</span>
                    </label>
                  );
                })}
            </div>
            <div className="flex justify-end gap-1">
              <button
                type="button"
                onClick={() => setShowComparePicker(false)}
                className="px-2 py-0.5 rounded border border-[var(--verb-border)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleAttachCompareTabs()}
                className="px-2 py-0.5 rounded bg-[#A3E635] text-[#111111] font-semibold"
              >
                Attach Selected ({selectedCompareTabIds.length})
              </button>
            </div>
          </div>
        )}

        {/* Attached source chips */}
        {snapshot && snapshot.attachedSources.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {snapshot.attachedSources.map((src) => (
              <div
                key={src.id}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] max-w-full ${
                  src.stale
                    ? 'border-amber-500/50 bg-amber-500/10 text-amber-300'
                    : 'border-[var(--verb-border)] bg-[var(--verb-bg)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() =>
                    setInspectedSourceId((prev) => (prev === src.id ? null : src.id))
                  }
                  className="truncate max-w-[170px] text-left hover:text-[#A3E635]"
                  title={`${src.sourceLabel}: ${src.title} (${src.coveragePct}%)`}
                >
                  <span className="font-mono font-semibold text-[#A3E635]">
                    {src.sourceLabel}
                  </span>{' '}
                  {src.title} ({src.coveragePct}%){src.stale ? ' [STALE]' : ''}
                </button>
                <button
                  type="button"
                  onClick={() => void window.verbBrowser.removeAssistantSource(src.id)}
                  aria-label={`Remove ${src.sourceLabel}`}
                  className="text-[var(--verb-text-muted)] hover:text-red-400"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Source Inspector */}
        {inspectedSource && (
          <div className="p-2 rounded border border-[#A3E635]/40 bg-[var(--verb-bg)] text-[11px] space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#A3E635]">
                {inspectedSource.sourceLabel} — {inspectedSource.title}
              </span>
              <button
                type="button"
                onClick={() => setInspectedSourceId(null)}
                className="text-[var(--verb-text-muted)]"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
            <div className="text-[10px] font-mono text-[var(--verb-text-muted)] flex flex-wrap gap-2">
              <span>Trust: {inspectedSource.trustLevel}</span>
              <span>Coverage: {inspectedSource.coveragePct}%</span>
              {inspectedSource.redactedCount > 0 && (
                <span>Redacted secrets: {inspectedSource.redactedCount}</span>
              )}
            </div>
            {inspectedSource.url && (
              <button
                type="button"
                onClick={() =>
                  void window.verbBrowser.createTab({ url: inspectedSource.url!, activate: true })
                }
                className="text-[10px] underline text-[#A3E635] truncate block max-w-full text-left"
              >
                {inspectedSource.url}
              </button>
            )}
            <div className="max-h-24 overflow-y-auto text-[10.5px] text-[var(--verb-text-muted)] whitespace-pre-wrap border-t border-[var(--verb-border)] pt-1">
              {inspectedSource.excerpt.slice(0, 600)}
            </div>
          </div>
        )}

        {snapshot && (
          <div className="flex items-center justify-between text-[10px] font-mono text-[var(--verb-text-muted)]">
            <span>
              Budget: ~{snapshot.budgetSummary.estimatedPromptTokens} /{' '}
              {snapshot.budgetSummary.contextLimitTokens} tok
            </span>
            {snapshot.budgetSummary.truncatedSources > 0 && (
              <span className="text-amber-400">
                {snapshot.budgetSummary.truncatedSources} source(s) truncated
              </span>
            )}
          </div>
        )}
      </div>

      {/* Main Transcript or Actionable Setup Empty State */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {(!aiEnabled || !hasModels) && (
          <div className="p-3 rounded-lg border border-[#A3E635]/40 bg-[#A3E635]/5 space-y-2 text-xs">
            <div className="font-semibold flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-[#A3E635]" />
              {!aiEnabled ? 'Local AI is turned off' : 'No local AI model installed'}
            </div>
            <p className="text-[11.5px] text-[var(--verb-text-muted)] leading-relaxed">
              Verb Intelligence runs 100% locally with zero paid APIs. Enable Local AI or select an
              embedded GGUF / local Ollama model in Verb Pulse to start.
            </p>
            <button
              type="button"
              onClick={() => onOpenPanel('pulse')}
              className="px-3 py-1.5 rounded bg-[#A3E635] text-[#111111] font-semibold text-xs"
            >
              Open Verb Pulse Setup
            </button>
          </div>
        )}

        {localError && (
          <div className="p-2.5 rounded border border-red-500/40 bg-red-500/10 text-red-300 text-xs">
            {localError}
          </div>
        )}

        {snapshot?.messages.length === 0 && aiEnabled && hasModels && (
          <div className="py-6 text-center space-y-2 text-[var(--verb-text-muted)]">
            <Sparkles className="w-6 h-6 text-[#A3E635] mx-auto" />
            <div className="text-xs font-medium text-[var(--verb-text)]">
              Ask about this page, highlight text, or compare open tabs
            </div>
            <p className="text-[11px] max-w-[260px] mx-auto leading-relaxed">
              Attach context explicitly using <span className="font-mono">+ Page</span>,{' '}
              <span className="font-mono">Compare Tabs</span>, or right-click highlighted text for
              Verb Lens.
            </p>
          </div>
        )}

        {snapshot?.messages.map((m) => {
          const liveContent =
            m.status === 'streaming'
              ? streamingTextByMessageId[m.id] ?? m.content
              : m.content;
          const isUser = m.role === 'user';

          return (
            <div
              key={m.id}
              className={`rounded-lg p-2.5 border ${
                isUser
                  ? 'ml-6 bg-[var(--verb-surface-elevated)] border-[var(--verb-border)]'
                  : 'mr-2 bg-[var(--verb-surface)] border-[var(--verb-border)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1 text-[10px] font-mono text-[var(--verb-text-muted)]">
                <span>
                  {isUser ? 'YOU' : `VERB (${m.modelId ?? 'local'})`} • {m.taskMode.toUpperCase()}
                  {m.status === 'interrupted' ? ' • STOPPED' : ''}
                </span>
                <div className="flex items-center gap-1">
                  {isUser ? (
                    <button
                      type="button"
                      onClick={() => {
                        setPrompt(m.content);
                        setEditingMessageId(m.id);
                      }}
                      title="Edit & Resend"
                      className="hover:text-[#A3E635]"
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(liveContent);
                          setCopiedId(m.id);
                          setTimeout(() => setCopiedId(null), 1500);
                        }}
                        title="Copy response"
                        className="hover:text-[#A3E635]"
                      >
                        {copiedId === m.id ? (
                          <Check className="w-3 h-3 text-[#A3E635]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                      {!isBusy && snapshot.activeConversationId && (
                        <button
                          type="button"
                          onClick={() =>
                            void window.verbBrowser.regenerateAssistantResponse(
                              snapshot.activeConversationId!
                            )
                          }
                          title="Regenerate response"
                          className="hover:text-[#A3E635]"
                        >
                          <RotateCcw className="w-3 h-3" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {isUser ? (
                <div className="text-[12.5px] whitespace-pre-wrap break-words">{liveContent}</div>
              ) : m.error ? (
                <div className="text-xs text-red-400">{m.error}</div>
              ) : (
                <SafeMarkdown
                  content={liveContent || (m.status === 'streaming' ? 'Generating local response...' : '')}
                  onCitationClick={(label) => {
                    const match = snapshot.attachedSources.find(
                      (s) => s.sourceLabel.toLowerCase() === label.toLowerCase()
                    );
                    if (match) setInspectedSourceId(match.id);
                  }}
                  onOpenExternalUrl={(url) =>
                    void window.verbBrowser.createTab({ url, activate: true })
                  }
                />
              )}

              {m.groundingNote && (
                <div className="mt-2 pt-1.5 border-t border-[var(--verb-border)] text-[10.5px] text-amber-300 flex items-start gap-1">
                  <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                  <span>{m.groundingNote}</span>
                </div>
              )}

              {!isUser && m.citations.length > 0 && (
                <div className="mt-2 pt-1.5 border-t border-[var(--verb-border)] flex flex-wrap gap-1">
                  {m.citations.map((cit, idx) => (
                    <button
                      key={`${cit.sourceLabel}-${idx}`}
                      type="button"
                      onClick={() => {
                        if (cit.sourceId) setInspectedSourceId(cit.sourceId);
                        else if (cit.url) void window.verbBrowser.createTab({ url: cit.url });
                      }}
                      className={`text-[10px] px-1.5 py-0.5 rounded border ${
                        cit.groundingStatus === 'verified_source_id'
                          ? 'border-[#A3E635]/40 text-[#A3E635]'
                          : 'border-amber-500/40 text-amber-300'
                      }`}
                    >
                      {cit.sourceLabel}: {cit.title}
                    </button>
                  ))}
                </div>
              )}

              {!isUser && m.stats && (
                <div className="mt-1.5 text-[10px] font-mono text-[var(--verb-text-muted)]">
                  {m.stats.totalDurationMs} ms
                  {m.stats.tokensPerSec !== null ? ` • ${m.stats.tokensPerSec} tok/s` : ''}
                  {` • ${m.stats.generatedTokens} tok`}
                </div>
              )}
            </div>
          );
        })}
        <div ref={transcriptEndRef} />
      </div>

      {/* Footer Composer + Model Selector */}
      <form
        onSubmit={(e) => void handleSend(e)}
        className="p-2.5 border-t space-y-2"
        style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-surface)' }}
      >
        {snapshot && snapshot.recommendations.length > 0 && (
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-[10.5px]">
              <select
                aria-label="Assistant Model"
                value={currentRecommendation?.modelId ?? ''}
                onChange={(e) =>
                  void window.verbBrowser.updateAssistantPrefs({
                    lockedModelId: e.target.value || null,
                  })
                }
                className="flex-1 h-6 px-1.5 rounded border bg-[var(--verb-bg)] border-[var(--verb-border)] truncate"
              >
                {snapshot.recommendations.map((r) => (
                  <option key={`${r.provider}:${r.modelId}`} value={r.modelId}>
                    [{r.tierLabel.toUpperCase()}] {r.modelId} ({r.provider})
                  </option>
                ))}
              </select>
            </div>
            {currentRecommendation?.warning && (
              <div className="text-[10px] text-[var(--verb-text-muted)] leading-snug">
                {currentRecommendation.warning}
              </div>
            )}
          </div>
        )}

        {editingMessageId && (
          <div className="flex items-center justify-between text-[10.5px] text-[#A3E635]">
            <span>Editing earlier prompt (will replace later turns)</span>
            <button
              type="button"
              onClick={() => {
                setEditingMessageId(null);
                setPrompt('');
              }}
              className="underline"
            >
              Cancel edit
            </button>
          </div>
        )}

        <div className="flex items-end gap-1.5">
          <textarea
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder={
              aiEnabled && hasModels
                ? `Ask Verb (${taskMode})...`
                : 'Enable local AI in Verb Pulse first'
            }
            className="flex-1 resize-none rounded-lg border px-2.5 py-1.5 text-xs bg-[var(--verb-bg)] border-[var(--verb-border)] focus:border-[#A3E635] outline-none"
          />
          {isBusy ? (
            <button
              type="button"
              onClick={() =>
                void window.verbBrowser.stopAssistantRequest(snapshot?.activeRequestId ?? undefined)
              }
              aria-label="Stop generation"
              className="h-9 px-3 rounded-lg bg-red-500 text-white text-xs font-semibold inline-flex items-center gap-1"
            >
              <Square className="w-3.5 h-3.5 fill-current" /> Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!prompt.trim() || !aiEnabled || !hasModels}
              aria-label="Send prompt"
              className="h-9 px-3 rounded-lg bg-[#A3E635] text-[#111111] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-40"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </form>
    </aside>
  );
}
