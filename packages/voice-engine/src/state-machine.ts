import type { VoiceSessionState } from '@verb/shared-types';

export const VOICE_SESSION_STATES: VoiceSessionState[] = [
  'idle',
  'initializing',
  'requesting_permission',
  'connecting_engine',
  'listening',
  'detecting_speech',
  'transcribing',
  'processing',
  'waiting_response',
  'speaking',
  'interrupted',
  'paused',
  'muted',
  'error',
  'ending',
  'ended',
];

const TRANSITIONS: Record<VoiceSessionState, VoiceSessionState[]> = {
  idle: ['initializing'],
  initializing: ['requesting_permission', 'connecting_engine', 'error', 'ending'],
  requesting_permission: ['connecting_engine', 'error', 'ending'],
  connecting_engine: ['listening', 'speaking', 'paused', 'error', 'ending'],
  listening: ['detecting_speech', 'transcribing', 'paused', 'muted', 'error', 'ending'],
  detecting_speech: ['transcribing', 'listening', 'interrupted', 'muted', 'error', 'ending'],
  transcribing: ['processing', 'listening', 'muted', 'error', 'ending'],
  processing: ['waiting_response', 'speaking', 'listening', 'interrupted', 'error', 'ending'],
  waiting_response: ['speaking', 'listening', 'interrupted', 'error', 'ending'],
  speaking: ['listening', 'interrupted', 'paused', 'muted', 'error', 'ending'],
  interrupted: ['listening', 'detecting_speech', 'processing', 'muted', 'error', 'ending'],
  paused: ['listening', 'muted', 'ending', 'error'],
  muted: ['listening', 'paused', 'ending', 'error'],
  error: ['initializing', 'listening', 'ending', 'idle'],
  ending: ['ended'],
  ended: ['idle', 'initializing'],
};

export class VoiceTransitionError extends Error {
  constructor(
    readonly from: VoiceSessionState,
    readonly to: VoiceSessionState
  ) {
    super(`Invalid voice session transition: ${from} -> ${to}`);
    this.name = 'VoiceTransitionError';
  }
}

export function canTransitionVoiceState(
  from: VoiceSessionState,
  to: VoiceSessionState
): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export class VoiceSessionStateMachine {
  private _state: VoiceSessionState;
  private readonly history: Array<{ from: VoiceSessionState; to: VoiceSessionState; at: number }> = [];

  constructor(initial: VoiceSessionState = 'idle') {
    if (!VOICE_SESSION_STATES.includes(initial)) throw new Error(`Unknown voice state: ${initial}`);
    this._state = initial;
  }

  get state(): VoiceSessionState {
    return this._state;
  }

  can(to: VoiceSessionState): boolean {
    return canTransitionVoiceState(this._state, to);
  }

  transition(to: VoiceSessionState): VoiceSessionState {
    if (!canTransitionVoiceState(this._state, to)) throw new VoiceTransitionError(this._state, to);
    const from = this._state;
    this._state = to;
    this.history.push({ from, to, at: Date.now() });
    if (this.history.length > 100) this.history.shift();
    return this._state;
  }

  /**
   * Guard/emergency path: stop is always legal and is not a privileged action.
   * It intentionally permits a direct transition to ending from any non-idle state.
   */
  forceEnd(): VoiceSessionState {
    if (this._state === 'ending') return this._state;
    const from = this._state;
    this._state = 'ending';
    this.history.push({ from, to: 'ending', at: Date.now() });
    if (this.history.length > 100) this.history.shift();
    return this._state;
  }

  reset(): void {
    this._state = 'idle';
    this.history.length = 0;
  }

  recentTransitions(): Array<{ from: VoiceSessionState; to: VoiceSessionState; at: number }> {
    return [...this.history];
  }
}
