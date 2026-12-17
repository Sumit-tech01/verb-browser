import { validateWebUrl } from '@verb/security';
import type {
  AgentAuthorizationEnvelope,
  AgentObservedElement,
  AgentPolicyDecision,
  AgentToolName,
  AgentToolRiskClass,
} from '@verb/shared-types';
import {
  computeApprovalPayloadSha256,
  type SingleUseApprovalLedger,
} from './approvals.js';
import { normalizeOrigin, validateEnvelopeBounds } from './envelope.js';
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
  allowApprovalGatedActions?: boolean; // Set true only on controlled fixtures in Phase 5; real external submissions blocked in Phase 5
  isControlledFixtureOrigin?: boolean;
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
    const check = validateWebUrl(rawUrl);
    if (!check.ok || !check.url || check.isInternalNewTab) {
      return deny(
        check.reason || `Disallowed URL for ${toolName}: "${rawUrl}"`,
        meta.capabilityId,
        meta.riskClass
      );
    }
    const destOrigin = normalizeOrigin(check.url);
    if (!destOrigin) {
      return deny('Target URL lacks valid http/https origin.', meta.capabilityId, meta.riskClass);
    }
    if (
      ctx.envelope.permittedOrigins.length > 0 &&
      !ctx.envelope.permittedOrigins.includes(destOrigin)
    ) {
      return deny(
        `Origin "${destOrigin}" is outside permitted task origins (${ctx.envelope.permittedOrigins.join(', ')}).`,
        meta.capabilityId,
        meta.riskClass
      );
    }
    return {
      decision: 'allow',
      allowed: true,
      reason: `Navigation within permitted origin (${destOrigin}).`,
      capabilityId: meta.capabilityId,
      riskClass: meta.riskClass,
      requiresSingleUseApproval: false,
      targetOrigin: destOrigin,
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
    const isConsequential =
      element.consequentialHint || isConsequentialControlRecord(element);

    if (isConsequential) {
      const actionType = 'click_consequential';
      const targetIdentity = `${refId}:${element.role}:${element.name}`;
      const exactPayload = { refId, role: element.role, name: element.name };
      const payloadSha256 = computeApprovalPayloadSha256({
        taskId: ctx.envelope.taskId,
        actionType,
        destinationOrigin: element.origin,
        targetIdentity,
        exactPayload,
        navigationEpoch: element.navigationEpoch,
      });

      // Phase 5 rule: Real external consequential actions remain disabled until Phase 6; controlled localhost fixtures allow single-use bound approval verification.
      const isLoopbackFixture =
        ctx.isControlledFixtureOrigin ||
        /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(element.origin);

      if (!isLoopbackFixture && !ctx.allowApprovalGatedActions) {
        return {
          decision: 'unsupported',
          allowed: false,
          reason: `Consequential external action "${element.name || refId}" on ${element.origin} is blocked in Phase 5 pending Phase 6 release hardening. Use Manual Takeover if you want to click it yourself.`,
          capabilityId: meta.capabilityId,
          riskClass: 'critical_consequential',
          requiresSingleUseApproval: true,
          approvalActionType: actionType,
          targetOrigin: element.origin,
          targetIdentity,
          payloadSha256,
        };
      }

      const consumed = ctx.approvalLedger.consumeApprovedAction({
        taskId: ctx.envelope.taskId,
        actionType,
        destinationOrigin: element.origin,
        targetIdentity,
        exactPayload,
        navigationEpoch: element.navigationEpoch,
      });

      if (!consumed.valid) {
        return {
          decision: 'require_approval',
          allowed: false,
          reason: `Consequential control "${element.name || refId}" requires bound human approval before execution.`,
          capabilityId: meta.capabilityId,
          riskClass: 'critical_consequential',
          requiresSingleUseApproval: true,
          approvalActionType: actionType,
          targetOrigin: element.origin,
          targetIdentity,
          payloadSha256,
        };
      }

      return {
        decision: 'allow',
        allowed: true,
        reason: `Single-use approval (${consumed.approval?.approvalId}) verified & consumed for "${element.name}".`,
        capabilityId: meta.capabilityId,
        riskClass: 'critical_consequential',
        requiresSingleUseApproval: true,
        approvalActionType: actionType,
        targetOrigin: element.origin,
        targetIdentity,
        payloadSha256,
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
