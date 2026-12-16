import type { AiProviderId } from '@verb/shared-types';
import type {
  AiGenerateOptions,
  AiGenerationResult,
  AiProviderAvailability,
  AiProviderDiagnostics,
  AiStreamTokenEvent,
} from './types.js';

export interface AiProvider {
  readonly id: AiProviderId;
  init(): Promise<void>;
  detectAvailability(): Promise<AiProviderAvailability>;
  listModels(): Promise<AiProviderAvailability['models']>;
  loadModel(
    modelId: string,
    opts?: { contextLength?: number; cpuThreads?: number; gpuLayers?: number | 'auto' }
  ): Promise<{ loadMs: number }>;
  unloadModel(): Promise<void>;
  stream(
    options: AiGenerateOptions,
    onToken: (ev: AiStreamTokenEvent) => void
  ): Promise<AiGenerationResult>;
  cancel(requestId?: string): Promise<void>;
  getDiagnostics(): AiProviderDiagnostics;
  dispose(): Promise<void>;
}
