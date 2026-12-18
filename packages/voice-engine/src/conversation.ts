import type { VoiceTurnRecord } from '@verb/shared-types';

/**
 * Tracks the single authoritative turn so late transcription/LLM/TTS results
 * from an interrupted turn can never overwrite or execute in a newer turn.
 */
export class VoiceTurnTracker {
  private active: { id: string; startedAt: number; cancelled: boolean } | null = null;
  private sequence = 0;

  constructor(private readonly idFactory: () => string = () => cryptoRandomId()) {}

  get activeTurnId(): string | null {
    return this.active?.id ?? null;
  }

  get isCancelled(): boolean {
    return this.active?.cancelled ?? false;
  }

  begin(): string {
    this.sequence += 1;
    const id = this.idFactory();
    this.active = { id, startedAt: Date.now(), cancelled: false };
    return id;
  }

  isCurrent(turnId: string): boolean {
    return Boolean(this.active && this.active.id === turnId && !this.active.cancelled);
  }

  cancelActive(): string | null {
    if (!this.active) return null;
    this.active.cancelled = true;
    const id = this.active.id;
    this.active = null;
    return id;
  }

  complete(turnId: string): boolean {
    if (!this.active || this.active.id !== turnId) return false;
    this.active = null;
    return true;
  }

  get startedAt(): number | null {
    return this.active?.startedAt ?? null;
  }
}

function cryptoRandomId(): string {
  const g = globalThis as unknown as { crypto?: { randomUUID?: () => string } };
  if (g.crypto?.randomUUID) return g.crypto.randomUUID().replace(/-/g, '').slice(0, 24);
  return `turn-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Splits streamed assistant deltas into complete sentences for incremental TTS.
 * It never executes anything; it only decides when a stable spoken segment exists.
 */
export class IncrementalSentenceChunker {
  private buffer = '';
  private readonly minChars: number;
  private readonly maxChars: number;

  constructor(opts: { minChars?: number; maxChars?: number } = {}) {
    this.minChars = Math.max(4, opts.minChars ?? 14);
    this.maxChars = Math.max(40, opts.maxChars ?? 260);
  }

  push(delta: string): string[] {
    if (!delta) return [];
    this.buffer += delta.replace(/\u0000/g, '');
    const out: string[] = [];
    for (;;) {
      const cut = this.findCut();
      if (cut <= 0) break;
      const segment = this.buffer.slice(0, cut).trim();
      this.buffer = this.buffer.slice(cut).replace(/^\s+/, '');
      if (this.isSpeakable(segment)) out.push(segment);
    }
    if (this.buffer.length > this.maxChars * 2) {
      const segment = this.buffer.slice(0, this.maxChars).trim();
      this.buffer = this.buffer.slice(this.maxChars).trimStart();
      if (this.isSpeakable(segment)) out.push(segment);
    }
    return out;
  }

  flush(): string[] {
    const out: string[] = [];
    const remaining = this.buffer.trim();
    this.buffer = '';
    if (!remaining) return out;
    // Split overly long remaining text at word boundaries.
    let rest = remaining;
    while (rest.length > this.maxChars) {
      let cut = rest.lastIndexOf(' ', this.maxChars);
      if (cut < this.maxChars * 0.4) cut = this.maxChars;
      const piece = rest.slice(0, cut).trim();
      if (this.isSpeakable(piece)) out.push(piece);
      rest = rest.slice(cut).trimStart();
    }
    if (this.isSpeakable(rest)) out.push(rest);
    return out;
  }

  get pending(): string {
    return this.buffer;
  }

  private isSpeakable(text: string): boolean {
    return /[\p{L}\p{N}]/u.test(text);
  }

  private findCut(): number {
    for (let i = 0; i < this.buffer.length; i += 1) {
      const ch = this.buffer[i]!;
      if (ch === '\n') {
        if (i + 1 >= this.minChars) return i + 1;
        continue;
      }
      if (!/[.!?।॥]/.test(ch)) continue;
      const next = this.buffer[i + 1];
      // Do not split decimal numbers or abbreviations followed immediately by letters/digits.
      if (next && /[0-9A-Za-z]/.test(next)) continue;
      // Wait for the next chunk before deciding at the very end of the buffer.
      if (next === undefined) continue;
      if (i + 1 < this.minChars) continue;
      return i + 1;
    }
    return -1;
  }
}

export class VoiceConversationBuffer {
  private turns: VoiceTurnRecord[] = [];

  constructor(private readonly maxTurns = 60) {}

  append(turn: VoiceTurnRecord): void {
    this.turns.push(turn);
    if (this.turns.length > this.maxTurns) this.turns.splice(0, this.turns.length - this.maxTurns);
  }

  list(): VoiceTurnRecord[] {
    return [...this.turns];
  }

  markLastUserInterrupted(sessionId: string): void {
    for (let i = this.turns.length - 1; i >= 0; i -= 1) {
      const turn = this.turns[i]!;
      if (turn.sessionId === sessionId && turn.role === 'user' && turn.status === 'partial') {
        turn.status = 'interrupted';
        break;
      }
    }
  }

  clear(): void {
    this.turns = [];
  }
}
