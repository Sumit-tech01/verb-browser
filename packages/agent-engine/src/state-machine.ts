import type { AgentTaskState } from '@verb/shared-types';

const TERMINAL_STATES = new Set<AgentTaskState>([
  'completed',
  'partially_completed',
  'failed',
  'cancelled',
  'interrupted',
]);

export const AGENT_VALID_TRANSITIONS: Record<AgentTaskState, ReadonlySet<AgentTaskState>> = {
  created: new Set(['planning', 'cancelled', 'failed']),
  planning: new Set(['awaiting_plan_review', 'running', 'cancelled', 'failed']),
  awaiting_plan_review: new Set(['planning', 'running', 'paused', 'cancelled']),
  running: new Set([
    'observing',
    'executing',
    'verifying',
    'recovering',
    'paused',
    'awaiting_approval',
    'completed',
    'partially_completed',
    'failed',
    'cancelled',
    'interrupted',
  ]),
  observing: new Set([
    'executing',
    'running',
    'verifying',
    'recovering',
    'paused',
    'awaiting_approval',
    'failed',
    'cancelled',
    'interrupted',
  ]),
  executing: new Set([
    'running',
    'observing',
    'verifying',
    'recovering',
    'awaiting_approval',
    'paused',
    'completed',
    'partially_completed',
    'failed',
    'cancelled',
    'interrupted',
  ]),
  awaiting_approval: new Set(['executing', 'running', 'paused', 'planning', 'cancelled', 'failed', 'interrupted']),
  verifying: new Set(['completed', 'partially_completed', 'failed', 'recovering', 'running', 'cancelled']),
  recovering: new Set(['planning', 'observing', 'running', 'paused', 'partially_completed', 'failed', 'cancelled']),
  paused: new Set(['running', 'planning', 'observing', 'cancelled', 'interrupted']),
  completed: new Set(),
  partially_completed: new Set(),
  failed: new Set(),
  cancelled: new Set(),
  interrupted: new Set(),
};

export function isTerminalAgentState(state: AgentTaskState): boolean {
  return TERMINAL_STATES.has(state);
}

export function canTransitionAgentState(from: AgentTaskState, to: AgentTaskState): boolean {
  if (from === to) return true;
  return AGENT_VALID_TRANSITIONS[from]?.has(to) ?? false;
}

export function assertValidAgentTransition(from: AgentTaskState, to: AgentTaskState): void {
  if (!canTransitionAgentState(from, to)) {
    throw new Error(`Invalid Autopilot state transition: "${from}" -> "${to}".`);
  }
}
