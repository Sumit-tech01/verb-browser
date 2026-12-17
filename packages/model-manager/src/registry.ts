import { z } from 'zod';
import { sanitizeUntrustedFilename } from '@verb/security';
import type { ModelRegistryEntry, VerbPulseHardwareReport } from '@verb/shared-types';

const APPROVED_INITIAL_HOSTS = new Set([
  'huggingface.co',
  'hf.co',
]);

// Hugging Face serves LFS/Xet binaries over verified HTTPS CDN redirects after initial manifest URL validation.
const APPROVED_REDIRECT_SUFFIXES = [
  '.huggingface.co',
  '.hf.co',
  '.xethub.hf.co',
  '.cloudfront.net',
];

export const CURATED_MODEL_REGISTRY: ModelRegistryEntry[] = [
  {
    id: 'qwen2.5-0.5b-instruct-q4_k_m',
    displayName: 'Qwen2.5 0.5B Instruct (Q4_K_M)',
    family: 'qwen2.5',
    version: '2.5',
    publisher: 'Qwen (Alibaba Cloud)',
    parameterCount: '0.5B',
    quantization: 'Q4_K_M',
    format: 'gguf',
    tier: 'tier2',
    downloadSizeBytes: 491_400_032,
    filename: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
    sourceUrl: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',
    sha256: '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db',
    license: 'Apache-2.0',
    requiredNotice: 'Apache License 2.0 (Qwen/Qwen2.5-0.5B-Instruct-GGUF)',
    capabilities: ['chat', 'summarization', 'extraction', 'structured_json', 'multilingual'],
    supportedLanguages: ['en', 'zh', 'multilingual'],
    recommendedMinRamGB: 4,
    recommendedMinDiskGB: 2,
    contextLength: 32768,
    runtimeCompatibility: ['embedded'],
    verifiedDate: '2026-12-16',
  },
  {
    id: 'qwen3.5-0.8b-q4_k_m',
    displayName: 'Qwen3.5 0.8B (Q4_K_M)',
    family: 'qwen3.5',
    version: '3.5',
    publisher: 'Qwen / Unsloth GGUF',
    parameterCount: '0.8B',
    quantization: 'Q4_K_M',
    format: 'gguf',
    tier: 'tier2',
    downloadSizeBytes: 532_517_120,
    filename: 'Qwen3.5-0.8B-Q4_K_M.gguf',
    sourceUrl: 'https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/main/Qwen3.5-0.8B-Q4_K_M.gguf',
    sha256: 'bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517',
    license: 'Apache-2.0',
    requiredNotice: 'Apache License 2.0 (Qwen/Qwen3.5-0.8B)',
    capabilities: ['chat', 'summarization', 'extraction', 'structured_json', 'thinking', 'multilingual'],
    supportedLanguages: ['en', 'hi', 'multilingual'],
    recommendedMinRamGB: 4,
    recommendedMinDiskGB: 2,
    contextLength: 32768,
    runtimeCompatibility: ['embedded'],
    verifiedDate: '2026-12-16',
  },
  {
    id: 'qwen2.5-1.5b-instruct-q4_k_m',
    displayName: 'Qwen2.5 1.5B Instruct (Q4_K_M)',
    family: 'qwen2.5',
    version: '2.5',
    publisher: 'Qwen (Alibaba Cloud)',
    parameterCount: '1.5B',
    quantization: 'Q4_K_M',
    format: 'gguf',
    tier: 'tier2',
    downloadSizeBytes: 1_117_320_736,
    filename: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
    sourceUrl: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
    sha256: '6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e',
    license: 'Apache-2.0',
    requiredNotice: 'Apache License 2.0 (Qwen/Qwen2.5-1.5B-Instruct-GGUF)',
    capabilities: ['chat', 'summarization', 'extraction', 'structured_json', 'tool_proposals', 'multilingual'],
    supportedLanguages: ['en', 'zh', 'multilingual'],
    recommendedMinRamGB: 8,
    recommendedMinDiskGB: 3,
    contextLength: 32768,
    runtimeCompatibility: ['embedded'],
    verifiedDate: '2026-12-16',
  },
  {
    id: 'qwen3-1.7b-q4_k_m',
    displayName: 'Qwen3 1.7B (Q4_K_M)',
    family: 'qwen3',
    version: '3.0',
    publisher: 'Qwen / ggml-org GGUF',
    parameterCount: '1.7B',
    quantization: 'Q4_K_M',
    format: 'gguf',
    tier: 'tier2',
    downloadSizeBytes: 1_282_439_264,
    filename: 'Qwen3-1.7B-Q4_K_M.gguf',
    sourceUrl: 'https://huggingface.co/ggml-org/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf',
    sha256: 'd2387ca2dbfee2ffabce7120d3770dadca0b293052bc2f0e138fdc940d9bc7b5',
    license: 'Apache-2.0',
    requiredNotice: 'Apache License 2.0 (Qwen/Qwen3-1.7B)',
    capabilities: ['chat', 'summarization', 'extraction', 'structured_json', 'tool_proposals', 'thinking', 'multilingual'],
    supportedLanguages: ['en', 'hi', 'multilingual'],
    recommendedMinRamGB: 8,
    recommendedMinDiskGB: 3,
    contextLength: 32768,
    runtimeCompatibility: ['embedded'],
    verifiedDate: '2026-12-16',
  },
  {
    id: 'smollm2-1.7b-instruct-q4_k_m',
    displayName: 'SmolLM2 1.7B Instruct (Q4_K_M)',
    family: 'smollm2',
    version: '2.0',
    publisher: 'HuggingFaceTB / Bartowski GGUF',
    parameterCount: '1.7B',
    quantization: 'Q4_K_M',
    format: 'gguf',
    tier: 'tier2',
    downloadSizeBytes: 1_055_609_824,
    filename: 'SmolLM2-1.7B-Instruct-Q4_K_M.gguf',
    sourceUrl: 'https://huggingface.co/bartowski/SmolLM2-1.7B-Instruct-GGUF/resolve/main/SmolLM2-1.7B-Instruct-Q4_K_M.gguf',
    sha256: '77665ea4815999596525c636fbeb56ba8b080b46ae85efef4f0d986a139834d7',
    license: 'Apache-2.0',
    requiredNotice: 'Apache License 2.0 (HuggingFaceTB/SmolLM2-1.7B-Instruct)',
    capabilities: ['chat', 'summarization', 'extraction', 'structured_json'],
    supportedLanguages: ['en'],
    recommendedMinRamGB: 8,
    recommendedMinDiskGB: 3,
    contextLength: 8192,
    runtimeCompatibility: ['embedded'],
    verifiedDate: '2026-12-16',
  },
  {
    id: 'qwen3.5-2b-q4_k_m',
    displayName: 'Qwen3.5 2B (Q4_K_M)',
    family: 'qwen3.5',
    version: '3.5',
    publisher: 'Qwen / Unsloth GGUF',
    parameterCount: '1.9B',
    quantization: 'Q4_K_M',
    format: 'gguf',
    tier: 'tier2',
    downloadSizeBytes: 1_280_835_840,
    filename: 'Qwen3.5-2B-Q4_K_M.gguf',
    sourceUrl: 'https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf',
    sha256: 'aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223',
    license: 'Apache-2.0',
    requiredNotice: 'Apache License 2.0 (Qwen/Qwen3.5-2B)',
    capabilities: ['chat', 'summarization', 'extraction', 'structured_json', 'tool_proposals', 'thinking', 'multilingual'],
    supportedLanguages: ['en', 'hi', 'multilingual'],
    recommendedMinRamGB: 8,
    recommendedMinDiskGB: 3,
    contextLength: 32768,
    runtimeCompatibility: ['embedded'],
    verifiedDate: '2026-12-16',
  },
  {
    id: 'qwen3-4b-q4_k_m',
    displayName: 'Qwen3 4B (Q4_K_M)',
    family: 'qwen3',
    version: '3.0',
    publisher: 'Qwen (Alibaba Cloud)',
    parameterCount: '4B',
    quantization: 'Q4_K_M',
    format: 'gguf',
    tier: 'tier3',
    downloadSizeBytes: 2_497_280_256,
    filename: 'Qwen3-4B-Q4_K_M.gguf',
    sourceUrl: 'https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf',
    sha256: '7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5',
    license: 'Apache-2.0',
    requiredNotice: 'Apache License 2.0 (Qwen/Qwen3-4B-GGUF)',
    capabilities: ['chat', 'summarization', 'extraction', 'structured_json', 'tool_proposals', 'thinking', 'multilingual'],
    supportedLanguages: ['en', 'hi', 'multilingual'],
    recommendedMinRamGB: 16,
    recommendedMinDiskGB: 5,
    contextLength: 32768,
    runtimeCompatibility: ['embedded'],
    verifiedDate: '2026-12-16',
  },
];

export const ModelRegistryManifestSchema = z.object({
  id: z.string().regex(/^[a-z0-9._-]{3,80}$/),
  displayName: z.string().min(2).max(120),
  family: z.string().min(2).max(40),
  version: z.string().min(1).max(20),
  publisher: z.string().min(2).max(120),
  parameterCount: z.string().min(1).max(20),
  quantization: z.string().min(2).max(20),
  format: z.literal('gguf'),
  tier: z.enum(['tier2', 'tier3']),
  downloadSizeBytes: z.number().int().positive(),
  filename: z
    .string()
    .min(5)
    .max(128)
    .refine((f) => f.endsWith('.gguf') && sanitizeUntrustedFilename(f) === f, {
      message: 'Filename must be a sanitized .gguf basename',
    }),
  sourceUrl: z.string().url(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  license: z.string().min(2).max(80),
  requiredNotice: z.string().min(2).max(240),
  capabilities: z.array(z.string()).min(1).max(64),
  supportedLanguages: z.array(z.string()).min(1).max(64),
  recommendedMinRamGB: z.number().positive(),
  recommendedMinDiskGB: z.number().positive(),
  contextLength: z.number().int().min(512),
  runtimeCompatibility: z.array(z.enum(['embedded', 'ollama'])).min(1).max(4),
  verifiedDate: z.string().min(8).max(20),
});

export function isApprovedModelDownloadUrl(rawUrl: string, allowRedirectHost = false): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (APPROVED_INITIAL_HOSTS.has(host)) return true;
    if (allowRedirectHost) {
      return APPROVED_REDIRECT_SUFFIXES.some((sfx) => host === sfx.slice(1) || host.endsWith(sfx));
    }
    return false;
  } catch {
    return false;
  }
}

export function validateRegistryManifest(entry: ModelRegistryEntry): { ok: boolean; error?: string } {
  const parsed = ModelRegistryManifestSchema.safeParse(entry);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message || 'Invalid manifest' };
  }
  if (!isApprovedModelDownloadUrl(entry.sourceUrl, false)) {
    return { ok: false, error: `Untrusted download source host in ${entry.sourceUrl}` };
  }
  return { ok: true };
}

export function getCuratedRegistry(): ModelRegistryEntry[] {
  return CURATED_MODEL_REGISTRY.filter((m) => validateRegistryManifest(m).ok);
}

export function getRegistryEntryById(id: string): ModelRegistryEntry | null {
  if (!/^[a-z0-9._-]{3,80}$/.test(id)) return null;
  const found = CURATED_MODEL_REGISTRY.find((m) => m.id === id);
  if (!found || !validateRegistryManifest(found).ok) return null;
  return found;
}

/**
 * Selects a balanced starter model considering actual free RAM, CPU/GPU acceleration, and disk space.
 * Never infers acceleration compatibility from RAM alone.
 */
export function recommendModelForHardware(
  report: VerbPulseHardwareReport,
  registry: ModelRegistryEntry[] = getCuratedRegistry()
): { recommendedId: string | null; compatibleIds: string[]; notes: string[] } {
  const totalRamGB = report.totalMemoryBytes / 1024 ** 3;
  const freeDiskGB = report.diskAvailableBytes !== null ? report.diskAvailableBytes / 1024 ** 3 : null;
  const hasGpuOffload = report.embeddedBackend.supportsGpuOffloading;

  const compatible = registry.filter((m) => {
    if (totalRamGB < m.recommendedMinRamGB) return false;
    if (freeDiskGB !== null && freeDiskGB < m.recommendedMinDiskGB) return false;
    return true;
  });

  const notes: string[] = [];
  if (!hasGpuOffload) {
    notes.push(
      'Embedded runtime runs on CPU only on this platform; compact Q4_K_M models (0.5B–1.5B) are prioritized for lower cold-load and token latency.'
    );
  }
  if (totalRamGB < 8) {
    notes.push('Under 8 GB system RAM detected; limiting recommendations to sub-1B quantized models.');
  }

  let recommended: ModelRegistryEntry | undefined;
  if (!hasGpuOffload) {
    // On CPU-only hosts (e.g. Intel macOS), prioritize fast Q4 0.5B–0.8B–1.5B over heavy 4B weights.
    recommended =
      compatible.find((m) => m.id === 'qwen2.5-0.5b-instruct-q4_k_m') ??
      compatible.find((m) => m.id === 'qwen2.5-1.5b-instruct-q4_k_m') ??
      compatible[0];
  } else {
    recommended =
      compatible.find((m) => m.id === 'qwen3-1.7b-q4_k_m') ??
      compatible.find((m) => m.id === 'qwen2.5-1.5b-instruct-q4_k_m') ??
      compatible[0];
  }

  return {
    recommendedId: recommended?.id ?? null,
    compatibleIds: compatible.map((c) => c.id),
    notes,
  };
}
