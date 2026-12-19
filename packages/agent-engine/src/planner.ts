import crypto from 'node:crypto';
import type { AiRuntimeManager } from '@verb/ai-runtime';
import type {
  AgentActionCategory,
  AgentAuthorizationEnvelope,
  AgentPlan,
  AgentPlanStep,
  AgentVerificationPredicate,
  AutopilotWorkflowKind,
  TabSnapshot,
} from '@verb/shared-types';

function inferRequiredCategories(workflow: AutopilotWorkflowKind, objective: string): AgentActionCategory[] {
  const cats = new Set<AgentActionCategory>(['read_only', 'navigation']);
  if (workflow === 'product_comparison' || workflow === 'internship_discovery' || /tab/i.test(objective)) {
    cats.add('tab_management');
  }
  if (workflow === 'form_preparation' || /form|fill|enter|type/i.test(objective)) {
    cats.add('safe_interaction');
    cats.add('form_preparation');
  }
  if (/submit|apply|send|purchase|buy|book|post|delete/i.test(objective)) {
    cats.add('consequential_gated');
  }
  if (workflow === 'dynamic_interaction' || /click|step|next/i.test(objective)) {
    cats.add('safe_interaction');
  }
  return Array.from(cats);
}

function buildDeterministicSteps(
  objective: string,
  workflow: AutopilotWorkflowKind,
  permittedOrigins: string[],
  tabs: TabSnapshot[]
): AgentPlanStep[] {
  const steps: AgentPlanStep[] = [];
  let idx = 1;

  const urlMatch = /https?:\/\/[^\s)]+/i.exec(objective);
  if (urlMatch?.[0]) {
    steps.push({
      stepIndex: idx++,
      description: `Navigate within permitted scope to ${urlMatch[0]}`,
      toolHint: 'navigate',
      targetOrigin: permittedOrigins[0],
      requiresApproval: false,
      completed: false,
    });
  }

  steps.push({
    stepIndex: idx++,
    description: 'Observe active webpage structure and interactive references safely',
    toolHint: 'observePage',
    targetOrigin: permittedOrigins[0],
    requiresApproval: false,
    completed: false,
  });

  if (workflow === 'product_comparison' || workflow === 'internship_discovery') {
    const httpTabs = tabs.filter((t) => t.url.startsWith('http') && !t.isPrivate);
    if (httpTabs.length > 1) {
      steps.push({
        stepIndex: idx++,
        description: `Inspect ${Math.min(4, httpTabs.length)} authorized open tabs and extract attributes`,
        toolHint: 'extractText',
        requiresApproval: false,
        completed: false,
      });
    } else {
      steps.push({
        stepIndex: idx++,
        description: 'Extract relevant text and links from the observed webpage',
        toolHint: 'extractText',
        requiresApproval: false,
        completed: false,
      });
    }
  } else if (workflow === 'form_preparation') {
    steps.push({
      stepIndex: idx++,
      description: 'Enter authorized non-sensitive test values into matching text fields',
      toolHint: 'typeText',
      requiresApproval: false,
      completed: false,
    });
    if (/submit|apply|send/i.test(objective)) {
      steps.push({
        stepIndex: idx++,
        description: 'Pause at submission control for explicit single-use human approval',
        toolHint: 'clickElement',
        requiresApproval: true,
        completed: false,
      });
    }
  } else if (workflow === 'dynamic_interaction') {
    steps.push({
      stepIndex: idx++,
      description: 'Interact with permitted visible controls and handle navigation updates',
      toolHint: 'clickElement',
      requiresApproval: false,
      completed: false,
    });
    steps.push({
      stepIndex: idx++,
      description: 'Re-observe refreshed DOM and verify target state',
      toolHint: 'observePage',
      requiresApproval: false,
      completed: false,
    });
  } else {
    steps.push({
      stepIndex: idx++,
      description: 'Extract visible text and verify objective conditions',
      toolHint: 'extractText',
      requiresApproval: false,
      completed: false,
    });
  }

  steps.push({
    stepIndex: idx++,
    description: 'Run Verb Verify checks and generate redacted Verb Proof receipt',
    toolHint: 'finishTask',
    requiresApproval: false,
    completed: false,
  });

  return steps;
}

export async function generateStructuredAgentPlan(input: {
  envelope: AgentAuthorizationEnvelope;
  workflowKind: AutopilotWorkflowKind;
  tabs: TabSnapshot[];
  explicitPredicates?: AgentVerificationPredicate[];
  requireUserReview: boolean;
  aiRuntime?: AiRuntimeManager;
  modelId?: string | null;
  providerId?: 'embedded' | 'ollama';
  aiEnabled?: boolean;
}): Promise<AgentPlan> {
  const deterministicSteps = buildDeterministicSteps(
    input.envelope.objective,
    input.workflowKind,
    input.envelope.permittedOrigins,
    input.tabs
  );

  let steps = deterministicSteps;
  const potentialBlockers: string[] = [];

  if (input.workflowKind === 'form_preparation') {
    potentialBlockers.push('Password, OTP, and payment fields require direct human entry.');
    potentialBlockers.push('Submission actions require single-use human approval.');
  }
  if (input.envelope.permittedOrigins.length === 0) {
    potentialBlockers.push('No starting HTTP origin bound yet; navigation will use explicit user/tab scope.');
  }

  // Optional local-model concise step refinement (never exposes hidden thinking text; bounded timeout)
  if (input.aiRuntime && input.aiEnabled && input.modelId && input.providerId) {
    try {
      const schema = {
        type: 'object',
        properties: {
          steps: {
            type: 'array',
            items: { type: 'string' },
            minItems: 1,
            maxItems: 6,
          },
        },
        required: ['steps'],
        additionalProperties: false,
      };
      const res = await input.aiRuntime.streamGenerate({
        providerId: input.providerId,
        modelId: input.modelId,
        messages: [
          {
            role: 'system',
            content:
              'Return JSON {"steps": ["..."]} with 2 to 5 concise safe browser plan step descriptions. Never include OS commands or hidden reasoning.',
          },
          {
            role: 'user',
            content: `Objective: ${input.envelope.objective}\nPermitted origins: ${input.envelope.permittedOrigins.join(', ') || 'active tab'}`,
          },
        ],
        jsonSchema: schema,
        temperature: 0.1,
        timeoutMs: 12_000,
        onToken: () => {},
      });
      const parsed = JSON.parse(res.text) as { steps?: unknown };
      if (Array.isArray(parsed.steps) && parsed.steps.length >= 2) {
        const cleanSteps = parsed.steps
          .map((s) => String(s || '').trim().slice(0, 180))
          .filter(Boolean)
          .slice(0, 6);
        if (cleanSteps.length >= 2) {
          steps = cleanSteps.map((desc, idx) => ({
            stepIndex: idx + 1,
            description: desc,
            requiresApproval: /submit|apply|send|purchase|buy|delete/i.test(desc),
            completed: false,
          }));
        }
      }
    } catch {
      // Deterministic plan remains intact cleanly if local model is slow or unavailable.
    }
  }

  const verificationCriteria: AgentVerificationPredicate[] =
    input.explicitPredicates && input.explicitPredicates.length > 0
      ? input.explicitPredicates
      : [
          {
            id: 'vp-origin',
            kind: 'url_origin_in',
            expected: input.envelope.permittedOrigins[0] || 'http',
            required: true,
          },
        ];

  return {
    planId: `plan-${crypto.randomUUID().slice(0, 8)}`,
    objective: input.envelope.objective,
    requiredOutcomes: [input.envelope.objective],
    userConstraints: [
      `Max ${input.envelope.maxSteps} steps`,
      `Permitted origins: ${input.envelope.permittedOrigins.join(', ') || 'user-authorized tabs only'}`,
      'Passwords, OTPs, payments, and external live submits stay blocked/user-controlled',
    ],
    steps,
    expectedSources: input.envelope.permittedOrigins,
    requiredPermissions: inferRequiredCategories(input.workflowKind, input.envelope.objective),
    potentialBlockers,
    verificationCriteria,
    completionConditions: verificationCriteria.map((v) => `${v.kind}: ${v.expected}`),
    requiresUserReview: input.requireUserReview,
    createdAt: Date.now(),
    revision: 1,
    variables: {},
    inputParameters: {},
    outputMapping: {},
    executionHistory: [],
    currentCheckpoint: null,
    maxLoopIterations: input.envelope.maxSteps,
    onGlobalFailure: 'cancel',
  };
}
