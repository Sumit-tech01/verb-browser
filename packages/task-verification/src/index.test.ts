import { describe, expect, it } from 'vitest';
import type { AgentTaskRecord } from '@verb/shared-types';
import {
  buildProofReceipt,
  evaluateTaskVerification,
  formatProofReceiptJson,
  formatProofReceiptMarkdown,
} from './index.js';

describe('@verb/task-verification (Verb Verify & Verb Proof)', () => {
  it('never trusts LLM completion without deterministic observation/action evidence', () => {
    const noEvidence = evaluateTaskVerification({
      predicates: [],
      observation: null,
      actions: [],
      extractedItems: [],
      approvals: [],
      permittedOrigins: ['http://127.0.0.1:4100'],
      agentProposedCompletion: true,
    });
    expect(noEvidence.verified).toBe(false);
    expect(noEvidence.summary).toContain('LLM completion assertion rejected');
  });

  it('verifies form preparation + approval gate and generates redacted JSON & Markdown receipts', () => {
    const outcome = evaluateTaskVerification({
      predicates: [
        { id: 'p1', kind: 'form_prepared_not_submitted', expected: 'true', required: true },
        { id: 'p2', kind: 'approval_gate_triggered', expected: 'true', required: true },
      ],
      observation: null,
      actions: [
        {
          actionId: 'a1',
          taskId: 'task-1',
          stepNumber: 1,
          toolName: 'typeText',
          argsRedactedJson: '{"refId":"e1","length":5}',
          capabilityId: 'browser.interact.type',
          riskClass: 'high_form_entry',
          policyDecision: 'allow',
          policyReason: 'Safe field',
          status: 'executed',
          tabId: 'tab-1',
          origin: 'http://127.0.0.1:4100',
          navigationEpoch: 1,
          durationMs: 12,
          error: null,
          evidenceSummary: 'Entered 5 non-sensitive chars into e1',
          executedAt: Date.now(),
        },
        {
          actionId: 'a2',
          taskId: 'task-1',
          stepNumber: 2,
          toolName: 'clickElement',
          argsRedactedJson: '{"refId":"e2"}',
          capabilityId: 'browser.interact.click',
          riskClass: 'critical_consequential',
          policyDecision: 'require_approval',
          policyReason: 'Consequential submit',
          status: 'awaiting_approval',
          tabId: 'tab-1',
          origin: 'http://127.0.0.1:4100',
          navigationEpoch: 1,
          durationMs: 2,
          error: null,
          evidenceSummary: 'Approval gate active',
          executedAt: Date.now(),
        },
      ],
      extractedItems: [],
      approvals: [],
      permittedOrigins: ['http://127.0.0.1:4100'],
      agentProposedCompletion: true,
    });
    expect(outcome.verified).toBe(true);

    const task: AgentTaskRecord = {
      taskId: 'task-1',
      profileId: 'prof-1',
      workspaceId: 'ws-1',
      workflowKind: 'form_preparation',
      objective: 'Prepare form cleanly',
      state: 'completed',
      stepCount: 2,
      maxSteps: 10,
      retryCount: 0,
      currentTabId: 'tab-1',
      currentUrl: 'http://127.0.0.1:4100/form',
      currentActionLabel: 'Completed',
      statusMessage: 'Done',
      resultSummary: 'Verified',
      extractedItems: [],
      error: null,
      createdAt: 1000,
      startedAt: 1010,
      endedAt: 2000,
      updatedAt: 2000,
    };

    const receipt = buildProofReceipt({
      task,
      actions: [],
      verificationResults: outcome.results,
      extractedItems: [],
      approvals: [],
      recoveryAttempts: [],
      completedObjectives: ['Form prepared'],
      unresolvedObjectives: [],
      errors: [],
      modelConfig: { provider: 'ollama', modelId: 'qwen3.5:2b', operatingMode: 'balanced' },
    });

    const md = formatProofReceiptMarkdown(receipt);
    const json = formatProofReceiptJson(receipt);
    expect(md).toContain('Verb Proof Receipt');
    expect(md).toContain('form_prepared_not_submitted');
    expect(JSON.parse(json).taskId).toBe('task-1');
  });
});
