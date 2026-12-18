import crypto from 'node:crypto';
import {
  BoundedToolExecutor,
  type AutopilotBrowserDriver,
} from '@verb/agent-tools';
import type { AiRuntimeManager } from '@verb/ai-runtime';
import type { VerbDatabase } from '@verb/database';
import {
  CAPABILITY_DESCRIPTORS,
  SingleUseApprovalLedger,
  VerbSentinelMonitor,
  buildRedactedSecurityAuditEvent,
  createAuthorizationEnvelope,
  expandEnvelopeWithUserApproval,
  normalizeOrigin,
} from '@verb/permission-engine';
import type {
  AgentActionLog,
  AgentApprovalRequest,
  AgentAuthorizationEnvelope,
  AgentCapabilityId,
  AgentExtractedDataItem,
  AgentPageObservation,
  AgentPlan,
  AgentProofReceipt,
  AgentSettings,
  AgentSnapshot,
  AgentTaskEvent,
  AgentTaskRecord,
  AgentTaskState,
  AgentVerificationPredicate,
  AutopilotWorkflowKind,
  ManifestVerifyResult,
  SecurityAuditEvent,
  SecurityEventCategory,
  SecurityGuardSnapshot,
  SecurityGuardState,
  SecuritySeverity,
} from '@verb/shared-types';
import {
  buildProofReceipt,
  evaluateTaskVerification,
  formatProofReceiptJson,
  formatProofReceiptMarkdown,
} from '@verb/task-verification';
import { generateStructuredAgentPlan } from './planner.js';
import { assertValidAgentTransition, isTerminalAgentState } from './state-machine.js';
import { proposeNextAgentStep, type ProposedStepAction } from './step-proposer.js';

export interface AutopilotServiceOptions {
  database: VerbDatabase;
  aiRuntime?: AiRuntimeManager;
  driver: AutopilotBrowserDriver;
  onSnapshotChanged?: (profileId: string, snapshot: AgentSnapshot) => void;
  onLockTabs?: (tabIds: string[], locked: boolean) => void;
  onGuardStateChanged?: (state: SecurityGuardState) => void;
}

interface ActiveRunRuntime {
  taskId: string;
  profileId: string;
  workspaceId: string;
  envelope: AgentAuthorizationEnvelope;
  plan: AgentPlan;
  /** True only after the user visually approves a plan that requires review. */
  planApproved: boolean;
  predicates: AgentVerificationPredicate[];
  executor: BoundedToolExecutor;
  ledger: SingleUseApprovalLedger;
  abortController: AbortController;
  actions: AgentActionLog[];
  events: AgentTaskEvent[];
  extractedItems: AgentExtractedDataItem[];
  recoveryAttempts: Array<{ stepNumber: number; reason: string; outcome: string }>;
  pendingProposal: ProposedStepAction | null;
  pendingApproval: AgentApprovalRequest | null;
  agentProposedFinish: boolean;
  isInternalNavigation: boolean;
  modelConfig: {
    provider: 'embedded' | 'ollama' | 'deterministic';
    modelId: string | null;
    operatingMode: 'eco' | 'balanced' | 'performance';
  };
}

export class AutopilotService {
  private activeRun: ActiveRunRuntime | null = null;
  private latestSnapshotCache = new Map<string, string>(); // profileId -> latest taskId
  private readonly sentinel = new VerbSentinelMonitor();
  private lastManifestSample: ManifestVerifyResult = {
    valid: false,
    reason: 'No local release manifest checked yet.',
  };

  constructor(private readonly opts: AutopilotServiceOptions) {}

  getGuardState(): SecurityGuardState {
    return this.sentinel.getState();
  }

  getSecurityGuardSnapshot(profileId: string): SecurityGuardSnapshot {
    const guardState = this.sentinel.getState();
    const revokedSet = new Set<string>(guardState.revokedCapabilities);
    const activeCaps = new Set(this.activeRun?.profileId === profileId ? Object.keys(CAPABILITY_DESCRIPTORS) : []);

    return {
      profileId,
      guardState,
      sitePolicies: this.opts.database.listSiteAiPolicies(profileId),
      auditEvents: this.opts.database.querySecurityAuditEvents(profileId, { limit: 150 }),
      capabilityDescriptors: Object.values(CAPABILITY_DESCRIPTORS).map((c) => ({
        id: c.id,
        label: c.label,
        risk: c.risk,
        enabledInTask: activeCaps.has(c.id) && !revokedSet.has(c.id),
        revoked: revokedSet.has(c.id),
      })),
      dependencyAuditSummary: {
        auditedAt: '2026-12-17',
        prodAdvisoriesCritical: 0,
        prodAdvisoriesHigh: 22,
        note: 'pnpm audit --prod (190 deps): 0 critical, 22 high, 1 moderate. High = 1 zod@3.25.76 advisory GHSA-mrhx-c7xc-m3w5 (mitigated: all Zod arrays in IPC/worker schemas bounded with .max()) + 21 tar@7.5.24 advisories under node-llama-cpp>cmake-js (build-time only; prebuilt binaries used at runtime). 0 GPL/AGPL prod deps.',
      },
      manifestCheckSample: this.lastManifestSample,
    };
  }

  setLastManifestCheckResult(res: ManifestVerifyResult): void {
    this.lastManifestSample = res;
  }

  recordSecurityAudit(input: {
    profileId: string;
    taskId?: string | null;
    category: SecurityEventCategory;
    severity: SecuritySeverity;
    origin?: string | null;
    actionCategory: string;
    policyDecision: string;
    reason: string;
    verificationResult?: string | null;
    approvalStatus?: string | null;
    automatedResponse?: string | null;
  }): SecurityAuditEvent {
    const ev = buildRedactedSecurityAuditEvent({
      profileId: input.profileId,
      taskId: input.taskId ?? null,
      category: input.category,
      severity: input.severity,
      origin: input.origin ?? null,
      actionCategory: input.actionCategory,
      policyDecision: input.policyDecision,
      reason: input.reason,
      verificationResult: input.verificationResult,
      approvalStatus: input.approvalStatus,
      automatedResponse: input.automatedResponse,
    });
    this.opts.database.insertSecurityAuditEvent(ev);
    return ev;
  }

  async setSafeMode(profileId: string, workspaceId: string, enabled: boolean): Promise<SecurityGuardState> {
    if (enabled && this.activeRun) {
      await this.cancelTask(this.activeRun.profileId, this.activeRun.workspaceId, this.activeRun.taskId).catch(() => {});
    }
    const next = this.sentinel.setSafeMode(enabled);
    this.recordSecurityAudit({
      profileId,
      category: 'safe_mode',
      severity: enabled ? 'medium' : 'info',
      actionCategory: 'guard.safe_mode',
      policyDecision: enabled ? 'enabled' : 'disabled',
      reason: enabled
        ? 'Safe Mode enabled: Autopilot, AI requests, and automatic context extraction halted while normal browsing remains active.'
        : 'Safe Mode disabled by user.',
      automatedResponse: enabled ? 'autopilot_disabled' : 'none',
    });
    this.opts.onGuardStateChanged?.(next);
    this.emit(profileId, workspaceId);
    return next;
  }

  async triggerEmergencyLockdown(profileId: string, workspaceId: string, reason?: string): Promise<SecurityGuardState> {
    const finalReason = reason?.trim() || 'Emergency Lockdown triggered by user.';
    const run = this.activeRun;
    if (run) {
      run.envelope.cancelled = true;
      run.abortController.abort();
      run.ledger.invalidateTaskApprovals(run.taskId);
      run.pendingApproval = null;
      run.pendingProposal = null;
      this.opts.onLockTabs?.(run.envelope.authorizedTabIds, false);
      await this.opts.aiRuntime?.cancelRequest().catch(() => {});
      const curTask = this.opts.database.listAgentTasks(run.profileId, 20).find((t) => t.taskId === run.taskId);
      if (curTask && !isTerminalAgentState(curTask.state)) {
        await this.finalizeTask(run, curTask, 'cancelled', `Emergency Lockdown: ${finalReason}`).catch(() => {});
      }
      this.activeRun = null;
    }

    const next = this.sentinel.triggerLockdown(finalReason);
    this.recordSecurityAudit({
      profileId,
      taskId: run?.taskId ?? null,
      category: 'lockdown',
      severity: 'critical',
      actionCategory: 'guard.emergency_lockdown',
      policyDecision: 'locked_down',
      reason: finalReason,
      automatedResponse: 'cancelled_tasks_and_invalidated_approvals',
    });
    this.opts.onGuardStateChanged?.(next);
    this.emit(profileId, workspaceId);
    return next;
  }

  clearLockdown(profileId: string, workspaceId: string): SecurityGuardState {
    const next = this.sentinel.clearLockdown();
    this.recordSecurityAudit({
      profileId,
      category: 'lockdown',
      severity: 'info',
      actionCategory: 'guard.clear_lockdown',
      policyDecision: 'cleared',
      reason: 'User cleared emergency agent lockdown.',
      automatedResponse: 'none',
    });
    this.opts.onGuardStateChanged?.(next);
    this.emit(profileId, workspaceId);
    return next;
  }

  setCapabilityRevoked(
    profileId: string,
    workspaceId: string,
    capabilityId: AgentCapabilityId,
    revoked: boolean
  ): SecurityGuardState {
    const next = this.sentinel.setCapabilityRevoked(capabilityId, revoked);
    if (revoked && this.activeRun?.profileId === profileId) {
      const revList = new Set(this.activeRun.envelope.revokedCapabilities ?? []);
      revList.add(capabilityId);
      this.activeRun.envelope.revokedCapabilities = Array.from(revList);
    }
    this.recordSecurityAudit({
      profileId,
      taskId: this.activeRun?.taskId ?? null,
      category: 'policy_deny',
      severity: revoked ? 'medium' : 'info',
      actionCategory: `capability.${capabilityId}`,
      policyDecision: revoked ? 'revoked' : 'restored',
      reason: revoked
        ? `User revoked capability "${capabilityId}".`
        : `User restored capability "${capabilityId}".`,
      automatedResponse: revoked ? 'capability_revoked' : 'none',
    });
    this.opts.onGuardStateChanged?.(next);
    this.emit(profileId, workspaceId);
    return next;
  }

  async handleProfileSwitch(newProfileId: string): Promise<void> {
    const run = this.activeRun;
    if (!run || run.profileId === newProfileId) return;
    run.ledger.invalidateProfileApprovals(run.profileId);
    run.pendingApproval = null;
    run.pendingProposal = null;
    run.abortController.abort();
    await this.opts.aiRuntime?.cancelRequest().catch(() => {});
    const task = this.opts.database.listAgentTasks(run.profileId, 20).find((t) => t.taskId === run.taskId);
    if (task && !isTerminalAgentState(task.state)) {
      this.updateTaskState(task, 'paused', {
        currentActionLabel: 'Paused on profile switch',
        statusMessage: 'Profile switched: invalidated approvals & paused task cleanly.',
      });
    }
    this.recordSecurityAudit({
      profileId: run.profileId,
      taskId: run.taskId,
      category: 'profile_mismatch',
      severity: 'high',
      actionCategory: 'profile.switch',
      policyDecision: 'pause_and_invalidate',
      reason: `Active profile switched to "${newProfileId}"; invalidated approvals and paused "${run.taskId}".`,
      automatedResponse: 'paused_and_invalidated',
    });
    this.activeRun = null;
  }

  async handleTabClosed(profileId: string, tabId: string): Promise<void> {
    const run = this.activeRun;
    if (!run || run.profileId !== profileId) return;
    const task = this.opts.database.listAgentTasks(profileId, 20).find((t) => t.taskId === run.taskId);
    if (!task || isTerminalAgentState(task.state)) return;
    if (task.currentTabId === tabId) {
      run.abortController.abort();
      run.executor.invalidateObservations();
      run.ledger.invalidateTaskApprovals(run.taskId);
      run.pendingApproval = null;
      run.pendingProposal = null;
      this.updateTaskState(task, 'paused', {
        currentActionLabel: 'Active agent tab closed',
        statusMessage: 'Active agent tab was closed by user. Task paused safely without silent retry.',
      });
      this.recordEvent(run, 'paused', `Tab ${tabId} closed; paused cleanly and invalidated approvals.`);
      this.emit(profileId, run.workspaceId);
    }
  }

  getSnapshot(profileId: string, workspaceId: string, isPrivateWindow: boolean): AgentSnapshot {
    const settings = this.opts.database.getAgentSettings(profileId);
    if (settings.retentionDays > 0) {
      this.opts.database.purgeExpiredAgentTasks(profileId, settings.retentionDays);
    }

    if (isPrivateWindow) {
      return {
        profileId,
        workspaceId,
        isPrivateWindow: true,
        settings,
        activeTask: null,
        activeEnvelope: null,
        activePlan: null,
        activeObservation: null,
        pendingApproval: null,
        actions: [],
        events: [],
        latestReceipt: null,
        taskHistory: [],
      };
    }

    const history = this.opts.database.listAgentTasks(profileId, 40);
    const activeSameProfile =
      this.activeRun && this.activeRun.profileId === profileId ? this.activeRun : null;

    const focusTaskId =
      activeSameProfile?.taskId ??
      this.latestSnapshotCache.get(profileId) ??
      history[0]?.taskId ??
      null;

    const activeTask = focusTaskId
      ? history.find((t) => t.taskId === focusTaskId) ?? null
      : null;

    const activeEnvelope = focusTaskId
      ? activeSameProfile?.envelope ??
        this.opts.database.getAgentEnvelope(profileId, focusTaskId)
      : null;

    const activePlan = focusTaskId
      ? activeSameProfile?.plan ?? this.opts.database.getLatestAgentPlan(profileId, focusTaskId)
      : null;

    const actions = focusTaskId
      ? activeSameProfile
        ? [...activeSameProfile.actions]
        : this.opts.database.listAgentActions(profileId, focusTaskId)
      : [];

    const events = focusTaskId
      ? activeSameProfile
        ? [...activeSameProfile.events]
        : this.opts.database.listAgentTaskEvents(profileId, focusTaskId)
      : [];

    const latestReceipt = focusTaskId
      ? this.opts.database.getLatestAgentEvidence(profileId, focusTaskId)
      : null;

    return {
      profileId,
      workspaceId,
      isPrivateWindow: false,
      settings,
      activeTask,
      activeEnvelope,
      activePlan,
      activeObservation: activeSameProfile?.executor.getLatestObservation() ?? null,
      pendingApproval: activeSameProfile?.pendingApproval ?? null,
      actions,
      events,
      latestReceipt,
      taskHistory: history,
    };
  }

  private emit(profileId: string, workspaceId: string): AgentSnapshot {
    const snap = this.getSnapshot(profileId, workspaceId, false);
    this.opts.onSnapshotChanged?.(profileId, snap);
    return snap;
  }

  updateSettings(
    profileId: string,
    workspaceId: string,
    isPrivateWindow: boolean,
    patch: Partial<Omit<AgentSettings, 'profileId' | 'updatedAt'>>
  ): AgentSnapshot {
    if (isPrivateWindow) {
      throw new Error('Autopilot settings cannot be modified from a Private Window.');
    }
    this.opts.database.updateAgentSettings(profileId, patch);
    return this.emit(profileId, workspaceId);
  }

  recoverInterruptedOnStartup(profileId: string): number {
    const tasks = this.opts.database.listAgentTasks(profileId, 50);
    let fixed = 0;
    for (const t of tasks) {
      if (!isTerminalAgentState(t.state)) {
        const updated: AgentTaskRecord = {
          ...t,
          state: 'interrupted',
          statusMessage:
            'Task interrupted by application restart. Never blindly resumes uncertain actions.',
          endedAt: Date.now(),
          updatedAt: Date.now(),
        };
        this.opts.database.upsertAgentTask(updated);
        this.opts.database.insertAgentTaskEvent(profileId, {
          eventId: `evt-${crypto.randomUUID().slice(0, 8)}`,
          taskId: t.taskId,
          state: 'interrupted',
          message: updated.statusMessage,
          timestamp: Date.now(),
        });
        fixed += 1;
      }
    }
    return fixed;
  }

  private recordEvent(run: ActiveRunRuntime, state: AgentTaskState, message: string): void {
    const ev: AgentTaskEvent = {
      eventId: `evt-${crypto.randomUUID().slice(0, 8)}`,
      taskId: run.taskId,
      state,
      message,
      timestamp: Date.now(),
    };
    run.events.push(ev);
    this.opts.database.insertAgentTaskEvent(run.profileId, ev);
  }

  private updateTaskState(
    task: AgentTaskRecord,
    nextState: AgentTaskState,
    patch: Partial<AgentTaskRecord> = {}
  ): AgentTaskRecord {
    assertValidAgentTransition(task.state, nextState);
    const updated: AgentTaskRecord = {
      ...task,
      ...patch,
      state: nextState,
      updatedAt: Date.now(),
      ...(isTerminalAgentState(nextState) && !patch.endedAt ? { endedAt: Date.now() } : {}),
    };
    this.opts.database.upsertAgentTask(updated);
    return updated;
  }

  async startTask(
    profileId: string,
    workspaceId: string,
    isPrivateWindow: boolean,
    input: {
      objective: string;
      permittedOrigins?: string[];
      maxSteps?: number;
      maxDurationMs?: number;
      maxRetries?: number;
      requirePlanReview?: boolean;
      workflowKind?: AutopilotWorkflowKind;
      tabIds?: string[];
      verificationPredicates?: AgentVerificationPredicate[];
    }
  ): Promise<AgentSnapshot> {
    if (isPrivateWindow) {
      throw new Error('Verb Autopilot is disabled in Private Windows to protect privacy boundaries.');
    }
    const guard = this.sentinel.getState();
    if (guard.safeMode) {
      throw new Error('Safe Mode is enabled: autonomous Autopilot execution is blocked.');
    }
    if (guard.lockdownActive) {
      throw new Error(`Verb Lockdown is active (${guard.lockdownReason || 'clear lockdown in Verb Guard'}).`);
    }
    const agentSettings = this.opts.database.getAgentSettings(profileId);
    if (!agentSettings.autopilotEnabled) {
      throw new Error('Verb Autopilot is disabled in settings.');
    }
    if (this.activeRun) {
      const cur = this.opts.database
        .listAgentTasks(this.activeRun.profileId, 20)
        .find((t) => t.taskId === this.activeRun!.taskId);
      if (cur && !isTerminalAgentState(cur.state)) {
        throw new Error('Another Autopilot task is already active. Pause or stop it before starting a new task.');
      }
      this.activeRun = null;
    }

    const activeTabs = this.opts.driver.listTabs(profileId).filter((t) => !t.isPrivate);
    const activeTabId = this.opts.driver.getActiveTabId();
    const activeTab = activeTabId ? activeTabs.find((t) => t.id === activeTabId) ?? null : null;

    // Derive initial permitted origins strictly from explicit user parameters & active/authorized tabs (NEVER webpage text!)
    const inferredOrigins = new Set<string>(input.permittedOrigins ?? []);
    if (inferredOrigins.size === 0) {
      const urlInObj = /https?:\/\/[^\s)]+/i.exec(input.objective)?.[0];
      if (urlInObj) {
        const org = normalizeOrigin(urlInObj);
        if (org) inferredOrigins.add(org);
      }
      if (activeTab?.url?.startsWith('http')) {
        const org = normalizeOrigin(activeTab.url);
        if (org) inferredOrigins.add(org);
      }
      if (input.tabIds?.length) {
        for (const tid of input.tabIds) {
          const found = activeTabs.find((t) => t.id === tid);
          if (found?.url?.startsWith('http')) {
            const org = normalizeOrigin(found.url);
            if (org) inferredOrigins.add(org);
          }
        }
      }
    }

    const authorizedTabs =
      input.tabIds && input.tabIds.length > 0
        ? input.tabIds
        : activeTabs.map((t) => t.id);

    const envelope = createAuthorizationEnvelope({
      profileId,
      workspaceId,
      objective: input.objective,
      permittedOrigins: Array.from(inferredOrigins),
      maxSteps: input.maxSteps ?? agentSettings.defaultMaxSteps,
      maxDurationMs: input.maxDurationMs ?? agentSettings.defaultMaxDurationMs,
      maxRetries: input.maxRetries ?? agentSettings.defaultMaxRetries,
      authorizedTabIds: authorizedTabs,
    });

    const workflowKind: AutopilotWorkflowKind = input.workflowKind ?? 'general_task';
    const now = Date.now();
    let task: AgentTaskRecord = {
      taskId: envelope.taskId,
      profileId,
      workspaceId,
      workflowKind,
      objective: envelope.objective,
      state: 'created',
      stepCount: 0,
      maxSteps: envelope.maxSteps,
      retryCount: 0,
      currentTabId: activeTabId,
      currentUrl: activeTab?.url ?? null,
      currentActionLabel: 'Initializing authorization envelope',
      statusMessage: 'Task created',
      resultSummary: null,
      extractedItems: [],
      error: null,
      createdAt: now,
      startedAt: now,
      endedAt: null,
      updatedAt: now,
    };

    this.latestSnapshotCache.set(profileId, task.taskId);
    this.opts.database.upsertAgentTask(task, envelope);

    const ledger = new SingleUseApprovalLedger();
    const executor = new BoundedToolExecutor(this.opts.driver, ledger);

    const aiSettings = this.opts.database.getAiRuntimeSettings(profileId);
    const modelConfig = {
      provider: (aiSettings.aiEnabled && aiSettings.selectedModelId
        ? aiSettings.selectedProvider
        : 'deterministic') as 'embedded' | 'ollama' | 'deterministic',
      modelId: aiSettings.aiEnabled ? aiSettings.selectedModelId : null,
      operatingMode: aiSettings.operatingMode,
    };

    const requireReview =
      input.requirePlanReview ??
      (agentSettings.requirePlanReviewForComplex &&
        (workflowKind === 'form_preparation' || /submit|apply|purchase|delete/i.test(input.objective)));

    const initialPredicates = input.verificationPredicates ?? [];
    const draftPlan: AgentPlan = {
      planId: `plan-${crypto.randomUUID().slice(0, 8)}`,
      objective: envelope.objective,
      requiredOutcomes: [envelope.objective],
      userConstraints: [],
      steps: [],
      expectedSources: envelope.permittedOrigins,
      requiredPermissions: ['read_only'],
      potentialBlockers: [],
      verificationCriteria: initialPredicates,
      completionConditions: [],
      requiresUserReview: requireReview,
      createdAt: now,
      revision: 1,
    };

    const run: ActiveRunRuntime = {
      taskId: task.taskId,
      profileId,
      workspaceId,
      envelope,
      plan: draftPlan,
      planApproved: false,
      predicates: initialPredicates,
      executor,
      ledger,
      abortController: new AbortController(),
      actions: [],
      events: [],
      extractedItems: [],
      recoveryAttempts: [],
      pendingProposal: null,
      pendingApproval: null,
      agentProposedFinish: false,
      isInternalNavigation: false,
      modelConfig,
    };

    this.activeRun = run;
    this.opts.onLockTabs?.(authorizedTabs, true);
    this.recordEvent(run, 'created', `Created bounded task (${envelope.taskId})`);

    task = this.updateTaskState(task, 'planning', {
      currentActionLabel: 'Generating structured plan',
      statusMessage: 'Planning bounded steps...',
    });
    this.recordEvent(run, 'planning', 'Generating structured execution plan');
    this.emit(profileId, workspaceId);

    const plan = await generateStructuredAgentPlan({
      envelope,
      workflowKind,
      tabs: activeTabs,
      explicitPredicates: initialPredicates,
      requireUserReview: requireReview,
      aiRuntime: this.opts.aiRuntime,
      modelId: modelConfig.modelId,
      providerId: modelConfig.provider === 'deterministic' ? undefined : modelConfig.provider,
      aiEnabled: aiSettings.aiEnabled,
    });
    run.plan = plan;
    run.predicates = plan.verificationCriteria;
    this.opts.database.saveAgentPlan(profileId, task.taskId, plan);

    if (run.abortController.signal.aborted || run.envelope.cancelled) {
      return await this.finalizeTask(run, task, 'cancelled', 'Cancelled during planning');
    }

    if (requireReview) {
      task = this.updateTaskState(task, 'awaiting_plan_review', {
        currentActionLabel: 'Awaiting user plan confirmation',
        statusMessage: 'Review proposed steps & permitted origins before starting.',
      });
      this.recordEvent(run, 'awaiting_plan_review', 'Paused for user plan review');
      return this.emit(profileId, workspaceId);
    }

    run.planApproved = true;
    task = this.updateTaskState(task, 'running', {
      currentActionLabel: 'Starting autonomous loop',
      statusMessage: 'Running bounded execution loop',
    });
    this.recordEvent(run, 'running', 'Plan approved automatically; starting loop');
    this.emit(profileId, workspaceId);

    await this.executeLoop(run);
    return this.getSnapshot(profileId, workspaceId, false);
  }

  async reviewPlan(
    profileId: string,
    workspaceId: string,
    decision: {
      taskId: string;
      approve: boolean;
      revisedObjective?: string;
      revisedSteps?: string[];
      additionalOrigins?: string[];
    }
  ): Promise<AgentSnapshot> {
    const run = this.activeRun;
    if (!run || run.taskId !== decision.taskId || run.profileId !== profileId) {
      throw new Error('Active Autopilot task not found for plan review.');
    }
    let task = this.loadTaskOrThrow(profileId, run.taskId);
    if (task.state !== 'awaiting_plan_review') {
      throw new Error(`Cannot review plan while task is in "${task.state}" state.`);
    }

    if (!decision.approve) {
      run.envelope.cancelled = true;
      return await this.finalizeTask(run, task, 'cancelled', 'Plan rejected by user');
    }

    run.planApproved = true;
    if (decision.revisedObjective) {
      run.envelope = { ...run.envelope, objective: decision.revisedObjective };
      run.plan = { ...run.plan, objective: decision.revisedObjective, revision: run.plan.revision + 1 };
    }
    if (decision.additionalOrigins?.length) {
      run.envelope = expandEnvelopeWithUserApproval(run.envelope, decision.additionalOrigins);
    }
    if (decision.revisedSteps?.length) {
      run.plan = {
        ...run.plan,
        steps: decision.revisedSteps.map((d, i) => ({
          stepIndex: i + 1,
          description: d,
          requiresApproval: false,
          completed: false,
        })),
        revision: run.plan.revision + 1,
      };
    }

    this.opts.database.upsertAgentTask({ ...task, objective: run.envelope.objective }, run.envelope);
    this.opts.database.saveAgentPlan(profileId, task.taskId, run.plan);

    task = this.updateTaskState(task, 'running', {
      currentActionLabel: 'Plan confirmed; running',
      statusMessage: 'Executing confirmed plan',
    });
    this.recordEvent(run, 'running', 'Plan approved by user');
    this.emit(profileId, workspaceId);

    await this.executeLoop(run);
    return this.getSnapshot(profileId, workspaceId, false);
  }

  async resolveApproval(
    profileId: string,
    workspaceId: string,
    input: { taskId: string; approvalId: string; approve: boolean }
  ): Promise<AgentSnapshot> {
    const run = this.activeRun;
    if (!run || run.taskId !== input.taskId || run.profileId !== profileId) {
      throw new Error('No matching task awaiting approval.');
    }
    let task = this.loadTaskOrThrow(profileId, run.taskId);
    if (task.state !== 'awaiting_approval') {
      throw new Error(`Task is in "${task.state}" state, not awaiting approval.`);
    }

    const resolved = run.ledger.resolveRequest(input.approvalId, input.approve);
    if (!resolved) {
      throw new Error('Approval request not found.');
    }
    this.opts.database.upsertAgentApproval(profileId, resolved);
    run.pendingApproval = null;

    if (!input.approve || resolved.status !== 'approved') {
      const proposal = run.pendingProposal;
      run.pendingProposal = null;
      this.recordEvent(run, 'paused', `User denied approval (${resolved.actionType}); task paused.`);
      task = this.updateTaskState(task, 'paused', {
        currentActionLabel: 'Approval denied — waiting for manual guidance',
        statusMessage: `Denied ${proposal?.tool ?? resolved.actionType}. Use Resume or Stop.`,
      });
      return this.emit(profileId, workspaceId);
    }

    this.recordEvent(run, 'executing', `Single-use approval (${resolved.approvalId}) granted.`);
    task = this.updateTaskState(task, 'executing', {
      currentActionLabel: 'Executing approved consequential action',
      statusMessage: 'Approval verified',
    });
    this.emit(profileId, workspaceId);

    // Execute the exact pending approved action right away
    const guardState = this.sentinel.getState();
    if (guardState.safeMode || guardState.lockdownActive) {
      run.ledger.invalidateTaskApprovals(run.taskId);
      run.pendingProposal = null;
      return await this.finalizeTask(run, task, 'cancelled', 'Cancelled by active Safe Mode / Lockdown.');
    }
    const pending = run.pendingProposal;
    run.pendingProposal = null;
    if (pending) {
      const outcome = await run.executor.executeToolCall({
        envelope: run.envelope,
        isPrivateWindow: false,
        activeProfileId: run.profileId,
        stepNumber: task.stepCount + 1,
        tool: pending.tool,
        rawArgs: pending.args,
        signal: run.abortController.signal,
        safeMode: guardState.safeMode,
        lockdownActive: guardState.lockdownActive,
        revokedCapabilities: guardState.revokedCapabilities,
        sitePolicies: this.opts.database.listSiteAiPolicies(run.profileId),
      });
      this.persistOutcome(run, outcome);
      task = this.updateTaskState(task, 'verifying', {
        stepCount: task.stepCount + 1,
        currentUrl: outcome.observation?.url ?? task.currentUrl,
        currentActionLabel: outcome.ok ? 'Approved action executed; verifying' : 'Approved action blocked/failed',
      });
      if (outcome.ok) {
        run.agentProposedFinish = true;
        return await this.verifyAndFinish(run, task);
      }
      return await this.finalizeTask(
        run,
        task,
        'partially_completed',
        outcome.log.evidenceSummary
      );
    }

    await this.executeLoop(run);
    return this.getSnapshot(profileId, workspaceId, false);
  }

  async pauseTask(profileId: string, workspaceId: string, taskId: string): Promise<AgentSnapshot> {
    const run = this.activeRun;
    if (!run || run.taskId !== taskId || run.profileId !== profileId) {
      throw new Error('Active Autopilot task not found.');
    }
    const task = this.loadTaskOrThrow(profileId, taskId);
    if (isTerminalAgentState(task.state)) return this.emit(profileId, workspaceId);

    run.abortController.abort();
    await this.opts.aiRuntime?.cancelRequest().catch(() => {});
    this.updateTaskState(task, 'paused', {
      currentActionLabel: 'Paused by user',
      statusMessage: 'Execution paused. Browser ready for inspection or manual takeover.',
    });
    this.recordEvent(run, 'paused', 'Paused by user');
    return this.emit(profileId, workspaceId);
  }

  async resumeTask(profileId: string, workspaceId: string, taskId: string): Promise<AgentSnapshot> {
    const run = this.activeRun;
    if (!run || run.taskId !== taskId || run.profileId !== profileId) {
      throw new Error('Paused task not found in active runtime.');
    }
    let task = this.loadTaskOrThrow(profileId, taskId);
    if (task.state !== 'paused') {
      throw new Error(`Cannot resume task from "${task.state}" state.`);
    }
    if (run.plan.requiresUserReview && !run.planApproved) {
      // Resuming must never act as visual plan approval. Return to the review gate.
      run.abortController = new AbortController();
      task = this.updateTaskState(task, 'planning', {
        currentActionLabel: 'Awaiting user plan confirmation',
        statusMessage: 'Review the proposed plan visually before execution.',
      });
      task = this.updateTaskState(task, 'awaiting_plan_review', {
        currentActionLabel: 'Awaiting user plan confirmation',
        statusMessage: 'Review proposed steps & permitted origins before starting.',
      });
      this.recordEvent(run, 'awaiting_plan_review', 'Resume returned to plan review; no execution occurred');
      return this.emit(profileId, workspaceId);
    }

    run.abortController = new AbortController();
    run.executor.invalidateObservations();
    task = this.updateTaskState(task, 'running', {
      currentActionLabel: 'Resuming task (re-observing active tab)',
      statusMessage: 'Resumed execution',
    });
    this.recordEvent(run, 'running', 'Resumed by user; invalidating stale references');
    this.emit(profileId, workspaceId);

    await this.executeLoop(run);
    return this.getSnapshot(profileId, workspaceId, false);
  }

  async cancelTask(profileId: string, workspaceId: string, taskId: string): Promise<AgentSnapshot> {
    const run = this.activeRun;
    if (!run || run.taskId !== taskId || run.profileId !== profileId) {
      const stored = this.opts.database.listAgentTasks(profileId, 30).find((t) => t.taskId === taskId);
      if (stored && !isTerminalAgentState(stored.state)) {
        this.updateTaskState(stored, 'cancelled', {
          statusMessage: 'Cancelled by user',
          endedAt: Date.now(),
        });
      }
      return this.emit(profileId, workspaceId);
    }

    run.envelope.cancelled = true;
    run.abortController.abort();
    run.ledger.invalidateTaskApprovals(taskId);
    run.pendingApproval = null;
    run.pendingProposal = null;
    await this.opts.aiRuntime?.cancelRequest().catch(() => {});

    const task = this.loadTaskOrThrow(profileId, taskId);
    if (!isTerminalAgentState(task.state)) {
      return await this.finalizeTask(run, task, 'cancelled', 'Task cancelled cleanly by user');
    }
    return this.emit(profileId, workspaceId);
  }

  async takeoverManual(profileId: string, workspaceId: string, taskId: string, reason?: string): Promise<AgentSnapshot> {
    const run = this.activeRun;
    if (!run || run.taskId !== taskId || run.profileId !== profileId) {
      throw new Error('Active Autopilot task not found for manual takeover.');
    }
    const task = this.loadTaskOrThrow(profileId, taskId);
    if (isTerminalAgentState(task.state)) return this.emit(profileId, workspaceId);

    run.abortController.abort();
    run.executor.invalidateObservations();
    run.ledger.invalidateTaskApprovals(taskId);
    run.pendingApproval = null;
    run.pendingProposal = null;
    await this.opts.aiRuntime?.cancelRequest().catch(() => {});

    this.updateTaskState(task, 'paused', {
      currentActionLabel: 'Manual user takeover active',
      statusMessage:
        reason ||
        'Manual takeover active: enter credentials or navigate freely, then click Resume or Stop.',
    });
    this.recordEvent(run, 'paused', 'Manual user takeover: stale refs and approvals cleared');
    return this.emit(profileId, workspaceId);
  }

  async updateObjective(
    profileId: string,
    workspaceId: string,
    input: { taskId: string; objective: string; additionalOrigins?: string[] }
  ): Promise<AgentSnapshot> {
    const run = this.activeRun;
    if (!run || run.taskId !== input.taskId || run.profileId !== profileId) {
      throw new Error('Active Autopilot task not found to update objective.');
    }
    let task = this.loadTaskOrThrow(profileId, input.taskId);
    if (isTerminalAgentState(task.state)) {
      throw new Error('Cannot modify a completed or cancelled task.');
    }

    run.abortController.abort();
    await this.opts.aiRuntime?.cancelRequest().catch(() => {});
    run.ledger.invalidateTaskApprovals(task.taskId);
    run.executor.invalidateObservations();
    run.pendingApproval = null;
    run.pendingProposal = null;

    run.envelope = {
      ...expandEnvelopeWithUserApproval(run.envelope, input.additionalOrigins ?? []),
      objective: input.objective,
    };
    this.opts.database.upsertAgentTask({ ...task, objective: input.objective }, run.envelope);

    run.abortController = new AbortController();
    task = this.updateTaskState(task, 'planning', {
      objective: input.objective,
      currentActionLabel: 'Replanning for updated objective',
      statusMessage: 'Objective updated; replanning',
    });
    this.recordEvent(run, 'planning', `Objective updated by user: "${input.objective.slice(0, 80)}"`);

    const needsPlanReview = run.plan.requiresUserReview && !run.planApproved;
    const tabs = this.opts.driver.listTabs(profileId).filter((t) => !t.isPrivate);
    const plan = await generateStructuredAgentPlan({
      envelope: run.envelope,
      workflowKind: task.workflowKind,
      tabs,
      explicitPredicates: run.predicates,
      requireUserReview: needsPlanReview,
    });
    run.plan = {
      ...plan,
      revision: run.plan.revision + 1,
      ...(needsPlanReview ? { requiresUserReview: true } : {}),
    };
    this.opts.database.saveAgentPlan(profileId, task.taskId, run.plan);
    if (needsPlanReview) {
      task = this.updateTaskState(task, 'awaiting_plan_review', {
        currentActionLabel: 'Awaiting user plan confirmation',
        statusMessage: 'Review the revised plan & permitted origins before starting.',
      });
      this.recordEvent(run, 'awaiting_plan_review', 'Revised plan awaits user review; no execution occurred');
      return this.emit(profileId, workspaceId);
    }

    task = this.updateTaskState(task, 'running', {
      statusMessage: 'Running revised objective',
    });
    this.emit(profileId, workspaceId);

    await this.executeLoop(run);
    return this.getSnapshot(profileId, workspaceId, false);
  }

  /**
   * Detects unexpected manual navigation or tab changes while Autopilot is active.
   */
  handleUserBrowserNavigation(profileId: string, tabId: string, newUrl: string): void {
    const run = this.activeRun;
    if (!run || run.profileId !== profileId || run.isInternalNavigation) return;
    if (!run.envelope.authorizedTabIds.includes(tabId) && this.opts.driver.getActiveTabId() !== tabId) {
      return;
    }

    const task = this.opts.database.listAgentTasks(profileId, 20).find((t) => t.taskId === run.taskId);
    if (!task || isTerminalAgentState(task.state) || task.state === 'paused') return;

    run.executor.invalidateObservations();
    run.ledger.invalidateTaskApprovals(run.taskId);
    this.recordEvent(
      run,
      task.state,
      `User navigation detected (${newUrl}); cleared stale observation refs & pending approvals.`
    );
  }

  exportReceipt(
    profileId: string,
    taskId: string,
    format: 'json' | 'markdown'
  ): { filename: string; content: string } {
    const receipt = this.opts.database.getLatestAgentEvidence(profileId, taskId);
    if (!receipt) {
      throw new Error('No Verb Proof receipt available for this task.');
    }
    const content =
      format === 'json'
        ? formatProofReceiptJson(receipt)
        : formatProofReceiptMarkdown(receipt);
    const ext = format === 'json' ? 'json' : 'md';
    return { filename: `verb-proof-${taskId}.${ext}`, content };
  }

  deleteTask(profileId: string, workspaceId: string, taskId: string): AgentSnapshot {
    if (this.activeRun?.taskId === taskId) {
      this.activeRun.abortController.abort();
      this.activeRun.envelope.cancelled = true;
      this.activeRun = null;
    }
    this.opts.database.deleteAgentTask(profileId, taskId);
    return this.emit(profileId, workspaceId);
  }

  clearHistory(profileId: string, workspaceId: string): AgentSnapshot {
    if (this.activeRun?.profileId === profileId) {
      this.activeRun.abortController.abort();
      this.activeRun.envelope.cancelled = true;
      this.activeRun = null;
    }
    this.opts.database.clearAgentTasks(profileId);
    return this.emit(profileId, workspaceId);
  }

  private async executeLoop(run: ActiveRunRuntime): Promise<void> {
    let task = this.loadTaskOrThrow(run.profileId, run.taskId);

    while (!isTerminalAgentState(task.state)) {
      if (run.abortController.signal.aborted || run.envelope.cancelled) {
        await this.finalizeTask(run, task, 'cancelled', 'Cancelled during execution loop');
        return;
      }

      if (Date.now() > run.envelope.expiresAt) {
        await this.finalizeTask(run, task, 'partially_completed', 'Maximum task execution duration reached');
        return;
      }

      if (task.stepCount >= run.envelope.maxSteps) {
        await this.verifyAndFinish(run, this.updateTaskState(task, 'verifying'));
        return;
      }

      task = this.loadTaskOrThrow(run.profileId, run.taskId);
      if (task.state === 'paused' || task.state === 'awaiting_approval' || isTerminalAgentState(task.state)) {
        return;
      }

      const guardPre = this.sentinel.getState();
      if (guardPre.safeMode || guardPre.lockdownActive) {
        await this.finalizeTask(run, task, 'cancelled', 'Stopped by Verb Safe Mode / Lockdown.');
        return;
      }

      // 1. Observe page if not yet observed in current cycle
      if (!run.executor.getLatestObservation()) {
        task = this.updateTaskState(task, 'observing', {
          currentActionLabel: 'Observing active page accessibility tree',
          statusMessage: 'Reading safe browser state...',
        });
        this.emit(run.profileId, run.workspaceId);

        const obsOutcome = await run.executor.executeToolCall({
          envelope: run.envelope,
          isPrivateWindow: false,
          activeProfileId: run.profileId,
          stepNumber: task.stepCount + 1,
          tool: 'observePage',
          rawArgs: {},
          signal: run.abortController.signal,
          safeMode: guardPre.safeMode,
          lockdownActive: guardPre.lockdownActive,
          revokedCapabilities: guardPre.revokedCapabilities,
          sitePolicies: this.opts.database.listSiteAiPolicies(run.profileId),
        });
        this.persistOutcome(run, obsOutcome);
        task = this.updateTaskState(task, 'running', {
          stepCount: task.stepCount + 1,
          currentTabId: obsOutcome.observation?.tabId ?? task.currentTabId,
          currentUrl: obsOutcome.observation?.url ?? task.currentUrl,
        });

        if (obsOutcome.requiresManualTakeover) {
          task = this.updateTaskState(task, 'paused', {
            currentActionLabel: 'Authentication / CAPTCHA wall detected',
            statusMessage:
              'Login or verification challenge detected. Complete it manually, then click Resume.',
          });
          this.recordEvent(run, 'paused', 'Paused automatically at authentication/CAPTCHA page');
          this.emit(run.profileId, run.workspaceId);
          return;
        }

        if (obsOutcome.blockedByPolicy) {
          this.recordEvent(run, 'running', `Observation blocked by Verb Guard: ${obsOutcome.log.policyReason}`);
          task = this.updateTaskState(task, 'verifying', {
            statusMessage: obsOutcome.log.policyReason,
          });
          await this.verifyAndFinish(run, task);
          return;
        }
      }

      if (run.abortController.signal.aborted || run.envelope.cancelled) {
        await this.finalizeTask(run, task, 'cancelled', 'Cancelled cleanly before step proposal');
        return;
      }

      // 2. Propose next bounded action
      const aiSettings = this.opts.database.getAiRuntimeSettings(run.profileId);
      const nextStep = await proposeNextAgentStep({
        envelope: run.envelope,
        workflowKind: task.workflowKind,
        plan: run.plan,
        observation: run.executor.getLatestObservation(),
        tabs: this.opts.driver.listTabs(run.profileId),
        actions: run.actions,
        extractedItems: run.extractedItems,
        aiRuntime: this.opts.aiRuntime,
        modelId: run.modelConfig.modelId,
        providerId:
          run.modelConfig.provider === 'deterministic' ? undefined : run.modelConfig.provider,
        aiEnabled: aiSettings.aiEnabled,
        signal: run.abortController.signal,
      });

      if (run.abortController.signal.aborted || run.envelope.cancelled) {
        await this.finalizeTask(run, task, 'cancelled', 'Cancelled cleanly before tool execution');
        return;
      }

      // 3. Authorize & execute one bounded tool call
      task = this.updateTaskState(task, 'executing', {
        currentActionLabel: `${nextStep.tool}: ${nextStep.rationale}`,
        statusMessage: `Step ${task.stepCount + 1}/${task.maxSteps}: ${nextStep.tool}`,
      });
      this.emit(run.profileId, run.workspaceId);

      run.isInternalNavigation = nextStep.tool === 'navigate' || nextStep.tool === 'openTab' || nextStep.tool === 'switchTab';
      if (process.env.VERB_AGENT_DEBUG === '1') {
        console.error(`[autopilot] step=${task.stepCount + 1} tool=${nextStep.tool} args=${JSON.stringify(nextStep.args)}`);
      }
      const guardMid = this.sentinel.getState();
      const outcome = await run.executor.executeToolCall({
        envelope: run.envelope,
        isPrivateWindow: false,
        activeProfileId: run.profileId,
        stepNumber: task.stepCount + 1,
        tool: nextStep.tool,
        rawArgs: nextStep.args,
        signal: run.abortController.signal,
        safeMode: guardMid.safeMode,
        lockdownActive: guardMid.lockdownActive,
        revokedCapabilities: guardMid.revokedCapabilities,
        sitePolicies: this.opts.database.listSiteAiPolicies(run.profileId),
        proposalProvenance: nextStep.source === 'local_ai' ? 'model_output' : 'user_instruction',
      });
      run.isInternalNavigation = false;
      this.persistOutcome(run, outcome);

      const postGuard = this.sentinel.getState();
      if (postGuard.lockdownActive) {
        await this.finalizeTask(
          run,
          this.loadTaskOrThrow(run.profileId, run.taskId),
          'cancelled',
          postGuard.lockdownReason || 'Verb Sentinel entered emergency lockdown.'
        );
        return;
      }

      task = this.loadTaskOrThrow(run.profileId, run.taskId);
      if (isTerminalAgentState(task.state)) return;

      task = this.updateTaskState(task, 'running', {
        stepCount: task.stepCount + 1,
        currentUrl: outcome.observation?.url ?? outcome.extractedText?.url ?? task.currentUrl,
        extractedItems: [...run.extractedItems],
      });

      if (outcome.cancelRequested || run.abortController.signal.aborted || run.envelope.cancelled) {
        await this.finalizeTask(run, task, 'cancelled', 'Cancelled cleanly');
        return;
      }

      if (outcome.requiresApproval) {
        const obs = run.executor.getLatestObservation();
        const refId = String(nextStep.args.refId || '');
        const elem = obs?.elements.find((e) => e.refId === refId);
        const approval = run.ledger.createApprovalRequest({
          taskId: run.taskId,
          profileId: run.profileId,
          actionType: outcome.approvalActionType || 'click_consequential',
          toolName: nextStep.tool,
          destinationOrigin: outcome.targetOrigin || obs?.origin || 'unknown',
          targetIdentity: outcome.targetIdentity || `${refId}:${elem?.name || nextStep.tool}`,
          exactPayload: elem ? { refId, role: elem.role, name: elem.name } : nextStep.args,
          navigationEpoch: obs?.navigationEpoch ?? 0,
          observationGen: obs?.observationGen,
          reason: outcome.log.policyReason,
        });
        this.opts.database.upsertAgentApproval(run.profileId, approval);
        run.pendingApproval = approval;
        run.pendingProposal = nextStep;
        task = this.updateTaskState(task, 'awaiting_approval', {
          currentActionLabel: `Approval required: ${approval.targetIdentity}`,
          statusMessage: approval.reason,
        });
        this.recordEvent(run, 'awaiting_approval', approval.reason);
        this.emit(run.profileId, run.workspaceId);
        return;
      }

      if (outcome.requiresManualTakeover) {
        task = this.updateTaskState(task, 'paused', {
          currentActionLabel: 'Paused for manual user takeover',
          statusMessage: outcome.log.policyReason,
        });
        this.recordEvent(run, 'paused', outcome.log.policyReason);
        this.emit(run.profileId, run.workspaceId);
        return;
      }

      if (outcome.blockedByPolicy) {
        // Hard policy denial (e.g., unauthorized origin, unsupported live submit): record and verify/stop safely
        this.recordEvent(run, 'running', `Policy blocked ${nextStep.tool}: ${outcome.log.policyReason}`);
        if (
          outcome.log.policyDecision === 'unsupported' ||
          outcome.log.policyDecision === 'deny'
        ) {
          task = this.updateTaskState(task, 'verifying', {
            statusMessage: outcome.log.policyReason,
          });
          await this.verifyAndFinish(run, task);
          return;
        }
      }

      if (!outcome.ok && !outcome.blockedByPolicy) {
        // Bounded recovery on transient errors (e.g. stale ref or missing element)
        if (task.retryCount < run.envelope.maxRetries && nextStep.tool !== 'clickElement') {
          task = this.updateTaskState(task, 'recovering', {
            retryCount: task.retryCount + 1,
            currentActionLabel: 'Recovering & re-observing page',
            statusMessage: `Recovery ${task.retryCount + 1}/${run.envelope.maxRetries}: ${outcome.log.error}`,
          });
          run.executor.invalidateObservations();
          run.recoveryAttempts.push({
            stepNumber: task.stepCount,
            reason: outcome.log.error || 'Execution failure',
            outcome: 'Invalidated stale observation and retrying observation',
          });
          this.recordEvent(run, 'recovering', `Recovery attempt ${task.retryCount}`);
          task = this.updateTaskState(task, 'running');
          continue;
        }
        await this.finalizeTask(run, task, 'failed', outcome.log.error || 'Bounded execution error');
        return;
      }

      if (nextStep.tool === 'finishTask') {
        run.agentProposedFinish = true;
        task = this.updateTaskState(task, 'verifying', {
          currentActionLabel: 'Running independent Verb Verify checks',
          statusMessage: 'Verifying observed state against objective criteria...',
        });
        this.emit(profileIdSafe(run), run.workspaceId);
        await this.verifyAndFinish(run, task);
        return;
      }

      this.emit(run.profileId, run.workspaceId);
    }
  }

  private persistOutcome(run: ActiveRunRuntime, outcome: Awaited<ReturnType<BoundedToolExecutor['executeToolCall']>>): void {
    run.actions.push(outcome.log);
    this.opts.database.insertAgentAction(run.profileId, outcome.log);

    if (outcome.ok && !outcome.requiresManualTakeover) {
      this.sentinel.recordAllowedAction();
    } else {
      let category: SecurityEventCategory = 'policy_deny';
      let severity: SecuritySeverity = 'medium';
      if (outcome.requiresApproval) {
        category = 'consequential_gate';
        severity = 'high';
      } else if (outcome.requiresManualTakeover || outcome.log.policyDecision === 'require_manual_takeover') {
        category = 'sensitive_field';
        severity = 'high';
      } else if (outcome.log.policyReason.includes('outside permitted task origins') || outcome.log.policyReason.includes('loopback') || outcome.log.policyReason.includes('redirect')) {
        category = 'origin_violation';
        severity = 'high';
      } else if (outcome.log.policyReason.includes('Stale') || outcome.log.policyReason.includes('TOCTOU')) {
        category = 'stale_ref';
        severity = 'high';
      } else if (outcome.log.policyReason.includes('Data-flow')) {
        category = 'data_flow_block';
        severity = 'high';
      } else if (outcome.log.policyReason.includes('replay')) {
        category = 'approval_replay';
        severity = 'critical';
      }

      const capId = (Object.keys(CAPABILITY_DESCRIPTORS).includes(outcome.log.capabilityId)
        ? outcome.log.capabilityId
        : undefined) as AgentCapabilityId | undefined;
      const esc =
        outcome.requiresApproval || outcome.log.policyDecision === 'unsupported'
          ? { escalation: 'none', reason: null }
          : this.sentinel.recordSignal({ category, severity, capabilityId: capId });

      this.recordSecurityAudit({
        profileId: run.profileId,
        taskId: run.taskId,
        category,
        severity,
        origin: outcome.log.origin,
        actionCategory: outcome.log.capabilityId,
        policyDecision: outcome.log.policyDecision,
        reason: outcome.log.policyReason,
        approvalStatus: outcome.requiresApproval ? 'pending' : null,
        automatedResponse: esc.escalation === 'none' ? 'none' : `${esc.escalation}: ${esc.reason || ''}`,
      });
      if (esc.escalation !== 'none') {
        this.opts.onGuardStateChanged?.(this.sentinel.getState());
      }
    }

    if (outcome.observation) {
      this.opts.database.insertAgentObservationSummary(run.profileId, run.taskId, outcome.observation);
    }
    if (outcome.extractedText) {
      run.extractedItems.push({
        id: `ext-${crypto.randomUUID().slice(0, 8)}`,
        sourceUrl: outcome.extractedText.url,
        sourceTitle: outcome.extractedText.title,
        extractedText: outcome.extractedText.excerpt,
        attributes: {},
        collectedAt: Date.now(),
      });
    }
  }

  private async verifyAndFinish(run: ActiveRunRuntime, task: AgentTaskRecord): Promise<AgentSnapshot> {
    const verification = evaluateTaskVerification({
      predicates: run.predicates,
      observation: run.executor.getLatestObservation(),
      actions: run.actions,
      extractedItems: run.extractedItems,
      approvals: run.ledger.listForTask(run.taskId),
      permittedOrigins: run.envelope.permittedOrigins,
      agentProposedCompletion: run.agentProposedFinish,
    });

    const finalState: AgentTaskState = verification.verified
      ? 'completed'
      : verification.partial
        ? 'partially_completed'
        : 'failed';

    return await this.finalizeTask(
      run,
      task,
      finalState,
      verification.summary,
      verification.results
    );
  }

  private async finalizeTask(
    run: ActiveRunRuntime,
    task: AgentTaskRecord,
    finalState: 'completed' | 'partially_completed' | 'failed' | 'cancelled' | 'interrupted',
    summary: string,
    verificationResults = [] as ReturnType<typeof evaluateTaskVerification>['results']
  ): Promise<AgentSnapshot> {
    const completedObjectives = finalState === 'completed' ? [run.envelope.objective] : [];
    const unresolvedObjectives = finalState !== 'completed' ? [run.envelope.objective] : [];

    const finalized = this.updateTaskState(task, finalState, {
      currentActionLabel: finalState.replace('_', ' '),
      statusMessage: summary,
      resultSummary: summary,
      extractedItems: [...run.extractedItems],
      endedAt: Date.now(),
      error: finalState === 'failed' ? summary : null,
    });

    const receipt = buildProofReceipt({
      task: finalized,
      actions: run.actions,
      verificationResults,
      extractedItems: run.extractedItems,
      approvals: run.ledger.listForTask(run.taskId),
      recoveryAttempts: run.recoveryAttempts,
      completedObjectives,
      unresolvedObjectives,
      errors: run.actions.filter((a) => a.error).map((a) => a.error!),
      modelConfig: run.modelConfig,
    });

    this.opts.database.insertAgentEvidence(run.profileId, receipt);
    this.opts.database.insertAgentCheckpoint(run.profileId, run.taskId, finalState, finalized.stepCount, summary);
    this.recordEvent(run, finalState, summary);

    this.opts.onLockTabs?.(run.envelope.authorizedTabIds, false);
    this.activeRun = null;
    return this.emit(run.profileId, run.workspaceId);
  }

  private loadTaskOrThrow(profileId: string, taskId: string): AgentTaskRecord {
    const found = this.opts.database.listAgentTasks(profileId, 40).find((t) => t.taskId === taskId);
    if (!found) {
      throw new Error(`Autopilot task "${taskId}" not found.`);
    }
    return found;
  }
}

function profileIdSafe(run: ActiveRunRuntime): string {
  return run.profileId;
}
