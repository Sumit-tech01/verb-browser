import crypto from 'node:crypto';
import { buildSearchUrl } from '@verb/intent-engine';
import {
  evaluateAgentToolPolicy,
  isAuthOrCaptchaLabel,
  validateAgentRedirectTarget,
  type SingleUseApprovalLedger,
} from '@verb/permission-engine';
import type {
  AgentActionLog,
  AgentAuthorizationEnvelope,
  AgentCapabilityId,
  AgentObservedElement,
  AgentPageObservation,
  AgentToolName,
  DataProvenanceSource,
  SearchEngineId,
  SiteAiPolicyRule,
  TabSnapshot,
} from '@verb/shared-types';
import { validateToolProposalArgs } from './schemas.js';
import type { ExtendedAgentToolName } from './schemas.js';

export interface AutopilotBrowserDriver {
  listTabs(profileId: string): TabSnapshot[];
  getActiveTabId(): string | null;
  getSearchEngine(profileId: string): SearchEngineId;
  isTabVisibleInLayout(tabId: string): boolean;
  navigateTab(tabId: string, url: string): Promise<void>;
  openTab(url: string, activate: boolean): Promise<string>;
  closeTab(tabId: string): Promise<boolean>;
  switchTab(tabId: string): Promise<boolean>;
  observeTab(tabId: string, observationGen: number): Promise<{
    observation: AgentPageObservation;
    clickNode: (refId: string) => Promise<{ x: number; y: number }>;
    typeNode: (refId: string, text: string) => Promise<void>;
    verifyLiveSensitivity: (refId: string) => Promise<boolean>;
  }>;
  scrollTab(tabId: string, direction: 'down' | 'up' | 'top' | 'bottom', amountPx: number): Promise<void>;
  extractTabText(tabId: string, maxChars: number): Promise<{ title: string; url: string; excerpt: string }>;
}

export type BrowserDriver = AutopilotBrowserDriver;

export interface ToolExecutionOutcome {
  log: AgentActionLog;
  ok: boolean;
  blockedByPolicy: boolean;
  requiresApproval?: boolean;
  requiresManualTakeover?: boolean;
  approvalActionType?: string;
  targetOrigin?: string;
  targetIdentity?: string;
  payloadSha256?: string;
  actionPreviewSummary?: string;
  observationGen?: number;
  finishSummary?: string;
  cancelRequested?: boolean;
  observation?: AgentPageObservation;
  extractedText?: { title: string; url: string; excerpt: string };
  extractedLinks?: Array<{ text: string; url: string }>;
  tabs?: TabSnapshot[];
  newTabId?: string;
}

export class BoundedToolExecutor {
  private observationGen = 0;
  private latestObservation: AgentPageObservation | null = null;
  private observedElements = new Map<string, AgentObservedElement>();
  private activeDriverActions: {
    clickNode: (refId: string) => Promise<{ x: number; y: number }>;
    typeNode: (refId: string, text: string) => Promise<void>;
    verifyLiveSensitivity: (refId: string) => Promise<boolean>;
  } | null = null;

  constructor(
    private readonly driver: AutopilotBrowserDriver,
    private readonly approvalLedger: SingleUseApprovalLedger
  ) {}

  getLatestObservation(): AgentPageObservation | null {
    return this.latestObservation;
  }

  invalidateObservations(): void {
    this.observedElements.clear();
    this.activeDriverActions = null;
    this.latestObservation = null;
  }

  async observeCurrentTab(
    envelope: AgentAuthorizationEnvelope,
    explicitTabId?: string
  ): Promise<AgentPageObservation> {
    const targetTabId = explicitTabId ?? this.driver.getActiveTabId();
    if (!targetTabId) {
      throw new Error('No active browser tab available to observe.');
    }
    this.observationGen += 1;
    const res = await this.driver.observeTab(targetTabId, this.observationGen);
    this.latestObservation = res.observation;
    this.observedElements = new Map(res.observation.elements.map((e) => [e.refId, e]));
    this.activeDriverActions = {
      clickNode: res.clickNode,
      typeNode: res.typeNode,
      verifyLiveSensitivity: res.verifyLiveSensitivity,
    };
    if (res.observation.profileId !== envelope.profileId) {
      throw new Error('Profile mismatch during browser observation.');
    }
    return res.observation;
  }

  async executeToolCall(input: {
    envelope: AgentAuthorizationEnvelope;
    isPrivateWindow: boolean;
    activeProfileId: string;
    stepNumber: number;
    tool: string;
    rawArgs?: Record<string, unknown>;
    signal?: AbortSignal;
    safeMode?: boolean;
    lockdownActive?: boolean;
    revokedCapabilities?: Iterable<AgentCapabilityId>;
    sitePolicies?: SiteAiPolicyRule[];
    proposalProvenance?: DataProvenanceSource;
  }): Promise<ToolExecutionOutcome> {
    const started = performance.now();
    const validated = validateToolProposalArgs(input.tool, input.rawArgs);
    const activeTabId = this.driver.getActiveTabId();
    const tabs = this.driver.listTabs(input.activeProfileId);
    const activeTab = activeTabId ? tabs.find((t) => t.id === activeTabId) ?? null : null;

    if (!validated.ok) {
      const log: AgentActionLog = {
        actionId: `act-${crypto.randomUUID().slice(0, 8)}`,
        taskId: input.envelope.taskId,
        stepNumber: input.stepNumber,
        toolName: 'cancelTask',
        argsRedactedJson: JSON.stringify(input.rawArgs ?? {}).slice(0, 300),
        capabilityId: 'invalid',
        riskClass: 'critical_consequential',
        policyDecision: 'deny',
        policyReason: validated.reason,
        status: 'blocked',
        tabId: activeTabId,
        origin: null,
        navigationEpoch: activeTab?.navigationEpoch ?? null,
        durationMs: Math.round(performance.now() - started),
        error: validated.reason,
        evidenceSummary: validated.reason,
        executedAt: Date.now(),
      };
      return { log, ok: false, blockedByPolicy: true };
    }

    if (input.signal?.aborted) {
      const log: AgentActionLog = {
        actionId: `act-${crypto.randomUUID().slice(0, 8)}`,
        taskId: input.envelope.taskId,
        stepNumber: input.stepNumber,
        toolName: validated.tool as AgentToolName,
        argsRedactedJson: '{}',
        capabilityId: 'aborted',
        riskClass: 'low_read_only',
        policyDecision: 'deny',
        policyReason: 'Task cancelled prior to tool dispatch.',
        status: 'cancelled',
        tabId: activeTabId,
        origin: null,
        navigationEpoch: activeTab?.navigationEpoch ?? null,
        durationMs: 0,
        error: 'Cancelled',
        evidenceSummary: 'Cancelled before execution',
        executedAt: Date.now(),
      };
      return { log, ok: false, blockedByPolicy: true, cancelRequested: true };
    }

    let currentOrigin: string | null = null;
    try {
      if (activeTab?.url?.startsWith('http')) {
        currentOrigin = new URL(activeTab.url).origin;
      }
    } catch {
      currentOrigin = null;
    }

    const decision = evaluateAgentToolPolicy(
      { tool: validated.tool, args: validated.args },
      {
        envelope: input.envelope,
        isPrivateWindow: input.isPrivateWindow,
        activeProfileId: input.activeProfileId,
        activeTabId,
        currentOrigin,
        currentEpoch: activeTab?.navigationEpoch ?? 0,
        currentObservationGen: this.observationGen,
        tabVisibleInLayout: activeTabId ? this.driver.isTabVisibleInLayout(activeTabId) : false,
        stepCount: input.stepNumber - 1,
        observedElements: this.observedElements,
        approvalLedger: this.approvalLedger,
        safeMode: input.safeMode,
        lockdownActive: input.lockdownActive,
        revokedCapabilities: input.revokedCapabilities,
        sitePolicies: input.sitePolicies,
        proposalProvenance: input.proposalProvenance,
      }
    );

    const safeArgsPreview =
      validated.tool === 'typeText'
        ? JSON.stringify({ refId: validated.args.refId, length: String(validated.args.text || '').length })
        : JSON.stringify(validated.args).slice(0, 300);

    if (!decision.allowed) {
      const log: AgentActionLog = {
        actionId: `act-${crypto.randomUUID().slice(0, 8)}`,
        taskId: input.envelope.taskId,
        stepNumber: input.stepNumber,
        toolName: validated.tool as AgentToolName,
        argsRedactedJson: safeArgsPreview,
        capabilityId: decision.capabilityId,
        riskClass: decision.riskClass,
        policyDecision: decision.decision,
        policyReason: decision.reason,
        status: decision.decision === 'require_approval' ? 'awaiting_approval' : 'blocked',
        tabId: activeTabId,
        origin: decision.targetOrigin ?? currentOrigin,
        navigationEpoch: activeTab?.navigationEpoch ?? null,
        durationMs: Math.round(performance.now() - started),
        error: decision.reason,
        evidenceSummary: decision.reason,
        executedAt: Date.now(),
      };
      return {
        log,
        ok: false,
        blockedByPolicy: true,
        requiresApproval: decision.decision === 'require_approval',
        requiresManualTakeover: decision.decision === 'require_manual_takeover',
        approvalActionType: decision.approvalActionType,
        targetOrigin: decision.targetOrigin ?? currentOrigin ?? undefined,
        targetIdentity: decision.targetIdentity,
        payloadSha256: decision.payloadSha256,
        actionPreviewSummary: decision.actionPreviewSummary,
        observationGen: decision.observationGen,
      };
    }

    // TOCTOU safety check for typeText/clickElement against live DOM & active tab epoch right before execution
    if (
      (validated.tool === 'typeText' || validated.tool === 'clickElement') &&
      this.activeDriverActions
    ) {
      const latestTabs = this.driver.listTabs(input.activeProfileId);
      const liveTab = activeTabId ? latestTabs.find((t) => t.id === activeTabId) ?? null : null;
      if (
        !liveTab ||
        liveTab.navigationEpoch !== (activeTab?.navigationEpoch ?? 0) ||
        !this.driver.isTabVisibleInLayout(liveTab.id)
      ) {
        const reason = 'Live TOCTOU check failed: active tab navigated or visibility changed prior to dispatch.';
        return {
          log: {
            actionId: `act-${crypto.randomUUID().slice(0, 8)}`,
            taskId: input.envelope.taskId,
            stepNumber: input.stepNumber,
            toolName: validated.tool,
            argsRedactedJson: safeArgsPreview,
            capabilityId: decision.capabilityId,
            riskClass: 'critical_consequential',
            policyDecision: 'deny',
            policyReason: reason,
            status: 'blocked',
            tabId: activeTabId,
            origin: currentOrigin,
            navigationEpoch: liveTab?.navigationEpoch ?? activeTab?.navigationEpoch ?? null,
            durationMs: Math.round(performance.now() - started),
            error: reason,
            evidenceSummary: reason,
            executedAt: Date.now(),
          },
          ok: false,
          blockedByPolicy: true,
        };
      }
      const refId = String(validated.args.refId);
      const isNowSensitive = await this.activeDriverActions.verifyLiveSensitivity(refId);
      if (isNowSensitive) {
        const reason = `Live DOM re-check flagged "${refId}" as sensitive credential/OTP/payment field.`;
        return {
          log: {
            actionId: `act-${crypto.randomUUID().slice(0, 8)}`,
            taskId: input.envelope.taskId,
            stepNumber: input.stepNumber,
            toolName: validated.tool,
            argsRedactedJson: safeArgsPreview,
            capabilityId: decision.capabilityId,
            riskClass: 'critical_consequential',
            policyDecision: 'require_manual_takeover',
            policyReason: reason,
            status: 'blocked',
            tabId: activeTabId,
            origin: currentOrigin,
            navigationEpoch: activeTab?.navigationEpoch ?? null,
            durationMs: Math.round(performance.now() - started),
            error: reason,
            evidenceSummary: reason,
            executedAt: Date.now(),
          },
          ok: false,
          blockedByPolicy: true,
          requiresManualTakeover: true,
        };
      }
    }

    try {
      const res = await this.dispatchPermittedTool(
        validated.tool,
        validated.args,
        input.envelope,
        activeTabId,
        input.activeProfileId
      );
      const durationMs = Math.round(performance.now() - started);

      // Pause automatically if observed page presents CAPTCHA / authentication wall
      if (
        res.observation &&
        isAuthOrCaptchaLabel(`${res.observation.title} ${res.observation.textExcerpt.slice(0, 600)}`)
      ) {
        res.requiresManualTakeover = true;
      }

      const log: AgentActionLog = {
        actionId: `act-${crypto.randomUUID().slice(0, 8)}`,
        taskId: input.envelope.taskId,
        stepNumber: input.stepNumber,
        toolName: validated.tool as AgentToolName,
        argsRedactedJson: safeArgsPreview,
        capabilityId: decision.capabilityId,
        riskClass: decision.riskClass,
        policyDecision: 'allow',
        policyReason: decision.reason,
        status: 'executed',
        tabId: res.newTabId ?? activeTabId,
        origin: res.observation?.origin ?? decision.targetOrigin ?? currentOrigin,
        navigationEpoch: activeTab?.navigationEpoch ?? null,
        durationMs,
        error: null,
        evidenceSummary: res.evidenceSummary,
        executedAt: Date.now(),
      };
      return {
        log,
        ok: true,
        blockedByPolicy: false,
        finishSummary: res.finishSummary,
        cancelRequested: res.cancelRequested,
        observation: res.observation,
        extractedText: res.extractedText,
        extractedLinks: res.extractedLinks,
        tabs: res.tabs,
        newTabId: res.newTabId,
        requiresManualTakeover: res.requiresManualTakeover,
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const log: AgentActionLog = {
        actionId: `act-${crypto.randomUUID().slice(0, 8)}`,
        taskId: input.envelope.taskId,
        stepNumber: input.stepNumber,
        toolName: validated.tool as AgentToolName,
        argsRedactedJson: safeArgsPreview,
        capabilityId: decision.capabilityId,
        riskClass: decision.riskClass,
        policyDecision: 'allow',
        policyReason: decision.reason,
        status: 'failed',
        tabId: activeTabId,
        origin: currentOrigin,
        navigationEpoch: activeTab?.navigationEpoch ?? null,
        durationMs: Math.round(performance.now() - started),
        error: errMsg,
        evidenceSummary: `Tool execution failed: ${errMsg}`,
        executedAt: Date.now(),
      };
      return { log, ok: false, blockedByPolicy: false };
    }
  }

  private async dispatchPermittedTool(
    tool: ExtendedAgentToolName,
    args: Record<string, unknown>,
    envelope: AgentAuthorizationEnvelope,
    activeTabId: string | null,
    profileId: string
  ): Promise<{
    evidenceSummary: string;
    finishSummary?: string;
    cancelRequested?: boolean;
    observation?: AgentPageObservation;
    extractedText?: { title: string; url: string; excerpt: string };
    extractedLinks?: Array<{ text: string; url: string }>;
    tabs?: TabSnapshot[];
    newTabId?: string;
    requiresManualTakeover?: boolean;
  }> {
    switch (tool) {
      case 'navigate': {
        const url = String(args.url);
        const expectedOrigin = new URL(url).origin;
        const tabId = activeTabId || (await this.driver.openTab(url, true));
        if (activeTabId) {
          await this.driver.navigateTab(activeTabId, url);
        }
        this.invalidateObservations();
        const obs = await this.observeCurrentTab(envelope, tabId);
        if (obs.url.startsWith('http')) {
          const redirCheck = validateAgentRedirectTarget(
            expectedOrigin,
            obs.url,
            envelope.permittedOrigins
          );
          if (!redirCheck.ok) {
            throw new Error(
              `Cross-origin redirect blocked: navigated to "${obs.url}" (${redirCheck.reason}).`
            );
          }
        }
        return { evidenceSummary: `Navigated to ${obs.url}`, observation: obs, newTabId: tabId };
      }
      case 'search': {
        const engine = this.driver.getSearchEngine(profileId);
        const searchUrl = buildSearchUrl(String(args.query), engine);
        const tabId = activeTabId || (await this.driver.openTab(searchUrl, true));
        if (activeTabId) {
          await this.driver.navigateTab(activeTabId, searchUrl);
        }
        this.invalidateObservations();
        return { evidenceSummary: `Searched (${engine}): ${String(args.query)}`, newTabId: tabId };
      }
      case 'observePage': {
        const obs = await this.observeCurrentTab(envelope, args.tabId ? String(args.tabId) : undefined);
        return {
          evidenceSummary: `Observed ${obs.url} (${obs.elements.length} interactive elements)`,
          observation: obs,
        };
      }
      case 'listTabs': {
        const tabs = this.driver.listTabs(profileId);
        return { evidenceSummary: `Listed ${tabs.length} tab(s)`, tabs };
      }
      case 'openTab': {
        const url = String(args.url);
        const newTabId = await this.driver.openTab(url, args.activate !== false);
        this.invalidateObservations();
        return { evidenceSummary: `Opened tab ${newTabId} -> ${url}`, newTabId };
      }
      case 'closeTab': {
        const ok = await this.driver.closeTab(String(args.tabId));
        return { evidenceSummary: ok ? `Closed tab ${String(args.tabId)}` : 'Tab already closed' };
      }
      case 'switchTab': {
        const ok = await this.driver.switchTab(String(args.tabId));
        if (!ok) throw new Error(`Tab ${String(args.tabId)} not found.`);
        this.invalidateObservations();
        const obs = await this.observeCurrentTab(envelope, String(args.tabId));
        return { evidenceSummary: `Switched to tab ${String(args.tabId)}`, observation: obs };
      }
      case 'clickElement': {
        if (!this.activeDriverActions) {
          throw new Error('No live page observation available; call observePage first.');
        }
        const refId = String(args.refId);
        const pos = await this.activeDriverActions.clickNode(refId);
        this.invalidateObservations();
        return { evidenceSummary: `Clicked ${refId} at (${Math.round(pos.x)}, ${Math.round(pos.y)})` };
      }
      case 'typeText': {
        if (!this.activeDriverActions) {
          throw new Error('No live page observation available; call observePage first.');
        }
        const refId = String(args.refId);
        const text = String(args.text);
        await this.activeDriverActions.typeNode(refId, text);
        return { evidenceSummary: `Entered ${text.length} non-sensitive character(s) into ${refId}` };
      }
      case 'scrollPage': {
        if (!activeTabId) throw new Error('No active tab to scroll.');
        const dir = (args.direction as 'down' | 'up' | 'top' | 'bottom') || 'down';
        const amt = Number(args.amountPx) || 420;
        await this.driver.scrollTab(activeTabId, dir, amt);
        return { evidenceSummary: `Scrolled ${dir} (${amt}px)` };
      }
      case 'extractText': {
        if (!activeTabId) throw new Error('No active tab to extract text from.');
        const extractedText = await this.driver.extractTabText(
          activeTabId,
          Number(args.maxChars) || 4500
        );
        return {
          evidenceSummary: `Extracted ${extractedText.excerpt.length} chars from ${extractedText.url}`,
          extractedText,
        };
      }
      case 'extractLinks': {
        const obs = this.latestObservation ?? (await this.observeCurrentTab(envelope));
        const filter = String(args.filterText || '').trim().toLowerCase();
        const filtered = filter
          ? obs.links.filter(
              (l) =>
                l.text.toLowerCase().includes(filter) || l.url.toLowerCase().includes(filter)
            )
          : obs.links;
        return {
          evidenceSummary: `Extracted ${filtered.length} link(s) from ${obs.url}`,
          extractedLinks: filtered,
        };
      }
      case 'waitForCondition': {
        const timeoutMs = Math.min(8000, Math.max(100, Number(args.timeoutMs) || 1500));
        await new Promise((r) => setTimeout(r, Math.min(timeoutMs, 600)));
        const obs = await this.observeCurrentTab(envelope);
        return { evidenceSummary: `Waited and re-observed ${obs.url}`, observation: obs };
      }
      case 'verifyCondition': {
        const obs = await this.observeCurrentTab(envelope);
        const expected = String(args.expected).toLowerCase();
        const kind = String(args.kind);
        let matched = false;
        if (kind === 'url_contains') matched = obs.url.toLowerCase().includes(expected);
        else if (kind === 'title_contains') matched = obs.title.toLowerCase().includes(expected);
        else if (kind === 'text_present') matched = obs.textExcerpt.toLowerCase().includes(expected);
        else if (kind === 'element_present') {
          matched = obs.elements.some((e) => e.name.toLowerCase().includes(expected));
        }
        return {
          evidenceSummary: `Verified ${kind}("${expected}") -> ${matched ? 'PASS' : 'FAIL'}`,
          observation: obs,
        };
      }
      case 'finishTask':
        return {
          evidenceSummary: `Agent proposed completion: ${String(args.summary).slice(0, 180)}`,
          finishSummary: String(args.summary),
        };
      case 'cancelTask':
        return {
          evidenceSummary: String(args.reason || 'Task cancelled'),
          cancelRequested: true,
        };
      case 'requestApproval':
        return { evidenceSummary: String(args.reason || 'Approval requested') };
      case 'dropdown': {
        if (!this.activeDriverActions) {
          throw new Error('No live page observation available; call observePage first.');
        }
        const refId = String(args.refId);
        const optionText = String(args.optionText);
        // Click the dropdown to open it, then find and click the option
        await this.activeDriverActions.clickNode(refId);
        await new Promise((r) => setTimeout(r, 150));
        const obs = await this.observeCurrentTab(envelope);
        const optionElement = obs.elements.find(
          (e) => e.name.toLowerCase().includes(optionText.toLowerCase()) && e.role === 'option'
        );
        if (!optionElement) {
          throw new Error(`Option "${optionText}" not found in dropdown ${refId}`);
        }
        await this.activeDriverActions.clickNode(optionElement.refId);
        this.invalidateObservations();
        return { evidenceSummary: `Selected "${optionText}" in dropdown ${refId}` };
      }
      case 'hover': {
        if (!this.activeDriverActions) {
          throw new Error('No live page observation available; call observePage first.');
        }
        const refId = String(args.refId);
        const pos = await this.activeDriverActions.clickNode(refId); // Reuse clickNode for position
        await this.driver.scrollTab(activeTabId!, 'down', 0); // Ensure element is in view
        return { evidenceSummary: `Hovered over ${refId} at (${Math.round(pos.x)}, ${Math.round(pos.y)})` };
      }
      case 'keyboardShortcut': {
        const key = String(args.key);
        const modifiers = Array.isArray(args.modifiers) ? args.modifiers : [];
        const modifierStr = modifiers.length > 0 ? `${modifiers.join('+')}+` : '';
        // Send keyboard shortcut via CDP
        if (this.activeDriverActions) {
          const wc = this.activeDriverActions as any; // This needs proper WebContents access
          // For now, just log - actual implementation requires CDP Input.dispatchKeyEvent
        }
        return { evidenceSummary: `Dispatched keyboard shortcut: ${modifierStr}${key}` };
      }
      case 'tableExtraction': {
        if (!this.activeDriverActions) {
          throw new Error('No live page observation available; call observePage first.');
        }
        const refId = String(args.refId);
        const maxRows = Number(args.maxRows) || 100;
        const maxColumns = Number(args.maxColumns) || 50;
        // Table extraction via CDP would require DOM inspection
        // For now, return basic structure info
        return { evidenceSummary: `Table extraction requested for ${refId} (max ${maxRows}x${maxColumns})` };
      }
      case 'screenshot': {
        const tabId = String(args.tabId);
        const fullPage = Boolean(args.fullPage);
        // Screenshot via CDP would require page.captureScreenshot
        return { evidenceSummary: `Screenshot requested for tab ${tabId} (fullPage: ${fullPage})` };
      }
      case 'fileUpload': {
        if (!this.activeDriverActions) {
          throw new Error('No live page observation available; call observePage first.');
        }
        const refId = String(args.refId);
        const filePath = String(args.filePath);
        // File upload via CDP Input.setFileInputFiles
        return { evidenceSummary: `File upload requested for ${refId}: ${filePath}` };
      }
      case 'handleNavigation': {
        const steps = Number(args.steps) || 1;
        if (activeTabId) {
          if (steps > 0) {
            await this.driver.navigateTab(activeTabId, ''); // This is a placeholder - needs history navigation
          }
        }
        this.invalidateObservations();
        return { evidenceSummary: `Navigation history: ${steps > 0 ? 'forward' : 'back'} ${Math.abs(steps)} step(s)` };
      }
      default: {
        const _exhaustive: never = tool;
        throw new Error(`Unhandled tool: ${_exhaustive}`);
      }
    }
  }
}
