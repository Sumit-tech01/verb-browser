import type { z } from 'zod';
import {
  StructuredBrowserActionProposalSchema,
  StructuredExtractionSchema,
  StructuredIntentSchema,
  StructuredSummarySchema,
  StructuredTaskPlanProposalSchema,
} from '@verb/shared-types';
import { AiRuntimeError } from './errors.js';
import type { AiChatMessage, AiGenerationResult } from './types.js';

export type StructuredTaskKind =
  | 'intent'
  | 'summary'
  | 'extraction'
  | 'action_proposal'
  | 'task_plan';

export interface StructuredTaskDefinition<T> {
  kind: StructuredTaskKind;
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  jsonSchema: Record<string, unknown>;
  systemInstruction: string;
}

export const STRUCTURED_TASK_DEFINITIONS: {
  intent: StructuredTaskDefinition<z.infer<typeof StructuredIntentSchema>>;
  summary: StructuredTaskDefinition<z.infer<typeof StructuredSummarySchema>>;
  extraction: StructuredTaskDefinition<z.infer<typeof StructuredExtractionSchema>>;
  action_proposal: StructuredTaskDefinition<z.infer<typeof StructuredBrowserActionProposalSchema>>;
  task_plan: StructuredTaskDefinition<z.infer<typeof StructuredTaskPlanProposalSchema>>;
} = {
  intent: {
    kind: 'intent',
    schema: StructuredIntentSchema,
    jsonSchema: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          enum: ['navigation', 'search', 'browser_command', 'question', 'task_request'],
        },
        confidence: { type: 'number' },
        summary: { type: 'string' },
      },
      required: ['category', 'confidence', 'summary'],
      additionalProperties: false,
    },
    systemInstruction:
      'Classify the user input as JSON: {"category": "navigation|search|browser_command|question|task_request", "confidence": number 0..1, "summary": string}. Respond with valid JSON only.',
  },
  summary: {
    kind: 'summary',
    schema: StructuredSummarySchema,
    jsonSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        keyPoints: { type: 'array', items: { type: 'string' } },
        readingLevel: { type: 'string', enum: ['brief', 'standard', 'technical'] },
      },
      required: ['title', 'keyPoints', 'readingLevel'],
      additionalProperties: false,
    },
    systemInstruction:
      'Summarize the prompt as JSON: {"title": string, "keyPoints": string[], "readingLevel": "brief"|"standard"|"technical"}. Respond with valid JSON only.',
  },
  extraction: {
    kind: 'extraction',
    schema: StructuredExtractionSchema,
    jsonSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string' },
        facts: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              value: { type: 'string' },
            },
            required: ['label', 'value'],
          },
        },
      },
      required: ['topic', 'facts'],
      additionalProperties: false,
    },
    systemInstruction:
      'Extract key facts as JSON: {"topic": string, "facts": [{"label": string, "value": string}]}. Respond with valid JSON only.',
  },
  action_proposal: {
    kind: 'action_proposal',
    schema: StructuredBrowserActionProposalSchema,
    jsonSchema: {
      type: 'object',
      properties: {
        proposalOnly: { type: 'boolean', enum: [true] },
        tool: {
          type: 'string',
          enum: [
            'navigate',
            'search',
            'observePage',
            'clickElement',
            'typeText',
            'scrollPage',
            'extractText',
            'finishTask',
          ],
        },
        args: { type: 'object' },
        rationale: { type: 'string' },
      },
      required: ['proposalOnly', 'tool', 'args', 'rationale'],
      additionalProperties: false,
    },
    systemInstruction:
      'Propose a single bounded browser action (proposalOnly=true; NEVER auto-executed; NEVER execute JS) as JSON: {"proposalOnly": true, "tool": "navigate|search|observePage|clickElement|typeText|scrollPage|extractText|finishTask", "args": object, "rationale": string}.',
  },
  task_plan: {
    kind: 'task_plan',
    schema: StructuredTaskPlanProposalSchema,
    jsonSchema: {
      type: 'object',
      properties: {
        proposalOnly: { type: 'boolean', enum: [true] },
        objective: { type: 'string' },
        steps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              stepNumber: { type: 'integer' },
              action: { type: 'string' },
              requiresApproval: { type: 'boolean' },
            },
            required: ['stepNumber', 'action', 'requiresApproval'],
          },
        },
      },
      required: ['proposalOnly', 'objective', 'steps'],
      additionalProperties: false,
    },
    systemInstruction:
      'Create a read-only planning proposal (proposalOnly=true; NEVER executed in Phase 3) as JSON: {"proposalOnly": true, "objective": string, "steps": [{"stepNumber": number, "action": string, "requiresApproval": boolean}]}.',
  },
};

export function extractJsonCandidate(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced?.[1]) return fenced[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export function validateStructuredJsonOutput<T>(
  rawText: string,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>
): T {
  const candidate = extractJsonCandidate(rawText);
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(candidate);
  } catch (err) {
    throw new AiRuntimeError(
      'INVALID_STRUCTURED_OUTPUT',
      `Model output is not valid JSON: ${err instanceof Error ? err.message : String(err)}`
    );
  }
  const validated = schema.safeParse(parsedJson);
  if (!validated.success) {
    throw new AiRuntimeError(
      'INVALID_STRUCTURED_OUTPUT',
      `Structured output failed schema validation: ${validated.error.issues
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; ')}`
    );
  }
  return validated.data;
}

export async function runWithStructuredRetries<T>(params: {
  definition: StructuredTaskDefinition<T>;
  userPrompt: string;
  maxRetries?: number;
  invokeModel: (
    messages: AiChatMessage[],
    jsonSchema: Record<string, unknown>
  ) => Promise<AiGenerationResult>;
}): Promise<{ data: T; result: AiGenerationResult; attempts: number }> {
  const maxAttempts = Math.min(3, Math.max(1, (params.maxRetries ?? 1) + 1));
  let messages: AiChatMessage[] = [
    { role: 'system', content: params.definition.systemInstruction },
    { role: 'user', content: params.userPrompt },
  ];

  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const result = await params.invokeModel(messages, params.definition.jsonSchema);
    try {
      const data = validateStructuredJsonOutput(result.text, params.definition.schema);
      return { data, result, attempts: attempt };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      messages = [
        ...messages,
        { role: 'assistant', content: result.text },
        {
          role: 'user',
          content: `Your JSON failed validation (${lastError.message}). Output ONLY corrected JSON matching the schema.`,
        },
      ];
    }
  }
  throw lastError ?? new AiRuntimeError('INVALID_STRUCTURED_OUTPUT', 'Structured generation failed.');
}
