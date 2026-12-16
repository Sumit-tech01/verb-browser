import type { AiGenerationStats, AiProviderId } from '@verb/shared-types';

export class GenerationMetricsCollector {
  private readonly startedAt = performance.now();
  private firstTokenAt: number | null = null;
  private coldLoadMs = 0;
  private promptEvalTokens = 0;
  private promptEvalMs = 0;
  private generatedTokens = 0;

  constructor(
    private readonly requestId: string,
    private readonly provider: AiProviderId,
    private readonly modelId: string
  ) {}

  setLoadDuration(ms: number): void {
    this.coldLoadMs = Math.max(0, Math.round(ms));
  }

  markFirstToken(): void {
    if (this.firstTokenAt === null) {
      this.firstTokenAt = performance.now();
    }
  }

  addGeneratedToken(count = 1): void {
    this.markFirstToken();
    this.generatedTokens += count;
  }

  applyProviderCounts(counts: {
    coldLoadMs?: number;
    promptEvalTokens?: number;
    promptEvalMs?: number;
    generatedTokens?: number;
    generationMs?: number;
  }): void {
    if (typeof counts.coldLoadMs === 'number') this.coldLoadMs = Math.round(counts.coldLoadMs);
    if (typeof counts.promptEvalTokens === 'number') this.promptEvalTokens = counts.promptEvalTokens;
    if (typeof counts.promptEvalMs === 'number') this.promptEvalMs = Math.round(counts.promptEvalMs);
    if (typeof counts.generatedTokens === 'number' && counts.generatedTokens > 0) {
      this.generatedTokens = counts.generatedTokens;
    }
  }

  finalize(params: { cancelled: boolean; error: string | null; providerGenMs?: number }): AiGenerationStats {
    const endAt = performance.now();
    const totalDurationMs = Math.max(1, Math.round(endAt - this.startedAt));
    const ttftMs =
      this.firstTokenAt !== null ? Math.max(0, Math.round(this.firstTokenAt - this.startedAt)) : null;

    const measuredGenMs =
      typeof params.providerGenMs === 'number' && params.providerGenMs > 0
        ? Math.round(params.providerGenMs)
        : this.firstTokenAt !== null
          ? Math.max(1, Math.round(endAt - this.firstTokenAt))
          : totalDurationMs;

    const tokensPerSec =
      this.generatedTokens > 0 && measuredGenMs > 0
        ? Math.round((this.generatedTokens / (measuredGenMs / 1000)) * 10) / 10
        : null;

    return {
      requestId: this.requestId,
      provider: this.provider,
      modelId: this.modelId,
      coldLoadMs: this.coldLoadMs,
      ttftMs,
      promptEvalTokens: this.promptEvalTokens,
      promptEvalMs: this.promptEvalMs,
      generatedTokens: this.generatedTokens,
      generationMs: measuredGenMs,
      tokensPerSec,
      totalDurationMs,
      cancelled: params.cancelled,
      finishedAt: Date.now(),
      error: params.error,
    };
  }
}
