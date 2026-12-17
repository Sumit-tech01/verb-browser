import crypto from 'node:crypto';
import { redactAuditSecrets } from '@verb/security';
import type {
  SecurityAuditEvent,
  SecurityEventCategory,
  SecuritySeverity,
} from '@verb/shared-types';

export function buildRedactedSecurityAuditEvent(input: {
  profileId: string;
  taskId: string | null;
  category: SecurityEventCategory;
  severity: SecuritySeverity;
  origin: string | null;
  actionCategory: string;
  policyDecision: string;
  reason: string;
  verificationResult?: string | null;
  approvalStatus?: string | null;
  automatedResponse?: string | null;
}): SecurityAuditEvent {
  return {
    eventId: `sec-${crypto.randomUUID().slice(0, 8)}`,
    profileId: input.profileId,
    taskId: input.taskId,
    category: input.category,
    severity: input.severity,
    origin: input.origin,
    actionCategory: input.actionCategory,
    policyDecision: input.policyDecision,
    reason: redactAuditSecrets(input.reason).slice(0, 500),
    verificationResult: input.verificationResult ?? null,
    approvalStatus: input.approvalStatus ?? null,
    automatedResponse: input.automatedResponse ?? null,
    createdAt: Date.now(),
  };
}

export function formatSecurityAuditMarkdown(events: SecurityAuditEvent[]): string {
  const lines: string[] = [
    '# Verb Audit — Redacted Local Security Event Log',
    '',
    `Generated: ${new Date().toISOString()}`,
    `Total Events: ${events.length}`,
    '',
    '> **Honest Scope:** This is a redacted application-level audit log (passwords, OTPs, cookies, tokens, and hidden model reasoning are excluded). It is not an OS hardware-sealed forensic log.',
    '',
    '| Time | Severity | Category | Origin | Decision | Reason | Automated Response |',
    '| :--- | :--- | :--- | :--- | :--- | :--- | :--- |',
  ];

  for (const ev of events) {
    const ts = new Date(ev.createdAt).toISOString();
    const safeReason = ev.reason.replace(/\|/g, '\\|').replace(/\n/g, ' ');
    lines.push(
      `| ${ts} | ${ev.severity} | ${ev.category} | ${ev.origin || '—'} | ${ev.policyDecision} | ${safeReason} | ${ev.automatedResponse || '—'} |`
    );
  }
  return lines.join('\n');
}
