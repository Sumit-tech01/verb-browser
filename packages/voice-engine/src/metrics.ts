export type VoiceMetricName =
  | 'speech_onset'
  | 'endpoint_to_transcript'
  | 'transcript_to_route'
  | 'response_first_token'
  | 'response_to_first_audio'
  | 'interrupt_to_playback_stop'
  | 'transcription_total'
  | 'synthesis_total';

export interface VoiceMetricsSnapshot {
  samples: number;
  averageMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
}

/**
 * Local in-memory latency tracker. Values are never transmitted; they only
 * power honest diagnostics/benchmarks in the app.
 */
export class VoiceLatencyTracker {
  private readonly values = new Map<VoiceMetricName, number[]>();
  private readonly maxSamples: number;

  constructor(maxSamples = 200) {
    this.maxSamples = Math.max(10, maxSamples);
  }

  record(name: VoiceMetricName, ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) return;
    const arr = this.values.get(name) ?? [];
    arr.push(Math.round(ms));
    if (arr.length > this.maxSamples) arr.shift();
    this.values.set(name, arr);
  }

  snapshot(name: VoiceMetricName): VoiceMetricsSnapshot {
    const arr = [...(this.values.get(name) ?? [])].sort((a, b) => a - b);
    if (arr.length === 0) {
      return { samples: 0, averageMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0 };
    }
    const percentile = (p: number): number => arr[Math.min(arr.length - 1, Math.floor(arr.length * p))]!;
    return {
      samples: arr.length,
      averageMs: Math.round(arr.reduce((sum, v) => sum + v, 0) / arr.length),
      p50Ms: percentile(0.5),
      p95Ms: percentile(0.95),
      maxMs: arr[arr.length - 1]!,
    };
  }

  all(): Partial<Record<VoiceMetricName, VoiceMetricsSnapshot>> {
    const out: Partial<Record<VoiceMetricName, VoiceMetricsSnapshot>> = {};
    for (const key of this.values.keys()) out[key] = this.snapshot(key);
    return out;
  }

  reset(): void {
    this.values.clear();
  }
}
