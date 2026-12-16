import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { promisify } from 'node:util';
import type { DetectedGpuInfo, VerbPulseHardwareReport } from '@verb/shared-types';
import { getCuratedRegistry, recommendModelForHardware } from './registry.js';

const execFileAsync = promisify(execFile);

export interface HardwareProbeDeps {
  modelsDir: string;
  probeEmbeddedBackend?: () => Promise<VerbPulseHardwareReport['embeddedBackend']>;
  probeOllamaBackend?: () => Promise<VerbPulseHardwareReport['ollamaBackend']>;
  probePowerState?: () => Promise<VerbPulseHardwareReport['powerState']>;
  extraGpus?: DetectedGpuInfo[];
}

async function detectPlatformGpus(): Promise<DetectedGpuInfo[]> {
  if (process.platform === 'darwin') {
    try {
      const { stdout } = await execFileAsync(
        'system_profiler',
        ['SPDisplaysDataType', '-json'],
        { timeout: 4000 }
      );
      const parsed = JSON.parse(stdout) as {
        SPDisplaysDataType?: Array<Record<string, unknown>>;
      };
      const items = parsed.SPDisplaysDataType ?? [];
      return items
        .map((gpu) => {
          const name = String(gpu.sppci_model || gpu._name || 'Unknown GPU');
          const vendor = String(gpu.spdisplays_vendor || gpu.sppci_vendor || 'Unknown');
          const rawVram = String(gpu.spdisplays_vram || gpu.spdisplays_vram_shared || '');
          let vramMB: number | null = null;
          const gbMatch = /(\d+(?:\.\d+)?)\s*GB/i.exec(rawVram);
          const mbMatch = /(\d+)\s*MB/i.exec(rawVram);
          if (gbMatch?.[1]) vramMB = Math.round(Number(gbMatch[1]) * 1024);
          else if (mbMatch?.[1]) vramMB = Number(mbMatch[1]);
          const metalStr = String(gpu.spdisplays_mtlgpufamilysupport || gpu.spdisplays_metal || '');
          return {
            name,
            vendor,
            vramMB,
            metalSupported: /metal/i.test(metalStr) ? true : undefined,
          } satisfies DetectedGpuInfo;
        })
        .filter((g) => Boolean(g.name));
    } catch {
      return [];
    }
  }
  return [];
}

function getDiskFreeBytes(targetDir: string): number | null {
  try {
    fs.mkdirSync(targetDir, { recursive: true });
    const stats = fs.statfsSync(targetDir);
    return Number(stats.bavail) * Number(stats.bsize);
  } catch {
    return null;
  }
}

export async function detectOllamaBackendDefault(
  endpoint = 'http://127.0.0.1:11434'
): Promise<VerbPulseHardwareReport['ollamaBackend']> {
  if (process.env.VERB_DISABLE_OLLAMA_PROBE === '1') {
    return {
      available: false,
      endpoint,
      models: [],
      error: 'Probe disabled via VERB_DISABLE_OLLAMA_PROBE=1',
    };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2000);
  try {
    const [tagsRes, psRes] = await Promise.all([
      fetch(`${endpoint}/api/tags`, { signal: ctrl.signal }),
      fetch(`${endpoint}/api/ps`, { signal: ctrl.signal }).catch(() => null),
    ]);
    if (!tagsRes.ok) {
      return {
        available: false,
        endpoint,
        models: [],
        error: `HTTP ${tagsRes.status}`,
      };
    }
    const tagsJson = (await tagsRes.json()) as {
      models?: Array<{
        name?: string;
        size?: number;
        details?: {
          quantization_level?: string;
          parameter_size?: string;
          family?: string;
        };
      }>;
    };
    const psJson = psRes?.ok
      ? ((await psRes.json()) as {
          models?: Array<{ name?: string; size_vram?: number }>;
        })
      : { models: [] };

    const vramByModel = new Map<string, number>();
    for (const pm of psJson.models ?? []) {
      if (pm.name) vramByModel.set(pm.name, Number(pm.size_vram || 0));
    }

    const models = (tagsJson.models ?? [])
      .filter((m) => Boolean(m.name))
      .map((m) => ({
        name: String(m.name),
        sizeBytes: Number(m.size || 0),
        quantization: m.details?.quantization_level ?? null,
        parameterSize: m.details?.parameter_size ?? null,
        family: m.details?.family ?? null,
        vramBytes: vramByModel.get(String(m.name)) ?? 0,
      }));

    return {
      available: true,
      endpoint,
      models,
      error: null,
    };
  } catch (err) {
    return {
      available: false,
      endpoint,
      models: [],
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function detectVerbPulseHardware(
  deps: HardwareProbeDeps
): Promise<VerbPulseHardwareReport> {
  const cpus = os.cpus();
  const logicalCores = cpus.length;
  const physicalCores =
    process.platform === 'darwin'
      ? Math.max(1, Math.floor(logicalCores / 2))
      : null;

  const [gpus, embeddedBackend, ollamaBackend, powerState] = await Promise.all([
    deps.extraGpus ? Promise.resolve(deps.extraGpus) : detectPlatformGpus(),
    deps.probeEmbeddedBackend
      ? deps.probeEmbeddedBackend()
      : Promise.resolve({
          available: false,
          runtime: 'unavailable' as const,
          gpuBackend: false as const,
          supportsGpuOffloading: false,
          vramTotalBytes: 0,
          vramFreeBytes: 0,
          accelerationSummary: 'Not probed',
          blockerReason: null,
        }),
    deps.probeOllamaBackend ? deps.probeOllamaBackend() : detectOllamaBackendDefault(),
    deps.probePowerState
      ? deps.probePowerState()
      : Promise.resolve({ onBattery: null, source: 'Unavailable' }),
  ]);

  const draft: VerbPulseHardwareReport = {
    detectedAt: Date.now(),
    platform: process.platform,
    arch: process.arch,
    osRelease: os.release(),
    cpuModel: cpus[0]?.model || 'Unknown CPU',
    logicalCores,
    physicalCores,
    totalMemoryBytes: os.totalmem(),
    freeMemoryBytes: os.freemem(),
    diskAvailableBytes: getDiskFreeBytes(deps.modelsDir),
    gpus,
    embeddedBackend,
    ollamaBackend,
    powerState,
    recommendedModelId: null,
    compatibilityNotes: [],
  };

  const rec = recommendModelForHardware(draft, getCuratedRegistry());
  draft.recommendedModelId = rec.recommendedId;
  draft.compatibilityNotes = rec.notes;
  return draft;
}
