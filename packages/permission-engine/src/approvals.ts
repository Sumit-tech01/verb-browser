import crypto from 'node:crypto';
import type { AgentApprovalRequest, AgentToolName } from '@verb/shared-types';

export interface ApprovalPayloadDescriptor {
  taskId: string;
  profileId?: string;
  actionType: string;
  destinationOrigin: string;
  targetIdentity: string;
  exactPayload: unknown;
  navigationEpoch: number;
  observationGen?: number;
  approvalNonce?: string;
}

export function computeApprovalPayloadSha256(desc: ApprovalPayloadDescriptor): string {
  const canonical = JSON.stringify({
    taskId: desc.taskId,
    actionType: desc.actionType,
    destinationOrigin: desc.destinationOrigin,
    targetIdentity: desc.targetIdentity,
    exactPayload: desc.exactPayload,
    navigationEpoch: desc.navigationEpoch,
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function formatActionPreviewSummary(input: {
  actionType: string;
  destinationOrigin: string;
  targetIdentity: string;
  exactPayload: unknown;
}): string {
  const p = input.exactPayload && typeof input.exactPayload === 'object' ? (input.exactPayload as Record<string, unknown>) : {};
  const details: string[] = [];
  if (typeof p.recipient === 'string' && p.recipient) details.push(`Recipient: ${p.recipient}`);
  if (typeof p.name === 'string' && p.name) details.push(`Control: "${p.name}"`);
  if (typeof p.fileName === 'string' && p.fileName) details.push(`File: ${p.fileName}`);
  if (typeof p.settingKey === 'string' && p.settingKey) details.push(`Setting: ${p.settingKey}`);
  if (typeof p.message === 'string' && p.message) details.push(`Message: "${p.message.slice(0, 80)}"`);
  const summaryBody = details.length > 0 ? details.join(' · ') : input.targetIdentity;
  return `${input.actionType} on ${input.destinationOrigin} (${summaryBody})`.slice(0, 260);
}

export class SingleUseApprovalLedger {
  private readonly records = new Map<string, AgentApprovalRequest>();

  createApprovalRequest(input: {
    taskId: string;
    profileId?: string;
    actionType: string;
    toolName: AgentToolName;
    destinationOrigin: string;
    targetIdentity: string;
    exactPayload: unknown;
    navigationEpoch: number;
    observationGen?: number;
    reason: string;
    ttlMs?: number;
  }): AgentApprovalRequest {
    const now = Date.now();
    const ttlMs = Math.max(15_000, Math.min(300_000, input.ttlMs ?? 120_000));
    const approvalNonce = crypto.randomBytes(16).toString('hex');
    const payloadSha256 = computeApprovalPayloadSha256({
      taskId: input.taskId,
      profileId: input.profileId,
      actionType: input.actionType,
      destinationOrigin: input.destinationOrigin,
      targetIdentity: input.targetIdentity,
      exactPayload: input.exactPayload,
      navigationEpoch: input.navigationEpoch,
    });

    const previewRaw =
      typeof input.exactPayload === 'string'
        ? input.exactPayload
        : JSON.stringify(input.exactPayload);

    const req: AgentApprovalRequest = {
      approvalId: `appr-${crypto.randomUUID().slice(0, 8)}`,
      taskId: input.taskId,
      profileId: input.profileId,
      actionType: input.actionType,
      toolName: input.toolName,
      destinationOrigin: input.destinationOrigin,
      targetIdentity: input.targetIdentity,
      payloadPreview: previewRaw.slice(0, 220),
      actionPreviewSummary: formatActionPreviewSummary(input),
      payloadSha256,
      navigationEpoch: input.navigationEpoch,
      observationGen: input.observationGen,
      approvalNonce,
      reason: input.reason,
      status: 'pending',
      singleUse: true,
      createdAt: now,
      expiresAt: now + ttlMs,
      resolvedAt: null,
    };

    this.records.set(req.approvalId, req);
    return { ...req };
  }

  get(approvalId: string): AgentApprovalRequest | null {
    const rec = this.records.get(approvalId);
    return rec ? { ...rec } : null;
  }

  listForTask(taskId: string): AgentApprovalRequest[] {
    return Array.from(this.records.values())
      .filter((r) => r.taskId === taskId)
      .map((r) => ({ ...r }));
  }

  /**
   * Resolves a pending request solely from direct human approval IPC.
   */
  resolveRequest(approvalId: string, approve: boolean, now = Date.now()): AgentApprovalRequest | null {
    const rec = this.records.get(approvalId);
    if (!rec) return null;
    if (rec.status !== 'pending') return { ...rec };
    if (now > rec.expiresAt) {
      rec.status = 'expired';
      rec.resolvedAt = now;
      return { ...rec };
    }
    rec.status = approve ? 'approved' : 'denied';
    rec.resolvedAt = now;
    return { ...rec };
  }

  /**
   * Validates and atomically consumes a single-use approval binding right before execution.
   * Replaying the same approval, mutating payload, changing profile/destination/epoch/observationGen, or expiring all fail cleanly.
   */
  consumeApprovedAction(
    desc: ApprovalPayloadDescriptor,
    now = Date.now()
  ): {
    valid: boolean;
    approval?: AgentApprovalRequest;
    reason?: string;
    anomalyCategory?: 'approval_replay' | 'approval_tamper' | 'stale_ref';
  } {
    const expectedHash = computeApprovalPayloadSha256(desc);

    let sawConsumedMatch = false;
    for (const rec of this.records.values()) {
      if (rec.taskId !== desc.taskId) continue;
      if (rec.status === 'consumed' && rec.targetIdentity === desc.targetIdentity) {
        sawConsumedMatch = true;
        continue;
      }
      if (rec.status !== 'approved') continue;
      if (rec.profileId && desc.profileId && rec.profileId !== desc.profileId) {
        rec.status = 'invalidated';
        return {
          valid: false,
          reason: 'Browser profile mismatch; approval invalidated.',
          anomalyCategory: 'approval_tamper',
        };
      }
      if (now > rec.expiresAt) {
        rec.status = 'expired';
        return { valid: false, reason: 'Human approval expired prior to execution.' };
      }
      if (rec.navigationEpoch !== desc.navigationEpoch) {
        rec.status = 'invalidated';
        return {
          valid: false,
          reason: 'Navigation epoch changed; approval invalidated.',
          anomalyCategory: 'stale_ref',
        };
      }
      if (
        typeof rec.observationGen === 'number' &&
        typeof desc.observationGen === 'number' &&
        rec.observationGen !== desc.observationGen
      ) {
        rec.status = 'invalidated';
        return {
          valid: false,
          reason: 'Page observation changed since approval; approval invalidated.',
          anomalyCategory: 'stale_ref',
        };
      }
      if (
        rec.actionType !== desc.actionType ||
        rec.destinationOrigin !== desc.destinationOrigin ||
        rec.targetIdentity !== desc.targetIdentity ||
        rec.payloadSha256 !== expectedHash
      ) {
        return {
          valid: false,
          reason: 'Action target, destination origin, or exact payload differs from bound approval.',
          anomalyCategory: 'approval_tamper',
        };
      }

      rec.status = 'consumed';
      return { valid: true, approval: { ...rec } };
    }

    if (sawConsumedMatch) {
      return {
        valid: false,
        reason: 'Approval replay rejected: single-use approval token was already consumed.',
        anomalyCategory: 'approval_replay',
      };
    }

    return { valid: false, reason: 'No valid single-use human approval found for this consequential action.' };
  }

  invalidateTaskApprovals(taskId: string): number {
    let count = 0;
    for (const rec of this.records.values()) {
      if (rec.taskId === taskId && (rec.status === 'pending' || rec.status === 'approved')) {
        rec.status = 'invalidated';
        count += 1;
      }
    }
    return count;
  }

  invalidateProfileApprovals(profileId: string): number {
    let count = 0;
    for (const rec of this.records.values()) {
      if (
        (!rec.profileId || rec.profileId === profileId) &&
        (rec.status === 'pending' || rec.status === 'approved')
      ) {
        rec.status = 'invalidated';
        count += 1;
      }
    }
    return count;
  }
}
