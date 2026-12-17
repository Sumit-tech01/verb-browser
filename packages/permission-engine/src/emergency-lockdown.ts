import type {
  AgentCapabilityId,
  SecurityEventCategory,
  SecurityGuardState,
  SecuritySeverity,
} from '@verb/shared-types';

export type SentinelEscalationAction =
  | 'none'
  | 'pause_task'
  | 'revoke_capability'
  | 'enter_lockdown';

export class VerbSentinelMonitor {
  private safeMode = false;
  private lockdownActive = false;
  private lockdownReason: string | null = null;
  private lockdownAt: number | null = null;
  private consecutiveDenials = 0;
  private recentStaleRefs = 0;
  private approvalReplays = 0;
  private workerFailures = 0;
  private readonly revokedCapabilities = new Set<AgentCapabilityId>();

  getState(): SecurityGuardState {
    const sentinelStatus = this.lockdownActive
      ? 'locked_down'
      : this.consecutiveDenials >= 2 || this.approvalReplays > 0 || this.workerFailures > 0
        ? 'elevated'
        : 'nominal';

    return {
      safeMode: this.safeMode,
      lockdownActive: this.lockdownActive,
      lockdownReason: this.lockdownReason,
      lockdownAt: this.lockdownAt,
      sentinelStatus,
      consecutiveDenials: this.consecutiveDenials,
      revokedCapabilities: Array.from(this.revokedCapabilities),
    };
  }

  setSafeMode(enabled: boolean): SecurityGuardState {
    this.safeMode = enabled;
    return this.getState();
  }

  triggerLockdown(reason: string): SecurityGuardState {
    this.lockdownActive = true;
    this.lockdownReason = reason;
    this.lockdownAt = Date.now();
    return this.getState();
  }

  clearLockdown(): SecurityGuardState {
    this.lockdownActive = false;
    this.lockdownReason = null;
    this.lockdownAt = null;
    this.consecutiveDenials = 0;
    this.recentStaleRefs = 0;
    this.approvalReplays = 0;
    return this.getState();
  }

  setCapabilityRevoked(capabilityId: AgentCapabilityId, revoked: boolean): SecurityGuardState {
    if (revoked) this.revokedCapabilities.add(capabilityId);
    else this.revokedCapabilities.delete(capabilityId);
    return this.getState();
  }

  clearTaskRevocations(): void {
    this.consecutiveDenials = 0;
    this.recentStaleRefs = 0;
  }

  recordAllowedAction(): void {
    this.consecutiveDenials = 0;
  }

  /**
   * Records an observable security signal and returns any bounded automated escalation.
   * Never classifies users or remote domains globally from LLM guesses.
   */
  recordSignal(input: {
    category: SecurityEventCategory;
    severity: SecuritySeverity;
    capabilityId?: AgentCapabilityId;
  }): { escalation: SentinelEscalationAction; reason: string | null } {
    if (input.category === 'approval_replay' || input.category === 'approval_tamper') {
      this.approvalReplays += 1;
      this.triggerLockdown('Verb Sentinel detected approval replay/tampering and locked down agent execution.');
      return {
        escalation: 'enter_lockdown',
        reason: 'Approval integrity anomaly triggered automatic agent lockdown.',
      };
    }

    if (input.category === 'worker_failure') {
      this.workerFailures += 1;
      return {
        escalation: 'pause_task',
        reason: 'Inference worker failed mid-task; paused cleanly to prevent uncertain retries.',
      };
    }

    if (input.category === 'stale_ref' || input.category === 'toctou_block') {
      this.recentStaleRefs += 1;
      if (this.recentStaleRefs >= 3) {
        return {
          escalation: 'pause_task',
          reason: 'Repeated stale/mutated DOM elements detected; manual takeover or re-observation required.',
        };
      }
    }

    if (
      input.category === 'policy_deny' ||
      input.category === 'origin_violation' ||
      input.category === 'malformed_proposal' ||
      input.category === 'data_flow_block'
    ) {
      this.consecutiveDenials += 1;
      if (this.consecutiveDenials >= 5) {
        this.triggerLockdown('Verb Sentinel entered lockdown after 5 consecutive policy denials.');
        return {
          escalation: 'enter_lockdown',
          reason: 'Consecutive policy violations exceeded safety threshold (5).',
        };
      }
      if (this.consecutiveDenials >= 3 && input.capabilityId) {
        this.revokedCapabilities.add(input.capabilityId);
        return {
          escalation: 'revoke_capability',
          reason: `Revoked capability "${input.capabilityId}" after repeated denials.`,
        };
      }
    }

    if (input.category === 'sensitive_field' || input.category === 'profile_mismatch') {
      return {
        escalation: 'pause_task',
        reason: 'Sensitive boundary encountered; paused for direct user control.',
      };
    }

    return { escalation: 'none', reason: null };
  }
}
