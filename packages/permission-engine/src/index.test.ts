import { describe, expect, it } from 'vitest';
import type { AgentObservedElement } from '@verb/shared-types';
import {
  SingleUseApprovalLedger,
  createAuthorizationEnvelope,
  evaluateAgentToolPolicy,
  expandEnvelopeWithUserApproval,
  isSensitiveFieldRecord,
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
});
