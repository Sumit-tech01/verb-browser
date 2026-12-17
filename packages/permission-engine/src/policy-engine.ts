import type {
  AgentAuthorizationEnvelope,
  AgentCapabilityId,
  AgentObservedElement,
  AgentPolicyDecision,
  AgentToolName,
  AgentToolRiskClass,
  DataProvenanceSource,
  SiteAiPolicyRule,
} from '@verb/shared-types';
import {
  computeApprovalPayloadSha256,
  formatActionPreviewSummary,
  type SingleUseApprovalLedger,
} from './approvals.js';
import {
  checkGranularCapability,
  resolveToolGranularCapability,
} from './capability-registry.js';
import { evaluateDataFlowTransfer } from './data-flow-policy.js';
import { validateEnvelopeBounds } from './envelope.js';
import { evaluateSiteTrustRule, validateAgentUrlAndOrigin } from './origin-policy.js';
import { isConsequentialControlRecord, isSensitiveFieldRecord } from './sensitivity.js';

export interface PolicyEvaluationContext {
  envelope: AgentAuthorizationEnvelope;
  isPrivateWindow: boolean;
  activeProfileId: string;
  activeTabId: string | null;
  currentOrigin: string | null;
  currentEpoch: number;
  currentObservationGen: number;
  tabVisibleInLayout: boolean;
  stepCount: number;
  observedElements: Map<string, AgentObservedElement>;
  approvalLedger: SingleUseApprovalLedger;
  allowApprovalGatedActions?: boolean;
  isControlledFixtureOrigin?: boolean;
  safeMode?: boolean;
  lockdownActive?: boolean;
  revokedCapabilities?: Iterable<AgentCapabilityId>;
  sitePolicies?: SiteAiPolicyRule[];
  isAccountPage?: boolean;
  proposalProvenance?: DataProvenanceSource;
}

export interface RawToolProposal {
  tool: string;
  args?: Record<string, unknown>;
}

const TOOL_CAPABILITIES: Record<AgentToolName, { capabilityId: string; riskClass: AgentToolRiskClass }> = {
  observePage: { capabilityId: 'browser.observe', riskClass: 'low_read_only' },
  listTabs: { capabilityId: 'browser.tabs.read', riskClass: 'low_read_only' },
  extractText: { capabilityId: 'browser.extract.text', riskClass: 'low_read_only' },
  extractLinks: { capabilityId: 'browser.extract.links', riskClass: 'low_read_only' },
  waitForCondition: { capabilityId: 'browser.wait', riskClass: 'low_read_only' },
  verifyCondition: { capabilityId: 'browser.verify', riskClass: 'low_read_only' },
  navigate: { capabilityId: 'browser.navigate', riskClass: 'medium_navigation_or_ui' },
  search: { capabilityId: 'browser.search', riskClass: 'medium_navigation_or_ui' },
  openTab: { capabilityId: 'browser.tabs.open', riskClass: 'medium_navigation_or_ui' },
  closeTab: { capabilityId: 'browser.tabs.close', riskClass: 'medium_navigation_or_ui' },
  switchTab: { capabilityId: 'browser.tabs.switch', riskClass: 'medium_navigation_or_ui' },
  scrollPage: { capabilityId: 'browser.scroll', riskClass: 'medium_navigation_or_ui' },
  clickElement: { capabilityId: 'browser.interact.click', riskClass: 'critical_consequential' },
  typeText: { capabilityId: 'browser.interact.type', riskClass: 'high_form_entry' },
  requestApproval: { capabilityId: 'agent.request_approval', riskClass: 'critical_consequential' },
  finishTask: { capabilityId: 'agent.finish', riskClass: 'low_read_only' },
  cancelTask: { capabilityId: 'agent.cancel', riskClass: 'low_read_only' },
};

const KNOWN_TOOLS = new Set<string>(Object.keys(TOOL_CAPABILITIES));

function deny(
  reason: string,
  capabilityId = 'unknown',
  riskClass: AgentToolRiskClass = 'critical_consequential'
): AgentPolicyDecision {
  return {
    decision: 'deny',
    allowed: false,
    reason,
    capabilityId,
    riskClass,
    requiresSingleUseApproval: false,
  };
}

export function evaluateAgentToolPolicy(
  proposal: RawToolProposal,
  ctx: PolicyEvaluationContext
): AgentPolicyDecision {
  if (ctx.isPrivateWindow) {
    return deny('Verb Autopilot execution is disabled in Private Windows.');
  }

  if (ctx.safeMode) {
    return deny('Safe Mode is active: autonomous browser actions and AI execution are disabled.', 'safe_mode');
  }

  if (ctx.lockdownActive) {
    return deny('Verb Lockdown is active: all agent execution is halted until cleared by user.', 'lockdown');
  }

  if (ctx.envelope.profileId !== ctx.activeProfileId) {
    return deny('Cross-profile Autopilot tool invocation blocked.');
  }

  if (!proposal || typeof proposal.tool !== 'string' || !KNOWN_TOOLS.has(proposal.tool)) {
    return deny(`Unknown or unsupported tool "${String(proposal?.tool)}".`);
  }

  const toolName = proposal.tool as AgentToolName;
  const meta = TOOL_CAPABILITIES[toolName];
  const args = proposal.args ?? {};

  if (toolName === 'cancelTask') {
    return {
      decision: 'allow',
      allowed: true,
      reason: 'User or agent cancellation permitted unconditionally.',
      capabilityId: meta.capabilityId,
      riskClass: meta.riskClass,
      requiresSingleUseApproval: false,
    };
  }

  // Enforce Verb Trust per-site AI rules + granular capability revocations
  const mergedRevoked = new Set<string>([
    ...(ctx.envelope.revokedCapabilities ?? []),
    ...(ctx.revokedCapabilities ?? []),
  ]);
  const granularCap = resolveToolGranularCapability(toolName, {
    isAccountContext: ctx.isAccountPage,
  });
  const capCheck = checkGranularCapability({
    capabilityId: granularCap,
    revokedCapabilities: mergedRevoked,
  });
  if (!capCheck.granted) {
    return deny(capCheck.reason || `Capability ${granularCap} revoked.`, granularCap, meta.riskClass);
  }

  // scrollPage is read-only: do not classify it as an interactive mutation under Verb Trust read_only rules.
  const siteActionKind: 'read_public' | 'read_account' | 'interact' | 'form_prep' =
    toolName === 'typeText'
      ? 'form_prep'
      : toolName === 'clickElement'
        ? 'interact'
        : ctx.isAccountPage
          ? 'read_account'
          : 'read_public';
  const siteCheck = evaluateSiteTrustRule(ctx.currentOrigin, siteActionKind, ctx.sitePolicies);
  if (!siteCheck.allowed) {
    return deny(siteCheck.reason || 'Blocked by Verb Trust site policy.', granularCap, meta.riskClass);
  }

  const bounds = validateEnvelopeBounds(ctx.envelope, ctx.stepCount);
  if (!bounds.ok) {
    return deny(bounds.reason || 'Task envelope boundary exceeded.', meta.capabilityId, meta.riskClass);
  }

  if (!ctx.envelope.permittedTools.includes(toolName)) {
    return deny(
      `Tool "${toolName}" is not permitted in this task's authorization envelope.`,
      meta.capabilityId,
      meta.riskClass
    );
  }

  if (toolName === 'finishTask') {
    return {
      decision: 'allow',
      allowed: true,
      reason: 'Agent proposed task completion (final outcome remains subject to Verb Verify).',
      capabilityId: meta.capabilityId,
      riskClass: meta.riskClass,
      requiresSingleUseApproval: false,
    };
  }

  if (toolName === 'navigate' || toolName === 'openTab') {
    const rawUrl = String(args.url || '');
    const originCheck = validateAgentUrlAndOrigin(rawUrl, ctx.envelope.permittedOrigins);
    if (!originCheck.ok || !originCheck.origin || !originCheck.canonicalUrl) {
      return deny(
        originCheck.reason || `Disallowed URL for ${toolName}: "${rawUrl}"`,
        granularCap,
        meta.riskClass
      );
    }
    const flowCheck = evaluateDataFlowTransfer({
      sourceProvenance: ctx.proposalProvenance ?? 'user_instruction',
      sourceOrigin: ctx.currentOrigin,
      destinationOrigin: originCheck.origin,
      channel: 'navigate',
      payloadText: originCheck.canonicalUrl,
      permittedOrigins: ctx.envelope.permittedOrigins,
    });
    if (!flowCheck.allowed) {
      return deny(flowCheck.reason, 'data_flow_block', 'critical_consequential');
    }
    const destSiteCheck = evaluateSiteTrustRule(originCheck.origin, 'read_public', ctx.sitePolicies);
    if (!destSiteCheck.allowed) {
      return deny(destSiteCheck.reason || 'Destination blocked by Verb Trust site policy.', granularCap, meta.riskClass);
    }
    return {
      decision: 'allow',
      allowed: true,
      reason: `Navigation within permitted canonical origin (${originCheck.origin}).`,
      capabilityId: granularCap,
      riskClass: meta.riskClass,
      requiresSingleUseApproval: false,
      targetOrigin: originCheck.origin,
    };
  }

  if (toolName === 'search') {
    const q = String(args.query || '').trim();
    if (!q || q.length > 300) {
      return deny('Search query must be 1..300 characters.', meta.capabilityId, meta.riskClass);
    }
    return {
      decision: 'allow',
      allowed: true,
      reason: 'Permitted search query.',
      capabilityId: meta.capabilityId,
      riskClass: meta.riskClass,
      requiresSingleUseApproval: false,
    };
  }

  if (toolName === 'switchTab' || toolName === 'closeTab') {
    const targetTabId = String(args.tabId || '');
    if (!targetTabId) {
      return deny(`${toolName} requires tabId.`, meta.capabilityId, meta.riskClass);
    }
    if (
      ctx.envelope.authorizedTabIds.length > 0 &&
      !ctx.envelope.authorizedTabIds.includes(targetTabId)
    ) {
      return deny(
        `Tab "${targetTabId}" is outside authorized task tabs.`,
        meta.capabilityId,
        meta.riskClass
      );
    }
    return {
      decision: 'allow',
      allowed: true,
      reason: `Permitted tab management (${toolName}).`,
      capabilityId: meta.capabilityId,
      riskClass: meta.riskClass,
      requiresSingleUseApproval: false,
    };
  }

  if (
    toolName === 'observePage' ||
    toolName === 'listTabs' ||
    toolName === 'extractText' ||
    toolName === 'extractLinks' ||
    toolName === 'waitForCondition' ||
    toolName === 'verifyCondition'
  ) {
    if (
      ctx.currentOrigin &&
      ctx.envelope.permittedOrigins.length > 0 &&
      !ctx.envelope.permittedOrigins.includes(ctx.currentOrigin) &&
      toolName !== 'listTabs'
    ) {
      return deny(
        `Current origin "${ctx.currentOrigin}" is outside permitted origins.`,
        meta.capabilityId,
        meta.riskClass
      );
    }
    return {
      decision: 'allow',
      allowed: true,
      reason: `Read-only observation/verification permitted.`,
      capabilityId: meta.capabilityId,
      riskClass: meta.riskClass,
      requiresSingleUseApproval: false,
    };
  }

  // Visible-tab requirement for interactive UI actions (clickElement, typeText, scrollPage)
  if (!ctx.tabVisibleInLayout) {
    return {
      decision: 'require_manual_takeover',
      allowed: false,
      reason:
        'Target tab is hidden or minimized. Make the tab visible before interactive agent actions.',
      capabilityId: meta.capabilityId,
      riskClass: meta.riskClass,
      requiresSingleUseApproval: false,
    };
  }

  if (toolName === 'scrollPage') {
    if (
      ctx.currentOrigin &&
      ctx.envelope.permittedOrigins.length > 0 &&
      !ctx.envelope.permittedOrigins.includes(ctx.currentOrigin)
    ) {
      return deny(
        `Origin "${ctx.currentOrigin}" is outside permitted task origins.`,
        meta.capabilityId,
        meta.riskClass
      );
    }
    return {
      decision: 'allow',
      allowed: true,
      reason: 'Visible-tab scroll permitted.',
      capabilityId: meta.capabilityId,
      riskClass: meta.riskClass,
      requiresSingleUseApproval: false,
    };
  }

  if (toolName === 'clickElement' || toolName === 'typeText') {
    const refId = String(args.refId || '').trim();
    if (!refId) {
      return deny(`${toolName} requires valid refId.`, meta.capabilityId, meta.riskClass);
    }
    const element = ctx.observedElements.get(refId);
    if (!element) {
      return deny(`Unknown or un-observed element reference "${refId}".`, meta.capabilityId, meta.riskClass);
    }
    if (element.profileId !== ctx.activeProfileId) {
      return deny('Element reference belongs to another profile.', meta.capabilityId, meta.riskClass);
    }
    if (element.tabId !== ctx.activeTabId) {
      return deny('Element reference belongs to an inactive tab.', meta.capabilityId, meta.riskClass);
    }
    if (element.navigationEpoch !== ctx.currentEpoch) {
      return deny(
        `Stale element reference "${refId}" (epoch ${element.navigationEpoch} !== ${ctx.currentEpoch}). Re-observe page.`,
        meta.capabilityId,
        meta.riskClass
      );
    }
    if (element.observationGen !== ctx.currentObservationGen) {
      return deny(
        `Outdated observation generation for "${refId}". Re-observe page.`,
        meta.capabilityId,
        meta.riskClass
      );
    }
    if (
      ctx.envelope.permittedOrigins.length > 0 &&
      !ctx.envelope.permittedOrigins.includes(element.origin)
    ) {
      return deny(
        `Element origin "${element.origin}" is outside task scope.`,
        meta.capabilityId,
        meta.riskClass
      );
    }

    if (isSensitiveFieldRecord(element)) {
      return {
        decision: 'require_manual_takeover',
        allowed: false,
        reason: `Sensitive credential/OTP/payment field "${element.name || element.inputType || refId}" stays under direct user control.`,
        capabilityId: meta.capabilityId,
        riskClass: 'critical_consequential',
        requiresSingleUseApproval: false,
      };
    }

    if (toolName === 'typeText') {
      const text = args.text;
      if (typeof text !== 'string' || text.length > 2000) {
        return deny('typeText requires string text (<= 2000 chars).', meta.capabilityId, meta.riskClass);
      }
      return {
        decision: 'allow',
        allowed: true,
        reason: `Non-sensitive form preparation on "${element.name || refId}".`,
        capabilityId: meta.capabilityId,
        riskClass: 'high_form_entry',
        requiresSingleUseApproval: false,
        targetOrigin: element.origin,
      };
    }

    // clickElement: distinguish clearly non-consequential vs consequential/ambiguous
    const isFileUpload = (element.inputType || '').toLowerCase() === 'file';
    const isConsequential =
      isFileUpload || element.consequentialHint || isConsequentialControlRecord(element);

    const clickGranularCap = resolveToolGranularCapability('clickElement', {
      isConsequentialClick: isConsequential,
      isFileInput: isFileUpload,
    });
    const clickCapCheck = checkGranularCapability({
      capabilityId: clickGranularCap,
      revokedCapabilities: mergedRevoked,
    });
    if (!clickCapCheck.granted) {
      return deny(clickCapCheck.reason || `Capability ${clickGranularCap} revoked.`, clickGranularCap, 'critical_consequential');
    }

    if (isConsequential) {
      const actionType = isFileUpload ? 'file_upload' : 'click_consequential';
      const targetIdentity = `${refId}:${element.role}:${element.name}`;
      const exactPayload = { refId, role: element.role, name: element.name };
      const payloadSha256 = computeApprovalPayloadSha256({
        taskId: ctx.envelope.taskId,
        actionType,
        destinationOrigin: element.origin,
        targetIdentity,
        exactPayload,
        navigationEpoch: element.navigationEpoch,
        observationGen: element.observationGen,
      });
      const actionPreviewSummary = formatActionPreviewSummary({
        actionType,
        destinationOrigin: element.origin,
        targetIdentity,
        exactPayload,
      });

      // Phase 6 rule: Real external consequential actions remain disabled by default; controlled localhost fixtures verify single-use approval binding.
      const isLoopbackFixture =
        ctx.isControlledFixtureOrigin ||
        /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(element.origin);

      if (!isLoopbackFixture && !ctx.allowApprovalGatedActions) {
        return {
          decision: 'unsupported',
          allowed: false,
          reason: `Consequential external action "${element.name || refId}" on ${element.origin} stays restricted in Phase 6 until authorized in future release policy. Use Manual Takeover to perform it yourself.`,
          capabilityId: clickGranularCap,
          riskClass: 'critical_consequential',
          requiresSingleUseApproval: true,
          approvalActionType: actionType,
          targetOrigin: element.origin,
          targetIdentity,
          payloadSha256,
          actionPreviewSummary,
          observationGen: element.observationGen,
        };
      }

      const consumed = ctx.approvalLedger.consumeApprovedAction({
        taskId: ctx.envelope.taskId,
        profileId: ctx.activeProfileId,
        actionType,
        destinationOrigin: element.origin,
        targetIdentity,
        exactPayload,
        navigationEpoch: element.navigationEpoch,
        observationGen: element.observationGen,
      });

      if (!consumed.valid) {
        return {
          decision: 'require_approval',
          allowed: false,
          reason: consumed.anomalyCategory
            ? consumed.reason || `Approval validation failed (${consumed.anomalyCategory}).`
            : `Consequential control "${element.name || refId}" requires bound human approval before execution.`,
          capabilityId: clickGranularCap,
          riskClass: 'critical_consequential',
          requiresSingleUseApproval: true,
          approvalActionType: actionType,
          targetOrigin: element.origin,
          targetIdentity,
          payloadSha256,
          actionPreviewSummary,
          observationGen: element.observationGen,
        };
      }

      return {
        decision: 'allow',
        allowed: true,
        reason: `Single-use approval (${consumed.approval?.approvalId}) verified & consumed for "${element.name}".`,
        capabilityId: clickGranularCap,
        riskClass: 'critical_consequential',
        requiresSingleUseApproval: true,
        approvalActionType: actionType,
        targetOrigin: element.origin,
        targetIdentity,
        payloadSha256,
        actionPreviewSummary,
        observationGen: element.observationGen,
      };
    }

    return {
      decision: 'allow',
      allowed: true,
      reason: `Non-consequential UI click on "${element.name || refId}".`,
      capabilityId: meta.capabilityId,
      riskClass: 'medium_navigation_or_ui',
      requiresSingleUseApproval: false,
      targetOrigin: element.origin,
    };
  }

  if (toolName === 'requestApproval') {
    return {
      decision: 'require_approval',
      allowed: false,
      reason: String(args.reason || 'Explicit human confirmation requested.'),
      capabilityId: meta.capabilityId,
      riskClass: 'critical_consequential',
      requiresSingleUseApproval: true,
      targetOrigin: ctx.currentOrigin ?? undefined,
    };
  }

  return deny('Unhandled policy path.', meta.capabilityId, meta.riskClass);
}
