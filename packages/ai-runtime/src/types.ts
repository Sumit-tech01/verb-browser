import { z } from 'zod';
import type {
  AiGenerationStats,
  AiOperatingMode,
  AiPerformanceProfileConfig,
  AiProviderId,
} from '@verb/shared-types';

export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiGenerateOptions {
  requestId: string;
  modelId: string;
  messages: AiChatMessage[];
  contextLength: number;
  maxOutputTokens: number;
  cpuThreads: number;
  gpuLayers: number | 'auto';
  keepAliveSeconds: number;
  enableThinking: boolean;
  temperature?: number;
  jsonSchema?: Record<string, unknown>;
  timeoutMs?: number;
}

export interface AiStreamTokenEvent {
  requestId: string;
  delta: string;
  thinkingDelta?: string;
}

export interface AiGenerationResult {
  requestId: string;
  text: string;
  thinkingText?: string;
  stats: AiGenerationStats;
}

export interface AiProviderAvailability {
  available: boolean;
  provider: AiProviderId;
  detail: string;
  models: Array<{
    id: string;
    displayName: string;
    sizeBytes?: number;
    parameterSize?: string | null;
    quantization?: string | null;
    capabilities?: string[];
  }>;
}

export interface AiProviderDiagnostics {
  provider: AiProviderId;
  loadedModelId: string | null;
  gpuBackend: string | false;
  supportsGpuOffloading: boolean;
  workerState?: 'stopped' | 'starting' | 'ready' | 'error';
  crashCount?: number;
  lastError: string | null;
}

export interface EffectiveExecutionConfig {
  mode: AiOperatingMode;
  profileConfig: AiPerformanceProfileConfig;
  contextLength: number;
  maxOutputTokens: number;
  cpuThreads: number;
  gpuLayers: number | 'auto';
  idleUnloadMinutes: number;
  keepAliveSeconds: number;
  enableThinking: boolean;
  memoryBudgetMB: number;
}

// Strict Zod schemas for Electron UtilityProcess <-> Main messaging
export const WorkerInboundMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('probe'), id: z.string() }),
  z.object({
    type: z.literal('load_model'),
    id: z.string(),
    modelId: z.string(),
    filePath: z.string().min(1),
    contextLength: z.number().int().min(256).max(32768),
    cpuThreads: z.number().int().min(1).max(64),
    gpuLayers: z.union([z.number().int().min(0).max(256), z.literal('auto')]),
  }),
  z.object({ type: z.literal('unload_model'), id: z.string() }),
  z.object({
    type: z.literal('generate'),
    id: z.string(),
    requestId: z.string(),
    modelId: z.string(),
    filePath: z.string().min(1),
    messages: z
      .array(
        z.object({
          role: z.enum(['system', 'user', 'assistant']),
          content: z.string().max(120000),
        })
      )
      .max(200),
    contextLength: z.number().int().min(256).max(32768),
    maxOutputTokens: z.number().int().min(1).max(4096),
    cpuThreads: z.number().int().min(1).max(64),
    gpuLayers: z.union([z.number().int().min(0).max(256), z.literal('auto')]),
    temperature: z.number().min(0).max(2).optional(),
    jsonSchema: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({ type: z.literal('cancel'), requestId: z.string() }),
  z.object({ type: z.literal('dispose'), id: z.string() }),
]);

export type WorkerInboundMessage = z.infer<typeof WorkerInboundMessageSchema>;

export const WorkerOutboundMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready') }),
  z.object({
    type: z.literal('probe_result'),
    id: z.string(),
    available: z.boolean(),
    gpuBackend: z.union([z.string(), z.literal(false)]),
    supportsGpuOffloading: z.boolean(),
    cpuMathCores: z.number().int(),
    vramTotalBytes: z.number(),
    vramFreeBytes: z.number(),
    error: z.string().nullable(),
  }),
  z.object({
    type: z.literal('load_result'),
    id: z.string(),
    ok: z.boolean(),
    modelId: z.string(),
    loadMs: z.number(),
    error: z.string().nullable(),
  }),
  z.object({
    type: z.literal('unload_result'),
    id: z.string(),
    ok: z.boolean(),
  }),
  z.object({
    type: z.literal('token'),
    requestId: z.string(),
    delta: z.string(),
  }),
  z.object({
    type: z.literal('done'),
    requestId: z.string(),
    text: z.string(),
    stats: z.object({
      requestId: z.string(),
      provider: z.literal('embedded'),
      modelId: z.string(),
      coldLoadMs: z.number(),
      ttftMs: z.number().nullable(),
      promptEvalTokens: z.number(),
      promptEvalMs: z.number(),
      generatedTokens: z.number(),
      generationMs: z.number(),
      tokensPerSec: z.number().nullable(),
      totalDurationMs: z.number(),
      cancelled: z.boolean(),
      finishedAt: z.number(),
      error: z.string().nullable(),
    }),
  }),
  z.object({
    type: z.literal('error'),
    id: z.string().optional(),
    requestId: z.string().optional(),
    code: z.string(),
    message: z.string(),
  }),
]);

export type WorkerOutboundMessage = z.infer<typeof WorkerOutboundMessageSchema>;
