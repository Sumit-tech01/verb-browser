/**
 * Renderer-side microphone capture for the local Verb Voice pipeline.
 * Microphone access is requested only after main starts a session and enters
 * `requesting_permission`; audio is streamed to main as 16 kHz mono PCM chunks
 * and never persisted by the renderer.
 */

const TARGET_RATE = 16000;
const CHUNK_SAMPLES = 1600;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

class DownsampleChunker {
  private acc = 0;
  private count = 0;
  private pos = 0;
  private readonly step: number;
  private chunk = new Int16Array(CHUNK_SAMPLES);
  private index = 0;

  constructor(inputRate: number) {
    this.step = inputRate / TARGET_RATE;
  }

  push(samples: Float32Array, onChunk: (pcm: Int16Array) => void): void {
    for (let i = 0; i < samples.length; i += 1) {
      this.acc += samples[i] ?? 0;
      this.count += 1;
      this.pos += 1;
      while (this.pos >= this.step) {
        this.pos -= this.step;
        const value = this.acc / Math.max(1, this.count);
        this.acc = 0;
        this.count = 0;
        const clamped = Math.max(-1, Math.min(1, value));
        this.chunk[this.index++] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
        if (this.index === CHUNK_SAMPLES) {
          const out = new Int16Array(this.chunk);
          this.chunk = new Int16Array(CHUNK_SAMPLES);
          this.index = 0;
          onChunk(out);
        }
      }
    }
  }
}

export class VoiceCaptureClient {
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private fallbackNode: ScriptProcessorNode | null = null;
  private gain: GainNode | null = null;
  private sessionId: string | null = null;
  private sequence = 0;
  private starting: Promise<void> | null = null;
  private generation = 0;
  private lastErrorAt = 0;

  get activeSessionId(): string | null {
    return this.sessionId;
  }

  isStarting(sessionId: string): boolean {
    return this.starting !== null && this.sessionId === sessionId;
  }

  async start(sessionId: string, inputDeviceId?: string | null): Promise<void> {
    if (this.sessionId === sessionId) return;
    await this.stop();
    this.sessionId = sessionId;
    this.sequence = 0;
    const gen = ++this.generation;
    this.starting = this.doStart(sessionId, inputDeviceId ?? null, gen).finally(() => {
      if (this.generation === gen) this.starting = null;
    });
    return this.starting;
  }

  private async doStart(
    sessionId: string,
    inputDeviceId: string | null,
    gen: number
  ): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      await window.verbBrowser.reportVoicePermission({
        sessionId,
        granted: false,
        error: 'Microphone capture is unavailable in this environment.',
      });
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: inputDeviceId ? { deviceId: { ideal: inputDeviceId } } : true,
        video: false,
      });
    } catch (err) {
      if (this.generation !== gen) return;
      const message = err instanceof Error ? err.message : String(err);
      await window.verbBrowser.reportVoicePermission({
        sessionId,
        granted: false,
        error: `Microphone access failed: ${message}`,
      });
      return;
    }
    if (this.generation !== gen || this.sessionId !== sessionId) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    this.stream = stream;
    // Permission is reported only after a real audio stream exists. Main only
    // permits this request while the session is in requesting_permission.
    await window.verbBrowser.reportVoicePermission({ sessionId, granted: true });
    if (this.generation !== gen || this.sessionId !== sessionId) {
      await this.stop();
      return;
    }
    try {
      await this.startPipeline(sessionId, stream, gen);
    } catch (err) {
      if (this.generation !== gen) return;
      this.reportRuntimeError(err);
      await this.stop();
    }
  }

  private async startPipeline(sessionId: string, stream: MediaStream, gen: number): Promise<void> {
    const context = new AudioContext();
    this.context = context;
    if (context.state === 'suspended') await context.resume().catch(() => {});
    this.source = context.createMediaStreamSource(stream);
    this.gain = context.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(context.destination);
    const chunker = new DownsampleChunker(context.sampleRate);
    const sendPcm = (pcm: Int16Array) => {
      if (this.generation !== gen || this.sessionId !== sessionId) return;
      const copy = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
      const buffer = copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength);
      this.sequence += 1;
      void window.verbBrowser
        .sendVoiceAudioChunk({
          sessionId,
          sequence: this.sequence,
          sampleRate: 16000,
          pcmBase64: arrayBufferToBase64(buffer),
        })
        .catch((err) => this.reportRuntimeError(err));
    };

    try {
      const workletUrl = new URL('voice-capture-worklet.js', window.location.href).toString();
      await context.audioWorklet.addModule(workletUrl);
      const node = new AudioWorkletNode(context, 'verb-voice-capture', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 1,
        channelCountMode: 'explicit',
        channelInterpretation: 'speakers',
      });
      node.port.onmessage = (event: MessageEvent) => {
        const data = event.data as { type?: string; sampleRate?: number; pcm?: ArrayBuffer } | null;
        if (!data || data.type !== 'chunk' || !(data.pcm instanceof ArrayBuffer)) return;
        if (this.generation !== gen || this.sessionId !== sessionId) return;
        this.sequence += 1;
        void window.verbBrowser
          .sendVoiceAudioChunk({
            sessionId,
            sequence: this.sequence,
            sampleRate: 16000,
            pcmBase64: arrayBufferToBase64(data.pcm),
          })
          .catch((err) => this.reportRuntimeError(err));
      };
      this.source.connect(node);
      node.connect(this.gain);
      this.workletNode = node;
      return;
    } catch {
      // Fall through to ScriptProcessor when AudioWorklet is unavailable.
      this.workletNode?.disconnect();
      this.workletNode = null;
    }

    const processor = context.createScriptProcessor(4096, 1, 1);
    processor.onaudioprocess = (event) => {
      if (this.generation !== gen || this.sessionId !== sessionId) return;
      const input = event.inputBuffer.getChannelData(0);
      chunker.push(input, sendPcm);
    };
    this.source.connect(processor);
    processor.connect(this.gain);
    this.fallbackNode = processor;
  }

  private reportRuntimeError(err: unknown): void {
    const now = Date.now();
    if (now - this.lastErrorAt < 5000) return;
    this.lastErrorAt = now;
    // Capture/send errors are non-fatal while the session lives; they are
    // shown through the voice panel's error event from main when persistent.
    console.warn('Verb Voice capture error:', err instanceof Error ? err.message : String(err));
  }

  async stop(): Promise<void> {
    this.generation += 1;
    const stream = this.stream;
    const context = this.context;
    const source = this.source;
    const worklet = this.workletNode;
    const fallback = this.fallbackNode;
    const gain = this.gain;
    this.stream = null;
    this.context = null;
    this.source = null;
    this.workletNode = null;
    this.fallbackNode = null;
    this.gain = null;
    this.sessionId = null;
    this.starting = null;
    this.sequence = 0;
    try {
      if (worklet) {
        worklet.port.postMessage({ type: 'stop' });
        worklet.port.onmessage = null;
        worklet.disconnect();
      }
      if (fallback) {
        fallback.onaudioprocess = null;
        fallback.disconnect();
      }
      source?.disconnect();
      gain?.disconnect();
    } catch {
      // Nodes may already be closed.
    }
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
    }
    if (context) {
      await context.close().catch(() => {});
    }
  }
}
