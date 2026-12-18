/**
 * Verb local voice capture processor (same-origin static asset, CSP script-src 'self').
 * Downsamples microphone Float32 PCM to 16 kHz mono Int16 and posts 100 ms chunks.
 */
class VoiceCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.step = sampleRate / this.targetRate;
    this.pos = 0;
    this.acc = 0;
    this.count = 0;
    this.chunk = new Int16Array(1600);
    this.chunkIndex = 0;
    this.active = true;
    this.port.onmessage = (event) => {
      if (event.data && event.data.type === 'stop') this.active = false;
    };
  }

  emit(sample) {
    const clamped = Math.max(-1, Math.min(1, sample));
    const int16 = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    this.chunk[this.chunkIndex++] = int16;
    if (this.chunkIndex === this.chunk.length) {
      const out = new Int16Array(this.chunk);
      this.port.postMessage({ type: 'chunk', sampleRate: this.targetRate, pcm: out.buffer }, [
        out.buffer,
      ]);
      this.chunk = new Int16Array(1600);
      this.chunkIndex = 0;
    }
  }

  process(inputs) {
    if (!this.active) return false;
    const input = inputs[0];
    const channel = input && input[0];
    if (!channel || channel.length === 0) return true;
    for (let i = 0; i < channel.length; i += 1) {
      this.acc += channel[i];
      this.count += 1;
      this.pos += 1;
      while (this.pos >= this.step) {
        this.pos -= this.step;
        this.emit(this.acc / Math.max(1, this.count));
        this.acc = 0;
        this.count = 0;
      }
    }
    return true;
  }
}

registerProcessor('verb-voice-capture', VoiceCaptureProcessor);
