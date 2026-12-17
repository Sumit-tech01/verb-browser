import crypto from 'node:crypto';
import type { AgentApprovalRequest, AgentToolName } from '@verb/shared-types';

export interface ApprovalPayloadDescriptor {
  taskId: string;
  actionType: string;
  destinationOrigin: string;
  targetIdentity: string;
  exactPayload: unknown;
  navigationEpoch: number;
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

export class SingleUseApprovalLedger {
  private readonly records = new Map<string, AgentApprovalRequest>();

  createApprovalRequest(input: {
    taskId: string;
    actionType: string;
    toolName: AgentToolName;
    destinationOrigin: string;
    targetIdentity: string;
    exactPayload: unknown;
    navigationEpoch: number;
    reason: string;
    ttlMs?: number;
  }): AgentApprovalRequest {
    const now = Date.now();
    const ttlMs = Math.max(15_000, Math.min(300_000, input.ttlMs ?? 120_000));
    const payloadSha256 = computeApprovalPayloadSha256({
      taskId: input.taskId,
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
      actionType: input.actionType,
      toolName: input.toolName,
      destinationOrigin: input.destinationOrigin,
      targetIdentity: input.targetIdentity,
      payloadPreview: previewRaw.slice(0, 220),
      payloadSha256,
      navigationEpoch: input.navigationEpoch,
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
   * Replaying the same approval, mutating payload, navigating epoch, or expiring all fail cleanly.
   */
  consumeApprovedAction(
    desc: ApprovalPayloadDescriptor,
    now = Date.now()
  ): { valid: boolean; approval?: AgentApprovalRequest; reason?: string } {
    const expectedHash = computeApprovalPayloadSha256(desc);

    for (const rec of this.records.values()) {
      if (rec.taskId !== desc.taskId) continue;
      if (rec.status !== 'approved') continue;
      if (now > rec.expiresAt) {
        rec.status = 'expired';
        return { valid: false, reason: 'Human approval expired prior to execution.' };
      }
      if (rec.navigationEpoch !== desc.navigationEpoch) {
        rec.status = 'invalidated';
        return { valid: false, reason: 'Navigation epoch changed; approval invalidated.' };
      }
      if (
        rec.actionType !== desc.actionType ||
        rec.destinationOrigin !== desc.destinationOrigin ||
        rec.targetIdentity !== desc.targetIdentity ||
        rec.payloadSha256 !== expectedHash
      ) {
        return { valid: false, reason: 'Action target or exact payload differs from bound approval.' };
      }

      rec.status = 'consumed';
      return { valid: true, approval: { ...rec } };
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
}
