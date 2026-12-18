import { describe, it, expect } from 'vitest';
import {
  MacOsSaySynthesizer,
  parseSayVoicesOutput,
  sanitizeTextForSpeech,
  selectVoiceForLanguage,
  splitIntoSpeakableSegments,
  supportedTtsLanguages,
} from './index.js';

describe('speech text preparation', () => {
  it('sanitizes markdown, HTML, URLs, citations and code blocks', () => {
    const raw = '## Summary\n\nRead [the docs](https://example.com/a) now. <script>alert(1)</script>\n\n```js\nalert(1)\n```\nVisit https://evil.example/x [1].';
    const clean = sanitizeTextForSpeech(raw);
    expect(clean).not.toContain('https://');
    expect(clean).not.toContain('alert(1)');
    expect(clean).not.toContain('<script>');
    expect(clean).not.toContain('[1]');
    expect(clean).toContain('the docs');
  });

  it('splits sentences and Devanagari danda into bounded speakable segments', () => {
    const segments = splitIntoSpeakableSegments(
      'Open bookmarks. Then summarize this page! वेब पेज खोलो और समझाओ। दूसरा वाक्य।'
    );
    expect(segments.length).toBe(4);
    expect(segments[0]).toBe('Open bookmarks.');
    expect(segments[1]).toBe('Then summarize this page!');
    expect(segments.some((s) => s.includes('वेब पेज'))).toBe(true);

    const long = 'word '.repeat(120);
    const chunks = splitIntoSpeakableSegments(long, 100);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.length <= 110)).toBe(true);
    expect(splitIntoSpeakableSegments('   ```only code```  ')).toEqual(['code block omitted']);
    expect(splitIntoSpeakableSegments('   ... !!!   ')).toEqual([]);
  });
});

describe('local OS voice selection', () => {
  const sample = [
    'Samantha            en_US    # Hello, my name is Samantha.',
    'Alex                en_US    # Hello, my name is Alex.',
    'Rishi               en_IN    # Hello! My name is Rishi.',
    'Lekha               hi_IN    # नमस्ते, मेरा नाम लेखा है।',
    'Tara                en_IN    # Hello, my name is Tara.',
  ].join('\n');

  it('parses say -v ? output', () => {
    const voices = parseSayVoicesOutput(sample);
    expect(voices.map((v) => v.name)).toEqual(['Samantha', 'Alex', 'Rishi', 'Lekha', 'Tara']);
    expect(voices.find((v) => v.name === 'Lekha')?.language).toBe('hi');
    expect(parseSayVoicesOutput('garbage line')).toEqual([]);
  });

  it('selects English/Hindi voices and refuses to fake Marathi with Hindi', () => {
    const voices = parseSayVoicesOutput(sample);
    expect(selectVoiceForLanguage(voices, 'en', null, 'darwin').voice).toBe('Samantha');
    expect(selectVoiceForLanguage(voices, 'en', 'Alex', 'darwin').voice).toBe('Alex');
    expect(selectVoiceForLanguage(voices, 'hi', null, 'darwin').voice).toBe('Lekha');
    const marathi = selectVoiceForLanguage(voices, 'mr', null, 'darwin');
    expect(marathi.voice).toBeNull();
    expect(marathi.fallbackReason).toMatch(/Marathi/i);
    // A Hindi voice explicitly requested for Marathi is still rejected.
    expect(selectVoiceForLanguage(voices, 'mr', 'Lekha', 'darwin').voice).toBeNull();
    expect(supportedTtsLanguages(voices, 'darwin')).toEqual({ en: 'Samantha', hi: 'Lekha', mr: null });
  });

  it('is honest about unsupported platforms', () => {
    const voices = parseSayVoicesOutput(sample);
    expect(selectVoiceForLanguage(voices, 'en', null, 'linux').voice).toBeNull();
    expect(supportedTtsLanguages(voices, 'win32')).toEqual({ en: null, hi: null, mr: null });
  });
});

describe('MacOsSaySynthesizer', () => {
  it('reports unsupported on non-darwin without invoking commands', async () => {
    const synth = new MacOsSaySynthesizer({ platform: 'linux' });
    const status = await synth.getStatus();
    expect(status.available).toBe(false);
    expect(status.provider).toBe('unsupported');
    const result = await synth.synthesize({ text: 'hello', language: 'en' });
    expect(result.audio).toBeNull();
    expect(result.textOnlyFallbackReason).toMatch(/macOS only/i);
  });

  it.skipIf(process.platform !== 'darwin')(
    'synthesizes verified 16k mono PCM WAV locally with macOS say/afconvert',
    async () => {
      const synth = new MacOsSaySynthesizer();
      const status = await synth.getStatus();
      expect(status.available).toBe(true);
      const result = await synth.synthesize({
        text: 'Verb local voice test.',
        language: 'en',
        rate: 190,
      });
      expect(result.audio).not.toBeNull();
      expect(result.mimeType).toBe('audio/wav');
      expect(result.sampleRate).toBe(16000);
      expect(result.voice).toBeTruthy();
      expect(result.audio!.byteLength).toBeGreaterThan(1000);
      expect(result.textOnlyFallbackReason).toBeNull();
    }
  );

  it.skipIf(process.platform !== 'darwin')(
    'returns text-only fallback for Marathi when no mr voice is installed',
    async () => {
      const synth = new MacOsSaySynthesizer();
      const voices = await synth.listVoices();
      if (voices.some((v) => v.locale.toLowerCase().startsWith('mr'))) return;
      const result = await synth.synthesize({ text: 'नमस्कार', language: 'mr' });
      expect(result.audio).toBeNull();
      expect(result.voice).toBeNull();
      expect(result.textOnlyFallbackReason).toMatch(/Marathi/i);
    }
  );
});
