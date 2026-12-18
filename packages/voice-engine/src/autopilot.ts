import type {
  AgentApprovalRequest,
  AgentSnapshot,
  AgentTaskRecord,
  AutopilotWorkflowKind,
} from '@verb/shared-types';

const WORKFLOW_ORDER: Array<{ re: RegExp; kind: AutopilotWorkflowKind }> = [
  { re: /documentation|tutorial|install|api\s+docs|developer\s+guide/i, kind: 'documentation_research' },
  { re: /form|fill|prepare|submit|apply/i, kind: 'form_preparation' },
  { re: /internship|job|career|hiring/i, kind: 'internship_discovery' },
  { re: /product|price|laptop|compare|comparison|best\s+\w+/i, kind: 'product_comparison' },
  { re: /click|step|dynamic|navigate|interact/i, kind: 'dynamic_interaction' },
];

export function inferWorkflowKind(objective: string): AutopilotWorkflowKind {
  for (const entry of WORKFLOW_ORDER) {
    if (entry.re.test(objective)) return entry.kind;
  }
  return 'general_task';
}

export function extractAutopilotObjective(transcript: string): string {
  let text = transcript
    .replace(/^\s*(?:hey\s+)?(?:verb[, ]+)?/i, '')
    .replace(
      /^(?:please\s+)?(?:start|begin|launch|run|kick\s*off)\s+(?:an?\s+)?(?:verb\s+)?(?:autopilot|flow|agent|task|workflow)\b(?:\s+(?:to|for))?\s*/i,
      ''
    )
    .replace(
      /^(?:please\s+)?(?:autopilot|flow|agent)\b\s*(?:to|for|start|run)?\s*/i,
      ''
    )
    .replace(/^(?:please\s+)?(?:research|investigate|compare|gather|collect)\b\s*/i, '')
    .replace(
      /^(?:ऑटोपायलट|ऑटोपायलट)\s*(?:शुरू|चालू|सुरू)?\s*(?:करो|करा|कर)?\s*/u,
      ''
    )
    .replace(/^(?:संशोधन|शोध|रिसर्च)\s*(?:करो|करा|सुरू करा|कर)?\s*/u, '')
    .trim();
  return text.slice(0, 2000);
}

export function buildObjectiveRevision(
  existingObjective: string,
  spokenRevision: string,
  maxLength = 2000
): string {
  const base = existingObjective.trim();
  const constraint = spokenRevision
    .trim()
    .replace(
      /^(?:change\s+(?:the\s+)?(?:task|objective)\s+to|update\s+(?:the\s+)?(?:task|objective)\s+to|add\s+(?:this\s+)?constraint[:,]?)\s*/i,
      ''
    )
    .replace(/^(?:बदलो|बदला|बदल|बदलून टाका)\s*/u, '')
    .trim();
  if (!constraint) return base.slice(0, maxLength);
  const prefix = 'Spoken revision: ';
  const available = maxLength - base.length - prefix.length - 1;
  if (available < 20) {
    // Preserve the most recent constraint while keeping a clear audit trail.
    const keep = Math.max(40, Math.floor(maxLength * 0.55));
    const shortenedBase = base.slice(0, keep).trimEnd();
    const revised = `${shortenedBase} ${prefix}${constraint}`;
    return revised.slice(0, maxLength);
  }
  return `${base} ${prefix}${constraint.slice(0, available)}`.slice(0, maxLength);
}

export function hasActiveAutopilot(snapshot: AgentSnapshot | null | undefined): boolean {
  if (!snapshot?.activeTask) return false;
  return !['completed', 'failed', 'cancelled', 'blocked'].includes(snapshot.activeTask.state);
}

export function isPendingApproval(
  approval: AgentApprovalRequest | null | undefined
): approval is AgentApprovalRequest {
  return Boolean(approval && approval.status === 'pending');
}

/**
 * Produces a spoken status from real snapshot fields only. It never invents a
 * percentage or completion claim that the agent did not record.
 */
export function describeAutopilotProgress(snapshot: AgentSnapshot | null | undefined): string {
  if (!snapshot?.activeTask) {
    return 'No Autopilot task is currently active.';
  }
  const task: AgentTaskRecord = snapshot.activeTask;
  const plan = snapshot.activePlan;
  const completed = plan?.steps.filter((s) => s.completed).length ?? 0;
  const total = plan?.steps.length ?? 0;
  const bits: string[] = [`Autopilot task: ${task.objective}.`, `State: ${task.state}.`];
  if (task.currentActionLabel) bits.push(`Current action: ${task.currentActionLabel}.`);
  if (task.statusMessage) bits.push(task.statusMessage);
  if (total > 0) bits.push(`${completed} of ${total} planned steps are marked complete.`);
  if (snapshot.pendingApproval?.status === 'pending') {
    bits.push(
      `A consequential action on ${snapshot.pendingApproval.destinationOrigin} is waiting for visual approval in Verb Guard. Voice cannot approve it.`
    );
  }
  if (task.error) bits.push(`The task reported an error: ${task.error}`);
  return bits.join(' ').slice(0, 1200);
}

export function summarizeAutopilotTask(snapshot: AgentSnapshot | null | undefined): {
  taskId: string | null;
  state: string | null;
  text: string;
} {
  if (!snapshot?.activeTask) {
    return { taskId: null, state: null, text: 'No Autopilot task is active.' };
  }
  return {
    taskId: snapshot.activeTask.taskId,
    state: snapshot.activeTask.state,
    text: describeAutopilotProgress(snapshot),
  };
}
