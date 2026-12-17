import crypto from 'node:crypto';
import { redactSensitiveContextText } from '@verb/context-engine';
import type {
  AgentActionLog,
  AgentApprovalRequest,
  AgentExtractedDataItem,
  AgentProofReceipt,
  AgentTaskRecord,
  AgentVerificationResult,
  AiOperatingMode,
  AiProviderId,
} from '@verb/shared-types';

export function buildProofReceipt(input: {
  task: AgentTaskRecord;
  actions: AgentActionLog[];
  verificationResults: AgentVerificationResult[];
  extractedItems: AgentExtractedDataItem[];
  approvals: AgentApprovalRequest[];
  recoveryAttempts: Array<{ stepNumber: number; reason: string; outcome: string }>;
  completedObjectives: string[];
  unresolvedObjectives: string[];
  errors: string[];
  modelConfig: {
    provider: AiProviderId | 'deterministic';
    modelId: string | null;
    operatingMode: AiOperatingMode;
  };
}): AgentProofReceipt {
  const visited = Array.from(
    new Set(
      [
        ...input.actions.map((a) => a.origin).filter((x): x is string => Boolean(x)),
        ...input.extractedItems.map((i) => i.sourceUrl),
      ].filter(Boolean)
    )
  );

  return {
    receiptId: `proof-${crypto.randomUUID().slice(0, 8)}`,
    taskId: input.task.taskId,
    profileId: input.task.profileId,
    objective: redactSensitiveContextText(input.task.objective).sanitized,
    startedAt: input.task.startedAt ?? input.task.createdAt,
    endedAt: input.task.endedAt ?? Date.now(),
    finalStatus: input.task.state,
    completedObjectives: input.completedObjectives,
    unresolvedObjectives: input.unresolvedObjectives,
    websitesVisited: visited,
    actions: input.actions.map((a) => ({
      stepNumber: a.stepNumber,
      toolName: a.toolName,
      status: a.status,
      policyDecision: a.policyDecision,
      origin: a.origin,
      evidenceSummary: redactSensitiveContextText(a.evidenceSummary).sanitized,
    })),
    verificationResults: input.verificationResults,
    sourceReferences: input.extractedItems.map((item) => ({
      title: redactSensitiveContextText(item.sourceTitle).sanitized,
      url: item.sourceUrl,
      excerpt: redactSensitiveContextText(item.extractedText).sanitized.slice(0, 260),
    })),
    approvalRecords: input.approvals.map((ap) => ({
      approvalId: ap.approvalId,
      actionType: ap.actionType,
      destinationOrigin: ap.destinationOrigin,
      targetIdentity: ap.targetIdentity,
      payloadSha256: ap.payloadSha256,
      status: ap.status,
    })),
    recoveryAttempts: input.recoveryAttempts,
    errors: input.errors.map((e) => redactSensitiveContextText(e).sanitized),
    modelConfig: input.modelConfig,
  };
}

export function formatProofReceiptJson(receipt: AgentProofReceipt): string {
  return JSON.stringify(receipt, null, 2);
}

export function formatProofReceiptMarkdown(receipt: AgentProofReceipt): string {
  const lines: string[] = [
    `# Verb Proof Receipt — ${receipt.receiptId}`,
    '',
    `- **Task ID:** ${receipt.taskId}`,
    `- **Objective:** ${receipt.objective}`,
    `- **Final Status:** ${receipt.finalStatus}`,
    `- **Started:** ${new Date(receipt.startedAt).toISOString()}`,
    `- **Ended:** ${new Date(receipt.endedAt).toISOString()}`,
    `- **Model:** ${receipt.modelConfig.provider} / ${receipt.modelConfig.modelId ?? 'deterministic'} (${receipt.modelConfig.operatingMode})`,
    '',
    '## Completed Objectives',
    ...(receipt.completedObjectives.length > 0
      ? receipt.completedObjectives.map((c) => `- ${c}`)
      : ['- None']),
    '',
    '## Unresolved Objectives',
    ...(receipt.unresolvedObjectives.length > 0
      ? receipt.unresolvedObjectives.map((u) => `- ${u}`)
      : ['- None']),
    '',
    '## Websites Visited',
    ...(receipt.websitesVisited.length > 0
      ? receipt.websitesVisited.map((w) => `- ${w}`)
      : ['- None']),
    '',
    '## Executed Actions & Policy Decisions',
    ...receipt.actions.map(
      (a) =>
        `- Step ${a.stepNumber}: \`${a.toolName}\` [${a.status} / policy: ${a.policyDecision}] — ${a.evidenceSummary}`
    ),
    '',
    '## Verification Evidence',
    ...(receipt.verificationResults.length > 0
      ? receipt.verificationResults.map(
          (v) => `- [${v.passed ? 'PASS' : 'FAIL'}] ${v.kind} (${v.expected}) — observed: ${v.observed}`
        )
      : ['- General execution verification applied']),
  ];

  if (receipt.approvalRecords.length > 0) {
    lines.push('', '## Human Approval Records');
    for (const ap of receipt.approvalRecords) {
      lines.push(
        `- ${ap.approvalId}: \`${ap.actionType}\` on ${ap.destinationOrigin} (${ap.targetIdentity}) — **${ap.status}** (sha256: \`${ap.payloadSha256.slice(0, 16)}...\`)`
      );
    }
  }

  if (receipt.recoveryAttempts.length > 0) {
    lines.push('', '## Recovery Attempts');
    for (const r of receipt.recoveryAttempts) {
      lines.push(`- Step ${r.stepNumber}: ${r.reason} -> ${r.outcome}`);
    }
  }

  if (receipt.errors.length > 0) {
    lines.push('', '## Errors');
    for (const e of receipt.errors) {
      lines.push(`- ${e}`);
    }
  }

  return lines.join('\n');
}
