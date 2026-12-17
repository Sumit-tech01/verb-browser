import crypto from 'node:crypto';
import type {
  AgentActionCategory,
  AgentAuthorizationEnvelope,
  AgentToolName,
} from '@verb/shared-types';

const DEFAULT_ALLOWED_TOOLS: AgentToolName[] = [
  'navigate',
  'search',
  'observePage',
  'listTabs',
  'openTab',
  'closeTab',
  'switchTab',
  'clickElement',
  'typeText',
  'scrollPage',
  'extractText',
  'extractLinks',
  'waitForCondition',
  'verifyCondition',
  'requestApproval',
  'finishTask',
  'cancelTask',
];

const DEFAULT_ALLOWED_CATEGORIES: AgentActionCategory[] = [
  'navigation',
  'read_only',
  'tab_management',
  'safe_interaction',
  'form_preparation',
  'consequential_gated',
];

export function normalizeOrigin(rawUrlOrOrigin: string): string | null {
  try {
    const parsed = new URL(rawUrlOrOrigin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function createAuthorizationEnvelope(input: {
  taskId?: string;
  profileId: string;
  workspaceId: string;
  objective: string;
  permittedOrigins?: string[];
  permittedTools?: AgentToolName[];
  allowedActionCategories?: AgentActionCategory[];
  maxSteps?: number;
  maxDurationMs?: number;
  maxRetries?: number;
  authorizedTabIds?: string[];
}): AgentAuthorizationEnvelope {
  const now = Date.now();
  const maxSteps = Math.max(1, Math.min(30, input.maxSteps ?? 12));
  const maxDurationMs = Math.max(10_000, Math.min(300_000, input.maxDurationMs ?? 120_000));
  const maxRetries = Math.max(0, Math.min(5, input.maxRetries ?? 2));

  const normalizedOrigins = Array.from(
    new Set(
      (input.permittedOrigins ?? [])
        .map((o) => normalizeOrigin(o))
        .filter((o): o is string => Boolean(o))
    )
  );

  return {
    taskId: input.taskId ?? `task-${crypto.randomUUID().slice(0, 8)}`,
    profileId: input.profileId,
    workspaceId: input.workspaceId,
    objective: input.objective.trim(),
    permittedOrigins: normalizedOrigins,
    permittedTools: input.permittedTools ?? [...DEFAULT_ALLOWED_TOOLS],
    permittedDataSources: ['visible_dom', 'accessibility_tree', 'tab_metadata', 'user_input'],
    allowedActionCategories: input.allowedActionCategories ?? [...DEFAULT_ALLOWED_CATEGORIES],
    maxSteps,
    maxDurationMs,
    maxRetries,
    authorizedTabIds: [...(input.authorizedTabIds ?? [])],
    createdAt: now,
    expiresAt: now + maxDurationMs,
    cancelled: false,
  };
}

/**
 * Explicit user-triggered origin expansion. NEVER invoke directly from model output or webpage DOM.
 */
export function expandEnvelopeWithUserApproval(
  envelope: AgentAuthorizationEnvelope,
  additionalOrigins: string[],
  additionalTabIds: string[] = []
): AgentAuthorizationEnvelope {
  const mergedOrigins = new Set(envelope.permittedOrigins);
  for (const raw of additionalOrigins) {
    const clean = normalizeOrigin(raw);
    if (clean) mergedOrigins.add(clean);
  }
  const mergedTabs = new Set([...envelope.authorizedTabIds, ...additionalTabIds]);
  return {
    ...envelope,
    permittedOrigins: Array.from(mergedOrigins),
    authorizedTabIds: Array.from(mergedTabs),
  };
}

export function validateEnvelopeBounds(
  envelope: AgentAuthorizationEnvelope,
  stepCount: number,
  now = Date.now()
): { ok: boolean; reason?: string } {
  if (envelope.cancelled) {
    return { ok: false, reason: 'Task envelope cancelled.' };
  }
  if (now > envelope.expiresAt) {
    return { ok: false, reason: 'Task authorization envelope expired.' };
  }
  if (stepCount >= envelope.maxSteps) {
    return { ok: false, reason: `Maximum step limit (${envelope.maxSteps}) reached.` };
  }
  return { ok: true };
}
