import type { AiPerformanceProfileConfig, AiRuntimeSettings } from '@verb/shared-types';
import type { EffectiveExecutionConfig } from './types.js';

const FALLBACK_BALANCED: AiPerformanceProfileConfig = {
  id: 'balanced',
  label: 'Balanced Mode',
  description: 'Adaptive CPU/GPU resource limits, 4096 context, 5 min idle unload.',
  maxConcurrent: 1,
  contextLength: 4096,
  maxOutputTokens: 512,
  cpuThreads: 6,
  gpuLayers: 'auto',
  idleUnloadMinutes: 5,
  keepAliveSeconds: 300,
  enableThinking: false,
  memoryBudgetMB: 3072,
};

export function resolveExecutionConfig(
  settings: AiRuntimeSettings,
  profiles: AiPerformanceProfileConfig[]
): EffectiveExecutionConfig {
  const base =
    profiles.find((p) => p.id === settings.operatingMode) ??
    profiles.find((p) => p.id === 'balanced') ??
    FALLBACK_BALANCED;

  const contextLength = Math.min(
    32768,
    Math.max(512, settings.customContextLength ?? base.contextLength)
  );
  const maxOutputTokens = Math.min(
    contextLength - 128,
    Math.max(32, settings.customMaxOutputTokens ?? base.maxOutputTokens)
  );
  const cpuThreads = Math.min(64, Math.max(1, settings.customCpuThreads ?? base.cpuThreads));

  return {
    mode: base.id,
    profileConfig: base,
    contextLength,
    maxOutputTokens,
    cpuThreads,
    gpuLayers: base.gpuLayers,
    idleUnloadMinutes: base.idleUnloadMinutes,
    keepAliveSeconds: base.keepAliveSeconds,
    enableThinking: settings.enableThinking ?? base.enableThinking,
    memoryBudgetMB: base.memoryBudgetMB,
  };
}
