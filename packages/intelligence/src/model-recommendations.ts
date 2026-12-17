import type { AiProviderAvailability } from '@verb/ai-runtime';
import type {
  AiProviderId,
  AiRuntimeSettings,
  AssistantModelRecommendation,
  InstalledModelRecord,
} from '@verb/shared-types';

export function buildModelRecommendations(input: {
  installedModels: InstalledModelRecord[];
  ollamaAvailability?: AiProviderAvailability;
}): AssistantModelRecommendation[] {
  const recommendations: AssistantModelRecommendation[] = [];

  const qwen05 = input.installedModels.find((m) => m.id === 'qwen2.5-0.5b-instruct-q4_k_m');
  if (qwen05) {
    recommendations.push({
      modelId: qwen05.id,
      provider: 'embedded',
      tierLabel: 'fast',
      reason: 'Fastest bundled local model (~491 MB) for quick English summaries, definitions, and lightweight chat.',
      warning: 'Small 0.5B capacity can repeat text on complex Marathi translation or multi-tab comparisons.',
    });
  }

  const qwen15 = input.installedModels.find((m) => m.id === 'qwen2.5-1.5b-instruct-q4_k_m');
  if (qwen15) {
    recommendations.push({
      modelId: qwen15.id,
      provider: 'embedded',
      tierLabel: 'quality',
      reason: 'Recommended embedded quality model (1.12 GB) with much better English/Hindi reasoning, multi-tab comparison, and citation formatting.',
      warning: 'Slower CPU generation than 0.5B on Intel macOS (~2x prompt & decode time); verify Marathi outputs carefully.',
    });
  }

  const qwen3_08 = input.installedModels.find((m) => m.id === 'qwen3.5-0.8b-q4_k_m');
  if (qwen3_08) {
    recommendations.push({
      modelId: qwen3_08.id,
      provider: 'embedded',
      tierLabel: 'fast',
      reason: 'Compact Qwen3.5 0.8B GGUF balancing speed and multilingual responsiveness.',
      warning: 'Disable extended thinking in Eco/Balanced modes to keep first-token latency responsive.',
    });
  }

  const qwen3_17 = input.installedModels.find((m) => m.id === 'qwen3-1.7b-q4_k_m');
  if (qwen3_17) {
    recommendations.push({
      modelId: qwen3_17.id,
      provider: 'embedded',
      tierLabel: 'quality',
      reason: 'Strong 1.7B instruction-tuned embedded candidate for structured analysis and bilingual explanations.',
      warning: null,
    });
  }

  const qwen3_2b = input.installedModels.find((m) => m.id === 'qwen3.5-2b-q4_k_m');
  if (qwen3_2b) {
    recommendations.push({
      modelId: qwen3_2b.id,
      provider: 'embedded',
      tierLabel: 'quality',
      reason: 'Higher-capacity 2B embedded model for multi-tab comparison, drafting, and multilingual Hindi/Marathi tasks.',
      warning: 'Higher memory footprint (~2.3 GB GGUF + context) on 16 GB machines.',
    });
  }

  if (input.ollamaAvailability?.available) {
    for (const om of input.ollamaAvailability.models) {
      const isQwen35 = om.id.toLowerCase().includes('qwen3.5:2b');
      recommendations.push({
        modelId: om.id,
        provider: 'ollama',
        tierLabel: isQwen35 ? 'quality' : 'fast',
        reason: isQwen35
          ? 'Installed local Ollama Qwen3.5 2B model — strong reasoning, JSON structure, and English/Hindi quality with thinking disabled.'
          : `Detected local Ollama model (${om.displayName}).`,
        warning: isQwen35
          ? 'CPU-only on Intel macOS (~7-10 tok/s); keep thinking disabled. Technical English->Hindi/Marathi translations on ~2B models can hallucinate terms — verify translations carefully.'
          : null,
      });
    }
  }

  return recommendations;
}

export function resolveEffectiveModelSelection(input: {
  settings: AiRuntimeSettings;
  lockedModelId: string | null;
  installedModels: InstalledModelRecord[];
  ollamaAvailability?: AiProviderAvailability;
}): { provider: AiProviderId; modelId: string } | null {
  const candidates: Array<{ provider: AiProviderId; modelId: string }> = [];
  for (const m of input.installedModels) {
    candidates.push({ provider: 'embedded', modelId: m.id });
  }
  if (input.ollamaAvailability?.available) {
    for (const m of input.ollamaAvailability.models) {
      candidates.push({ provider: 'ollama', modelId: m.id });
    }
  }

  if (candidates.length === 0) return null;

  if (input.lockedModelId) {
    const locked = candidates.find((c) => c.modelId === input.lockedModelId);
    if (locked) return locked;
  }

  if (input.settings.selectedModelId) {
    const selectedSameProvider = candidates.find(
      (c) =>
        c.provider === input.settings.selectedProvider &&
        c.modelId === input.settings.selectedModelId
    );
    if (selectedSameProvider) return selectedSameProvider;

    const selectedAny = candidates.find((c) => c.modelId === input.settings.selectedModelId);
    if (selectedAny) return selectedAny;
  }

  const preferredOrder = [
    'qwen2.5-1.5b-instruct-q4_k_m',
    'qwen3.5-2b-q4_k_m',
    'qwen3-1.7b-q4_k_m',
    'qwen3.5:2b',
    'qwen3.5-0.8b-q4_k_m',
    'qwen2.5-0.5b-instruct-q4_k_m',
  ];
  for (const id of preferredOrder) {
    const match = candidates.find((c) => c.modelId === id);
    if (match) return match;
  }

  return candidates[0] ?? null;
}
