/**
 * Sequential local TTS playback for Verb Voice. Plays queued WAV chunks from
 * main, stops immediately on speech-stop/barge-in, and reports playback drain
 * so main can return to listening. Never records audio.
 */
import type { VoiceEvent } from '@verb/shared-types';

type SpeechChunkEvent = Extract<VoiceEvent, { type: 'speech-chunk' }>;

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

export class VoicePlaybackClient {
  private context: AudioContext | null = null;
  private activeRequestId: string | null = null;
  private activeSessionId: string | null = null;
  private chain: Promise<void> = Promise.resolve();
  private queue: Array<{ buffer: AudioBuffer; segmentId: string }> = [];
  private currentSource: AudioBufferSourceNode | null = null;
  private playing = false;
  private lastSeen = false;
  private doneSent = false;
  private generation = 0;
  private pendingSteps = 0;
  private unavailable = false;

  constructor(
    private readonly onPlaybackDone: (input: { sessionId?: string; requestId?: string }) => void
  ) {}

  private ensureContext(): AudioContext | null {
    if (this.unavailable) return null;
    if (this.context) return this.context;
    const Ctor: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) {
      this.unavailable = true;
      return null;
    }
    try {
      this.context = new Ctor();
    } catch {
      this.unavailable = true;
      return null;
    }
    return this.context;
  }

  enqueue(chunk: SpeechChunkEvent): void {
    if (chunk.requestId !== this.activeRequestId) {
      this.stopInternal();
      this.activeRequestId = chunk.requestId;
      this.activeSessionId = chunk.sessionId;
      this.lastSeen = false;
      this.doneSent = false;
      this.pendingSteps = 0;
      this.generation += 1;
    }
    const gen = this.generation;
    const isMarkerOnly = !chunk.audioBase64;
    this.pendingSteps += 1;
    this.chain = this.chain
      .then(async () => {
        if (gen !== this.generation) return;
        if (chunk.audioBase64) {
          const ctx = this.ensureContext();
          if (ctx) {
            if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
            try {
              const raw = base64ToArrayBuffer(chunk.audioBase64);
              const buffer = await ctx.decodeAudioData(raw);
              if (gen !== this.generation) return;
              this.queue.push({ buffer, segmentId: chunk.segmentId });
              this.pump();
            } catch (err) {
              console.warn('Verb Voice playback decode failed:', err instanceof Error ? err.message : String(err));
            }
          }
        } else if (chunk.textOnlyFallbackReason) {
          // Text-only fallback is rendered by the panel; nothing to play.
        }
        if (gen !== this.generation) return;
        if (chunk.isLast || isMarkerOnly) {
          if (chunk.isLast) this.lastSeen = true;
        }
        this.checkDone();
      })
      .catch(() => {})
      .finally(() => {
        if (gen === this.generation) {
          this.pendingSteps = Math.max(0, this.pendingSteps - 1);
          this.checkDone();
        }
      });
  }

  private pump(): void {
    if (this.playing || this.queue.length === 0) return;
    const ctx = this.ensureContext();
    if (!ctx) {
      this.queue.length = 0;
      this.checkDone();
      return;
    }
    const next = this.queue.shift();
    if (!next) return;
    const gen = this.generation;
    try {
      const source = ctx.createBufferSource();
      source.buffer = next.buffer;
      source.connect(ctx.destination);
      this.currentSource = source;
      this.playing = true;
      const finish = () => {
        if (gen !== this.generation) return;
        this.playing = false;
        this.currentSource = null;
        this.pump();
        this.checkDone();
      };
      source.onended = finish;
      source.start();
    } catch {
      this.playing = false;
      this.currentSource = null;
      this.checkDone();
    }
  }

  private checkDone(): void {
    if (!this.activeRequestId || this.doneSent) return;
    if (!this.lastSeen || this.pendingSteps > 0 || this.playing || this.queue.length > 0) return;
    this.doneSent = true;
    const requestId = this.activeRequestId;
    const sessionId = this.activeSessionId;
    this.onPlaybackDone({
      ...(sessionId ? { sessionId } : {}),
      ...(requestId ? { requestId } : {}),
    });
  }

  /** Immediate local stop for speech-stop/barge-in/guard/session end. */
  stop(): void {
    this.stopInternal();
    this.generation += 1;
    this.activeRequestId = null;
    this.activeSessionId = null;
    this.lastSeen = false;
    this.doneSent = false;
    this.pendingSteps = 0;
  }

  private stopInternal(): void {
    const source = this.currentSource;
    this.currentSource = null;
    this.playing = false;
    this.queue.length = 0;
    if (source) {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {
        // Source may have already ended.
      }
    }
  }

  dispose(): void {
    this.stop();
    const ctx = this.context;
    this.context = null;
    if (ctx) void ctx.close().catch(() => {});
  }
}
