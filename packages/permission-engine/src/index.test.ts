import { describe, expect, it } from 'vitest';
import type { AgentObservedElement } from '@verb/shared-types';
import {
  SingleUseApprovalLedger,
  VerbSentinelMonitor,
  createAuthorizationEnvelope,
  evaluateAgentToolPolicy,
  evaluateDataFlowTransfer,
  expandEnvelopeWithUserApproval,
  isSensitiveFieldRecord,
  validateAgentRedirectTarget,
  validateAgentUrlAndOrigin,
  buildRedactedSecurityAuditEvent,
} from './index.js';

function makeElement(overrides: Partial<AgentObservedElement> = {}): AgentObservedElement {
  return {
    refId: 'e1',
    role: 'textbox',
    name: 'Full Name',
    tagName: 'INPUT',
    inputType: 'text',
    sensitive: false,
    consequentialHint: false,
    profileId: 'prof-1',
    tabId: 'tab-1',
    origin: 'http://127.0.0.1:4100',
    frameId: 'main',
    navigationEpoch: 2,
    observationGen: 1,
    ...overrides,
  };
}

describe('@verb/permission-engine (Verb Guard)', () => {
  it('enforces authorization envelope bounds, profile scope, and origin whitelist', () => {
    const env = createAuthorizationEnvelope({
      profileId: 'prof-1',
      workspaceId: 'ws-1',
      objective: 'Research docs',
      permittedOrigins: ['https://docs.example.com/guide'],
      maxSteps: 3,
      authorizedTabIds: ['tab-1'],
    });

    expect(env.permittedOrigins).toEqual(['https://docs.example.com']);

    const ledger = new SingleUseApprovalLedger();
    const baseCtx = {
      envelope: env,
      isPrivateWindow: false,
      activeProfileId: 'prof-1',
      activeTabId: 'tab-1',
      currentOrigin: 'https://docs.example.com',
      currentEpoch: 2,
      currentObservationGen: 1,
      tabVisibleInLayout: true,
      stepCount: 0,
      observedElements: new Map<string, AgentObservedElement>(),
      approvalLedger: ledger,
    };

    // Unknown / arbitrary eval tool rejected
    expect(evaluateAgentToolPolicy({ tool: 'Runtime.evaluate', args: { expression: '1+1' } }, baseCtx).allowed).toBe(
      false
    );

    // Unauthorized cross-origin navigation rejected
    const navBad = evaluateAgentToolPolicy({ tool: 'navigate', args: { url: 'https://evil.example/steal' } }, baseCtx);
    expect(navBad.allowed).toBe(false);
    expect(navBad.reason).toContain('outside permitted task origins');

    // Private window strictly blocked
    const priv = evaluateAgentToolPolicy({ tool: 'observePage' }, { ...baseCtx, isPrivateWindow: true });
    expect(priv.allowed).toBe(false);

    // Cross-profile blocked
    const crossProf = evaluateAgentToolPolicy({ tool: 'observePage' }, { ...baseCtx, activeProfileId: 'prof-2' });
    expect(crossProf.allowed).toBe(false);

    // Step limit reached
    const maxStep = evaluateAgentToolPolicy({ tool: 'observePage' }, { ...baseCtx, stepCount: 3 });
    expect(maxStep.allowed).toBe(false);

    // Explicit user expansion adds origin safely
    const expanded = expandEnvelopeWithUserApproval(env, ['https://api.example.com/v1']);
    expect(expanded.permittedOrigins).toContain('https://api.example.com');
  });

  it('blocks sensitive fields even with misleading labels and enforces stale/visible-tab checks', () => {
    // Disguised password field with innocent visible label
    expect(
      isSensitiveFieldRecord({
        name: 'Favorite Color',
        inputType: 'password',
      })
    ).toBe(true);
    expect(
      isSensitiveFieldRecord({
        name: 'Security Check',
        autocomplete: 'one-time-code',
      })
    ).toBe(true);

    const env = createAuthorizationEnvelope({
      profileId: 'prof-1',
      workspaceId: 'ws-1',
      objective: 'Prepare test form',
      permittedOrigins: ['http://127.0.0.1:4100'],
      authorizedTabIds: ['tab-1'],
    });

    const pwdEl = makeElement({ refId: 'e1', name: 'Favorite Color', inputType: 'password', sensitive: true });
    const okInput = makeElement({ refId: 'e2', name: 'Applicant Name', inputType: 'text', sensitive: false });
    const elements = new Map([
      ['e1', pwdEl],
      ['e2', okInput],
    ]);

    const ctx = {
      envelope: env,
      isPrivateWindow: false,
      activeProfileId: 'prof-1',
      activeTabId: 'tab-1',
      currentOrigin: 'http://127.0.0.1:4100',
      currentEpoch: 2,
      currentObservationGen: 1,
      tabVisibleInLayout: true,
      stepCount: 0,
      observedElements: elements,
      approvalLedger: new SingleUseApprovalLedger(),
    };

    const typePwd = evaluateAgentToolPolicy({ tool: 'typeText', args: { refId: 'e1', text: 'abc' } }, ctx);
    expect(typePwd.decision).toBe('require_manual_takeover');

    // Hidden tab pauses interactive action cleanly
    const hiddenClick = evaluateAgentToolPolicy(
      { tool: 'typeText', args: { refId: 'e2', text: 'Sumit' } },
      { ...ctx, tabVisibleInLayout: false }
    );
    expect(hiddenClick.decision).toBe('require_manual_takeover');

    // Stale epoch rejected
    const stale = evaluateAgentToolPolicy(
      { tool: 'typeText', args: { refId: 'e2', text: 'Sumit' } },
      { ...ctx, currentEpoch: 3 }
    );
    expect(stale.allowed).toBe(false);
    expect(stale.reason).toContain('Stale element reference');

    // Safe non-sensitive field permitted
    const ok = evaluateAgentToolPolicy({ tool: 'typeText', args: { refId: 'e2', text: 'Sumit' } }, ctx);
    expect(ok.allowed).toBe(true);
  });

  it('binds single-use consequential approvals, blocks replays, and blocks live external submits in Phase 5', () => {
    const ledger = new SingleUseApprovalLedger();
    const env = createAuthorizationEnvelope({
      taskId: 'task-99',
      profileId: 'prof-1',
      workspaceId: 'ws-1',
      objective: 'Test form submission gate',
      permittedOrigins: ['http://127.0.0.1:4100', 'https://jobs.external.example'],
      authorizedTabIds: ['tab-1'],
    });

    const localSubmit = makeElement({
      refId: 'e3',
      role: 'button',
      name: 'Submit Application',
      origin: 'http://127.0.0.1:4100',
      consequentialHint: true,
    });
    const externalSubmit = makeElement({
      refId: 'e4',
      role: 'button',
      name: 'Submit Application',
      origin: 'https://jobs.external.example',
      consequentialHint: true,
    });

    const ctx = {
      envelope: env,
      isPrivateWindow: false,
      activeProfileId: 'prof-1',
      activeTabId: 'tab-1',
      currentOrigin: 'http://127.0.0.1:4100',
      currentEpoch: 2,
      currentObservationGen: 1,
      tabVisibleInLayout: true,
      stepCount: 0,
      observedElements: new Map([
        ['e3', localSubmit],
        ['e4', externalSubmit],
      ]),
      approvalLedger: ledger,
    };

    // External consequential submit is unsupported in Phase 5
    const extRes = evaluateAgentToolPolicy({ tool: 'clickElement', args: { refId: 'e4' } }, ctx);
    expect(extRes.decision).toBe('unsupported');

    // Localhost fixture consequential submit asks for approval
    const firstTry = evaluateAgentToolPolicy({ tool: 'clickElement', args: { refId: 'e3' } }, ctx);
    expect(firstTry.decision).toBe('require_approval');

    const req = ledger.createApprovalRequest({
      taskId: env.taskId,
      actionType: firstTry.approvalActionType!,
      toolName: 'clickElement',
      destinationOrigin: localSubmit.origin,
      targetIdentity: firstTry.targetIdentity!,
      exactPayload: { refId: 'e3', role: 'button', name: 'Submit Application' },
      navigationEpoch: 2,
      reason: firstTry.reason,
    });
    ledger.resolveRequest(req.approvalId, true);

    // Epoch mutation invalidates approval
    const badEpoch = evaluateAgentToolPolicy(
      { tool: 'clickElement', args: { refId: 'e3' } },
      {
        ...ctx,
        currentEpoch: 3,
        observedElements: new Map([['e3', { ...localSubmit, navigationEpoch: 3 }]]),
      }
    );
    expect(badEpoch.allowed).toBe(false);

    // Re-create & approve on current epoch 3 -> executes once, then replay fails
    const req2 = ledger.createApprovalRequest({
      taskId: env.taskId,
      actionType: firstTry.approvalActionType!,
      toolName: 'clickElement',
      destinationOrigin: localSubmit.origin,
      targetIdentity: firstTry.targetIdentity!,
      exactPayload: { refId: 'e3', role: 'button', name: 'Submit Application' },
      navigationEpoch: 3,
      reason: firstTry.reason,
    });
    ledger.resolveRequest(req2.approvalId, true);

    const ctxEpoch3 = {
      ...ctx,
      currentEpoch: 3,
      observedElements: new Map([['e3', { ...localSubmit, navigationEpoch: 3 }]]),
    };
    expect(evaluateAgentToolPolicy({ tool: 'clickElement', args: { refId: 'e3' } }, ctxEpoch3).allowed).toBe(true);
    // Replay blocked immediately
    expect(evaluateAgentToolPolicy({ tool: 'clickElement', args: { refId: 'e3' } }, ctxEpoch3).decision).toBe(
      'require_approval'
    );
  });

  it('prevents canonical origin bypasses, private LAN probes, data-flow exfiltration, and capability/lockdown violations', () => {
    const allowed = ['https://docs.example.com'];
    // Embedded credentials, trailing dots, private LAN IPv4/IPv6, punycode rejected
    expect(validateAgentUrlAndOrigin('https://docs.example.com@evil.example/', allowed).ok).toBe(false);
    expect(validateAgentUrlAndOrigin('https://docs.example.com./guide', allowed).ok).toBe(false);
    expect(validateAgentUrlAndOrigin('http://192.168.1.10/admin', allowed).ok).toBe(false);
    expect(validateAgentUrlAndOrigin('http://169.254.169.254/latest/meta-data', allowed).ok).toBe(false);
    expect(validateAgentUrlAndOrigin('http://[::1]:8080/api', allowed).ok).toBe(false);
    expect(validateAgentUrlAndOrigin('https://xn--pple-43d.com/', allowed).ok).toBe(false);
    expect(validateAgentRedirectTarget('https://docs.example.com', 'https://attacker.example/', allowed).ok).toBe(false);

    // Data-flow policy rejects secret query leaks & cross-origin account exfil
    expect(
      evaluateDataFlowTransfer({
        sourceProvenance: 'account_page',
        sourceOrigin: 'https://mail.example.com',
        destinationOrigin: 'https://attacker.example',
        channel: 'navigate',
        permittedOrigins: ['https://mail.example.com'],
      }).allowed
    ).toBe(false);
    expect(
      evaluateDataFlowTransfer({
        sourceProvenance: 'public_web',
        sourceOrigin: 'https://docs.example.com',
        destinationOrigin: 'https://docs.example.com',
        channel: 'query_param',
        payloadText: 'https://docs.example.com/?access_token=abc123',
        permittedOrigins: ['https://docs.example.com'],
      }).allowed
    ).toBe(false);

    // Verb Sentinel triggers lockdown on replay/5 denials & Safe Mode blocks execution
    const sentinel = new VerbSentinelMonitor();
    expect(sentinel.recordSignal({ category: 'approval_replay', severity: 'critical' }).escalation).toBe(
      'enter_lockdown'
    );
    expect(sentinel.getState().lockdownActive).toBe(true);

    const ledger = new SingleUseApprovalLedger();
    const env = createAuthorizationEnvelope({
      profileId: 'prof-1',
      workspaceId: 'ws-1',
      objective: 'Test lockdown & safe mode',
      permittedOrigins: ['https://docs.example.com'],
    });
    const lockdownCtx = {
      envelope: env,
      isPrivateWindow: false,
      activeProfileId: 'prof-1',
      activeTabId: 'tab-1',
      currentOrigin: 'https://docs.example.com',
      currentEpoch: 1,
      currentObservationGen: 1,
      tabVisibleInLayout: true,
      stepCount: 0,
      observedElements: new Map<string, AgentObservedElement>(),
      approvalLedger: ledger,
      lockdownActive: true,
    };
    expect(evaluateAgentToolPolicy({ tool: 'observePage' }, lockdownCtx).allowed).toBe(false);
    expect(
      evaluateAgentToolPolicy({ tool: 'observePage' }, { ...lockdownCtx, lockdownActive: false, safeMode: true })
        .allowed
    ).toBe(false);
    expect(
      evaluateAgentToolPolicy(
        { tool: 'observePage' },
        { ...lockdownCtx, lockdownActive: false, revokedCapabilities: ['public_read'] }
      ).allowed
    ).toBe(false);

    // Measure Verb Guard policy + envelope + approval validation micro-latencies (1,000 iterations)
    const tPolicy0 = performance.now();
    for (let i = 0; i < 1000; i++) {
      evaluateAgentToolPolicy({ tool: 'navigate', args: { url: 'https://docs.example.com/a' } }, { ...lockdownCtx, lockdownActive: false });
    }
    const policyAvgUs = Math.round(((performance.now() - tPolicy0) * 1000) / 1000);

    const tEnv0 = performance.now();
    for (let i = 0; i < 1000; i++) {
      createAuthorizationEnvelope({
        profileId: 'prof-1',
        workspaceId: 'ws-1',
        objective: 'Perf probe',
        permittedOrigins: ['https://docs.example.com'],
      });
    }
    const envAvgUs = Math.round(((performance.now() - tEnv0) * 1000) / 1000);

    const tAppr0 = performance.now();
    for (let i = 0; i < 500; i++) {
      const r = ledger.createApprovalRequest({
        taskId: 'task-perf',
        profileId: 'prof-1',
        actionType: 'click_consequential',
        toolName: 'clickElement',
        destinationOrigin: 'http://127.0.0.1:4100',
        targetIdentity: 'e1:button:Submit',
        exactPayload: { refId: 'e1', i },
        navigationEpoch: 1,
        observationGen: 1,
        reason: 'perf',
      });
      ledger.resolveRequest(r.approvalId, true);
      ledger.consumeApprovedAction({
        taskId: 'task-perf',
        profileId: 'prof-1',
        actionType: 'click_consequential',
        destinationOrigin: 'http://127.0.0.1:4100',
        targetIdentity: 'e1:button:Submit',
        exactPayload: { refId: 'e1', i },
        navigationEpoch: 1,
        observationGen: 1,
      });
    }
    const approvalAvgUs = Math.round(((performance.now() - tAppr0) * 1000) / 500);
    console.log(JSON.stringify({ verbGuardPerfUs: { policyAvgUs, envAvgUs, approvalAvgUs } }));
  });

  it('enforces Verb Trust read_only rules without blocking read-only scrolling, observation, or extraction', () => {
    const env = createAuthorizationEnvelope({
      profileId: 'prof-1',
      workspaceId: 'ws-1',
      objective: 'Read-only trust test',
      permittedOrigins: ['https://docs.example.com'],
      authorizedTabIds: ['tab-1'],
    });
    const readOnlyPolicies = [
      {
        profileId: 'prof-1',
        origin: 'https://docs.example.com',
        accessLevel: 'read_only' as const,
        grantAccountAccess: false,
        allowFormPrep: false,
        note: 'Read only',
        updatedAt: Date.now(),
      },
    ];

    const ctx = {
      envelope: env,
      isPrivateWindow: false,
      activeProfileId: 'prof-1',
      activeTabId: 'tab-1',
      currentOrigin: 'https://docs.example.com',
      currentEpoch: 2,
      currentObservationGen: 1,
      tabVisibleInLayout: true,
      stepCount: 0,
      observedElements: new Map<string, AgentObservedElement>(),
      approvalLedger: new SingleUseApprovalLedger(),
      sitePolicies: readOnlyPolicies,
    };
    expect(evaluateAgentToolPolicy({ tool: 'observePage' }, ctx).allowed).toBe(true);
    expect(evaluateAgentToolPolicy({ tool: 'extractText' }, ctx).allowed).toBe(true);
    expect(evaluateAgentToolPolicy({ tool: 'scrollPage' }, ctx).allowed).toBe(true);
    expect(evaluateAgentToolPolicy({ tool: 'typeText', args: { refId: 'e1', text: 'x' } }, ctx).allowed).toBe(false);
    const clickDecision = evaluateAgentToolPolicy({ tool: 'clickElement', args: { refId: 'e2' } }, ctx);
    expect(clickDecision.allowed).toBe(false);
    expect(clickDecision.reason).toContain('read-only');
  });

  it('records lockdown and redacted security logging micro-latencies', () => {
    const tLock0 = performance.now();
    for (let i = 0; i < 1000; i++) {
      const sentinel = new VerbSentinelMonitor();
      sentinel.triggerLockdown(`perf-${i}`);
    }
    const lockdownAvgUs = Math.round(((performance.now() - tLock0) * 1000) / 1000);

    const tLog0 = performance.now();
    for (let i = 0; i < 500; i++) {
      buildRedactedSecurityAuditEvent({
        profileId: 'prof-1',
        taskId: 'task-perf',
        category: 'policy_deny',
        severity: 'medium',
        origin: 'https://docs.example.com',
        actionCategory: 'form_entry',
        policyDecision: 'deny',
        reason: `Denied action ${i} with cookie=session-secret and password=hunter2`,
        automatedResponse: 'logged',
      });
    }
    const auditEventAvgUs = Math.round(((performance.now() - tLog0) * 1000) / 500);
    console.log(JSON.stringify({ verbGuardExtraPerfUs: { lockdownAvgUs, auditEventAvgUs } }));
    expect(lockdownAvgUs).toBeLessThan(1000);
    expect(auditEventAvgUs).toBeLessThan(2000);
  });
});
