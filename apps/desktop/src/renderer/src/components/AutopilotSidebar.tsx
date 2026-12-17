import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Download,
  FileCheck2,
  Hand,
  Pause,
  Play,
  ShieldAlert,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AgentSnapshot,
  AutopilotWorkflowKind,
  TabSnapshot,
} from '@verb/shared-types';

interface AutopilotSidebarProps {
  open: boolean;
  width: number;
  snapshot: AgentSnapshot | null;
  tabs: TabSnapshot[];
  activeTabId: string | null;
  onClose: () => void;
  onWidthChange: (nextWidth: number) => void;
  onSwitchToIntelligence: () => void;
}

const WORKFLOW_OPTIONS: Array<{ id: AutopilotWorkflowKind; label: string }> = [
  { id: 'general_task', label: 'General Task' },
  { id: 'documentation_research', label: 'Documentation Research' },
  { id: 'internship_discovery', label: 'Internship Discovery' },
  { id: 'product_comparison', label: 'Product Comparison' },
  { id: 'form_preparation', label: 'Controlled Form Prep' },
  { id: 'dynamic_interaction', label: 'Dynamic Site Step' },
];

export function AutopilotSidebar({
  open,
  width,
  snapshot,
  tabs,
  activeTabId,
  onClose,
  onWidthChange,
  onSwitchToIntelligence,
}: AutopilotSidebarProps) {
  const [objective, setObjective] = useState('');
  const [workflowKind, setWorkflowKind] = useState<AutopilotWorkflowKind>('general_task');
  const [originsInput, setOriginsInput] = useState('');
  const [maxSteps, setMaxSteps] = useState(12);
  const [requirePlanReview, setRequirePlanReview] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState<'timeline' | 'evidence' | 'history'>('timeline');
  const [revisedObjective, setRevisedObjective] = useState('');
  const [showEditObjective, setShowEditObjective] = useState(false);
  const [additionalOrigin, setAdditionalOrigin] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? null,
    [tabs, activeTabId]
  );

  const startResizeDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = width;
    const onMove = (moveEv: MouseEvent) => {
      const clamped = Math.max(280, Math.min(620, startWidth + (startX - moveEv.clientX)));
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

  if (!open) return null;

  const task = snapshot?.activeTask ?? null;
  const envelope = snapshot?.activeEnvelope ?? null;
  const plan = snapshot?.activePlan ?? null;
  const pendingApproval = snapshot?.pendingApproval ?? null;
  const receipt = snapshot?.latestReceipt ?? null;

  const isTerminal =
    !task ||
    ['completed', 'partially_completed', 'failed', 'cancelled', 'interrupted'].includes(task.state);
  const isRunningActive = Boolean(task && !isTerminal);

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = objective.trim();
    if (!clean) return;
    setErrorMsg(null);

    const parsedOrigins = originsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      await window.verbBrowser.startAutopilotTask({
        objective: clean,
        workflowKind,
        permittedOrigins: parsedOrigins.length > 0 ? parsedOrigins : undefined,
        maxSteps,
        requirePlanReview,
      });
      setObjective('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <aside
      aria-label="Verb Autopilot Sidebar"
      style={{
        width: `${width}px`,
        backgroundColor: 'var(--verb-bg)',
        borderColor: 'var(--verb-border)',
        color: 'var(--verb-text)',
      }}
      className="relative h-full shrink-0 border-l flex flex-col select-text z-30"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize Verb Autopilot Sidebar"
        onMouseDown={startResizeDrag}
        className="absolute left-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-[#A3E635]/60 transition-colors"
      />

      {/* Header */}
      <div
        className="px-3 py-2 border-b flex items-center justify-between gap-2"
        style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-surface)' }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <Bot className="w-4 h-4 text-[#A3E635] shrink-0" />
          <span className="text-xs font-semibold tracking-tight truncate">
            verb<span className="text-[#A3E635]">.</span> autopilot
          </span>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)]">
            {isRunningActive ? task!.state.toUpperCase() : 'PHASE 5'}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onSwitchToIntelligence}
            className="px-1.5 py-0.5 rounded text-[10px] border border-[var(--verb-border)] hover:border-[#A3E635] text-[var(--verb-text-muted)]"
            title="Switch to Verb Intelligence Assistant"
          >
            Ask AI
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Verb Autopilot"
            className="p-1 rounded hover:bg-[var(--verb-surface-elevated)] text-[var(--verb-text-muted)] hover:text-[var(--verb-text)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Private Window Block */}
      {snapshot?.isPrivateWindow && (
        <div className="p-3 m-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-500 text-xs space-y-1">
          <div className="font-semibold flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4" />
            Autopilot disabled in Private Windows
          </div>
          <p className="text-[11px]">
            Private browsing sessions never permit autonomous execution or persistent task history.
          </p>
        </div>
      )}

      {!snapshot?.isPrivateWindow && (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5">
          {errorMsg && (
            <div className="p-2 rounded border border-red-500/40 bg-red-500/10 text-red-400 text-xs">
              {errorMsg}
            </div>
          )}

          {/* Task Composer */}
          {!isRunningActive && (
            <form
              onSubmit={(e) => void handleStart(e)}
              className="p-2.5 rounded-lg border space-y-2"
              style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-surface)' }}
            >
              <div className="text-[11px] font-semibold text-[var(--verb-text)]">
                New Bounded Task
              </div>
              <textarea
                rows={2}
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
                placeholder="e.g. Fill full name &quot;Sumit Jagtap&quot; and verify form preparation"
                className="w-full resize-none rounded border px-2 py-1.5 text-xs bg-[var(--verb-bg)] border-[var(--verb-border)] focus:border-[#A3E635] outline-none"
              />
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                <select
                  aria-label="Workflow Preset"
                  value={workflowKind}
                  onChange={(e) => setWorkflowKind(e.target.value as AutopilotWorkflowKind)}
                  className="h-7 px-1.5 rounded border bg-[var(--verb-bg)] border-[var(--verb-border)]"
                >
                  {WORKFLOW_OPTIONS.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.label}
                    </option>
                  ))}
                </select>
                <div className="flex items-center gap-1">
                  <span className="text-[10px] text-[var(--verb-text-muted)]">Max steps</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={maxSteps}
                    onChange={(e) => setMaxSteps(Number(e.target.value) || 12)}
                    className="w-14 h-7 px-1.5 rounded border bg-[var(--verb-bg)] border-[var(--verb-border)] text-xs"
                  />
                </div>
              </div>
              <input
                type="text"
                value={originsInput}
                onChange={(e) => setOriginsInput(e.target.value)}
                placeholder={
                  activeTab?.url.startsWith('http')
                    ? `Permitted origin (default: ${new URL(activeTab.url).origin})`
                    : 'Permitted origins (comma-separated https://...)'
                }
                className="w-full h-7 px-2 rounded border text-[11px] bg-[var(--verb-bg)] border-[var(--verb-border)] outline-none"
              />
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-[11px] text-[var(--verb-text-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requirePlanReview}
                    onChange={(e) => setRequirePlanReview(e.target.checked)}
                  />
                  Review plan before run
                </label>
                <button
                  type="submit"
                  disabled={!objective.trim()}
                  className="px-3 py-1 rounded bg-[#A3E635] text-[#111111] font-semibold text-xs disabled:opacity-40 inline-flex items-center gap-1"
                >
                  <Play className="w-3 h-3 fill-current" /> Run Task
                </button>
              </div>
            </form>
          )}

          {/* Active Task Control Card */}
          {task && (
            <div
              className="p-2.5 rounded-lg border space-y-2"
              style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-surface)' }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] font-mono text-[#A3E635]">
                    {task.taskId} • STEP {task.stepCount} / {task.maxSteps} • {task.state.toUpperCase()}
                  </div>
                  <div className="text-xs font-semibold break-words mt-0.5">{task.objective}</div>
                </div>
              </div>

              {task.currentUrl && (
                <div className="text-[10.5px] font-mono text-[var(--verb-text-muted)] truncate">
                  Target: {task.currentUrl}
                </div>
              )}
              <div className="text-[11px] text-[var(--verb-text)]">
                {task.currentActionLabel || task.statusMessage}
              </div>

              {envelope && (
                <div className="text-[10px] font-mono text-[var(--verb-text-muted)]">
                  Scope: {envelope.permittedOrigins.join(', ') || 'User-authorized tabs'}
                </div>
              )}

              {!isTerminal && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {task.state === 'paused' ? (
                    <button
                      type="button"
                      onClick={() => void window.verbBrowser.resumeAutopilotTask(task.taskId)}
                      className="px-2.5 py-1 rounded bg-[#A3E635] text-[#111111] font-semibold text-[11px] inline-flex items-center gap-1"
                    >
                      <Play className="w-3 h-3" /> Resume
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void window.verbBrowser.pauseAutopilotTask(task.taskId)}
                      className="px-2.5 py-1 rounded border border-[var(--verb-border)] hover:border-[#A3E635] text-[11px] inline-flex items-center gap-1"
                    >
                      <Pause className="w-3 h-3" /> Pause
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void window.verbBrowser.takeoverAutopilotManual(task.taskId)}
                    className="px-2.5 py-1 rounded border border-amber-500/40 text-amber-400 text-[11px] inline-flex items-center gap-1"
                  >
                    <Hand className="w-3 h-3" /> Take Over
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRevisedObjective(task.objective);
                      setShowEditObjective((v) => !v);
                    }}
                    className="px-2 py-1 rounded border border-[var(--verb-border)] text-[11px]"
                  >
                    Redirect
                  </button>
                  <button
                    type="button"
                    onClick={() => void window.verbBrowser.cancelAutopilotTask(task.taskId)}
                    className="px-2.5 py-1 rounded bg-red-500 text-white font-semibold text-[11px] inline-flex items-center gap-1"
                  >
                    <Square className="w-3 h-3 fill-current" /> Stop
                  </button>
                </div>
              )}

              {showEditObjective && !isTerminal && (
                <div className="pt-1.5 border-t border-[var(--verb-border)] space-y-1.5">
                  <input
                    type="text"
                    value={revisedObjective}
                    onChange={(e) => setRevisedObjective(e.target.value)}
                    placeholder="New objective..."
                    className="w-full h-7 px-2 rounded border text-xs bg-[var(--verb-bg)] border-[var(--verb-border)]"
                  />
                  <div className="flex justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => setShowEditObjective(false)}
                      className="px-2 py-0.5 rounded border border-[var(--verb-border)] text-[11px]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowEditObjective(false);
                        void window.verbBrowser.updateAutopilotObjective({
                          taskId: task.taskId,
                          objective: revisedObjective,
                        });
                      }}
                      className="px-2 py-0.5 rounded bg-[#A3E635] text-[#111111] font-semibold text-[11px]"
                    >
                      Apply Objective
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Plan Review Card */}
          {task?.state === 'awaiting_plan_review' && plan && (
            <div className="p-2.5 rounded-lg border border-[#A3E635]/50 bg-[#A3E635]/5 space-y-2 text-xs">
              <div className="font-semibold text-[#A3E635]">Plan Review Required</div>
              <ol className="list-decimal pl-4 space-y-1 text-[11px]">
                {plan.steps.map((s) => (
                  <li key={s.stepIndex}>
                    {s.description}
                    {s.requiresApproval ? ' [Approval Gate]' : ''}
                  </li>
                ))}
              </ol>
              {plan.potentialBlockers.length > 0 && (
                <div className="text-[10.5px] text-amber-400">
                  Blockers: {plan.potentialBlockers.join(' ')}
                </div>
              )}
              <input
                type="text"
                value={additionalOrigin}
                onChange={(e) => setAdditionalOrigin(e.target.value)}
                placeholder="Optional extra origin to authorize (https://...)"
                className="w-full h-6 px-2 rounded border text-[11px] bg-[var(--verb-bg)] border-[var(--verb-border)]"
              />
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    void window.verbBrowser.reviewAutopilotPlan({
                      taskId: task.taskId,
                      approve: true,
                      additionalOrigins: additionalOrigin.trim() ? [additionalOrigin.trim()] : undefined,
                    })
                  }
                  className="px-3 py-1 rounded bg-[#A3E635] text-[#111111] font-semibold text-[11px]"
                >
                  Approve Plan & Run
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void window.verbBrowser.reviewAutopilotPlan({
                      taskId: task.taskId,
                      approve: false,
                    })
                  }
                  className="px-2.5 py-1 rounded border border-[var(--verb-border)] text-[11px]"
                >
                  Reject
                </button>
              </div>
            </div>
          )}

          {/* Single-Use Bound Human Approval Card */}
          {pendingApproval && (
            <div className="p-2.5 rounded-lg border border-amber-500 bg-amber-500/10 space-y-1.5 text-xs">
              <div className="font-semibold text-amber-400 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Approval Required ({pendingApproval.actionType})
              </div>
              <div className="text-[11px]">{pendingApproval.reason}</div>
              {pendingApproval.actionPreviewSummary && (
                <div className="text-[11px] font-medium text-amber-200 bg-black/25 px-2 py-1 rounded">
                  Preview: {pendingApproval.actionPreviewSummary}
                </div>
              )}
              <div className="font-mono text-[10px] space-y-0.5 text-[var(--verb-text-muted)] break-all">
                <div>Origin: {pendingApproval.destinationOrigin}</div>
                <div>Target: {pendingApproval.targetIdentity}</div>
                <div>Epoch: {pendingApproval.navigationEpoch}{typeof pendingApproval.observationGen === 'number' ? ` · Gen: ${pendingApproval.observationGen}` : ''}</div>
                <div>Payload SHA-256: {pendingApproval.payloadSha256.slice(0, 20)}...</div>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    void window.verbBrowser.resolveAutopilotApproval({
                      taskId: pendingApproval.taskId,
                      approvalId: pendingApproval.approvalId,
                      approve: true,
                    })
                  }
                  className="px-3 py-1 rounded bg-[#A3E635] text-[#111111] font-semibold text-[11px]"
                >
                  Approve Once
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void window.verbBrowser.resolveAutopilotApproval({
                      taskId: pendingApproval.taskId,
                      approvalId: pendingApproval.approvalId,
                      approve: false,
                    })
                  }
                  className="px-2.5 py-1 rounded border border-red-500/40 text-red-400 text-[11px]"
                >
                  Deny
                </button>
              </div>
            </div>
          )}

          {/* Inspector Sub-Tabs */}
          <div className="flex border-b text-[11px]" style={{ borderColor: 'var(--verb-border)' }}>
            {(['timeline', 'evidence', 'history'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setActiveSubTab(t)}
                className={`px-2.5 py-1.5 capitalize border-b-2 ${
                  activeSubTab === t
                    ? 'border-[#A3E635] text-[#A3E635] font-semibold'
                    : 'border-transparent text-[var(--verb-text-muted)]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {activeSubTab === 'timeline' && (
            <div className="space-y-1.5">
              {(!snapshot?.actions || snapshot.actions.length === 0) && (
                <div className="text-[11px] text-[var(--verb-text-muted)] py-3 text-center">
                  No tool actions recorded for the active task yet.
                </div>
              )}
              {snapshot?.actions.map((a) => (
                <div
                  key={a.actionId}
                  className="p-2 rounded border text-[11px] space-y-0.5"
                  style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-surface)' }}
                >
                  <div className="flex items-center justify-between font-mono text-[10px]">
                    <span className="text-[#A3E635]">
                      Step {a.stepNumber}: {a.toolName}
                    </span>
                    <span>
                      {a.status} • {a.policyDecision} • {a.durationMs}ms
                    </span>
                  </div>
                  <div className="text-[var(--verb-text)] break-words">{a.evidenceSummary}</div>
                </div>
              ))}
            </div>
          )}

          {activeSubTab === 'evidence' && (
            <div className="space-y-2 text-[11px]">
              {task?.extractedItems && task.extractedItems.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-semibold">Extracted Sources ({task.extractedItems.length})</div>
                  {task.extractedItems.map((item) => (
                    <div
                      key={item.id}
                      className="p-2 rounded border space-y-0.5"
                      style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-surface)' }}
                    >
                      <div className="font-semibold truncate">{item.sourceTitle}</div>
                      <div className="font-mono text-[10px] text-[#A3E635] truncate">{item.sourceUrl}</div>
                      <div className="text-[var(--verb-text-muted)] line-clamp-3">
                        {item.extractedText}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {receipt ? (
                <div
                  className="p-2.5 rounded border space-y-1.5"
                  style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-surface)' }}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold flex items-center gap-1 text-[#A3E635]">
                      <FileCheck2 className="w-3.5 h-3.5" /> Verb Proof ({receipt.receiptId})
                    </span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          void window.verbBrowser.exportAutopilotReceipt(receipt.taskId, 'markdown')
                        }
                        className="px-1.5 py-0.5 rounded border border-[var(--verb-border)] text-[10px] inline-flex items-center gap-0.5"
                      >
                        <Download className="w-2.5 h-2.5" /> MD
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void window.verbBrowser.exportAutopilotReceipt(receipt.taskId, 'json')
                        }
                        className="px-1.5 py-0.5 rounded border border-[var(--verb-border)] text-[10px] inline-flex items-center gap-0.5"
                      >
                        <Download className="w-2.5 h-2.5" /> JSON
                      </button>
                    </div>
                  </div>
                  <div className="font-mono text-[10px] text-[var(--verb-text-muted)]">
                    Status: {receipt.finalStatus} • Model: {receipt.modelConfig.provider}/
                    {receipt.modelConfig.modelId ?? 'deterministic'}
                  </div>
                  {receipt.verificationResults.map((vr) => (
                    <div key={vr.predicateId} className="flex items-start gap-1 text-[10.5px]">
                      <CheckCircle2
                        className={`w-3 h-3 shrink-0 mt-0.5 ${
                          vr.passed ? 'text-[#A3E635]' : 'text-red-400'
                        }`}
                      />
                      <span>
                        {vr.kind} ({vr.expected}): {vr.observed}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[var(--verb-text-muted)] py-3 text-center">
                  Verb Proof receipt appears once task verification completes.
                </div>
              )}
            </div>
          )}

          {activeSubTab === 'history' && (
            <div className="space-y-1.5 text-[11px]">
              <div className="flex justify-end">
                {snapshot && snapshot.taskHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void window.verbBrowser.clearAutopilotHistory()}
                    className="text-[10px] text-red-400 hover:underline"
                  >
                    Clear All History
                  </button>
                )}
              </div>
              {snapshot?.taskHistory.map((ht) => (
                <div
                  key={ht.taskId}
                  className="p-2 rounded border flex items-start justify-between gap-2"
                  style={{ borderColor: 'var(--verb-border)', backgroundColor: 'var(--verb-surface)' }}
                >
                  <div className="min-w-0">
                    <div className="font-mono text-[10px] text-[#A3E635]">
                      {ht.state.toUpperCase()} • {ht.stepCount}/{ht.maxSteps} steps
                    </div>
                    <div className="truncate font-medium">{ht.objective}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void window.verbBrowser.deleteAutopilotTask(ht.taskId)}
                    className="text-[var(--verb-text-muted)] hover:text-red-400"
                    title="Delete task record"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
