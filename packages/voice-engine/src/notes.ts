import type { VoiceNoteRecord, VoiceResolvedLanguage } from '@verb/shared-types';

const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 32;

export function deriveNoteTitle(transcript: string, fallback = 'Untitled voice note'): string {
  const clean = transcript
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[#*_`>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return fallback;
  const words = clean.split(' ').slice(0, 9).join(' ');
  const title = words.length > 64 ? `${words.slice(0, 61).trimEnd()}…` : words;
  return title || fallback;
}

export function normalizeVoiceTags(tags: string[] | null | undefined): string[] {
  if (!tags) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    if (typeof raw !== 'string') continue;
    const tag = raw
      .trim()
      .replace(/^#+/, '')
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^\p{L}\p{N}_-]/gu, '')
      .slice(0, MAX_TAG_LENGTH);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

export function extractInlineTags(transcript: string): string[] {
  const tags: string[] = [];
  for (const match of transcript.matchAll(/(?:^|\s)#([\p{L}\p{N}_-]{1,32})/gu)) {
    if (match[1]) tags.push(match[1]);
  }
  return normalizeVoiceTags(tags);
}

export function noteMatchesQuery(note: VoiceNoteRecord, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    note.title.toLowerCase().includes(q) ||
    note.transcript.toLowerCase().includes(q) ||
    note.tags.some((t) => t.includes(q))
  );
}

export function searchVoiceNotes(
  notes: VoiceNoteRecord[],
  opts: { query?: string; tag?: string } = {}
): VoiceNoteRecord[] {
  const tag = opts.tag?.trim().toLowerCase();
  return notes
    .filter((n) => (tag ? n.tags.includes(tag) : true))
    .filter((n) => (opts.query ? noteMatchesQuery(n, opts.query) : true))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function formatDuration(durationMs: number): string {
  const totalSeconds = Math.max(0, Math.round(durationMs / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function sanitizeVoiceExportFilename(title: string): string {
  const base = title
    .replace(/[\u0000-\u001F\u007F/\\:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  return base || 'voice-note';
}

export function formatVoiceNoteAsMarkdown(note: VoiceNoteRecord): string {
  const tags = note.tags.map((t) => `#${t}`).join(' ');
  return [
    `# ${note.title}`,
    '',
    note.transcript,
    '',
    `- Language: ${note.language}`,
    `- Duration: ${formatDuration(note.durationMs)}`,
    `- Created: ${new Date(note.createdAt).toISOString()}`,
    `- Updated: ${new Date(note.updatedAt).toISOString()}`,
    tags ? `- Tags: ${tags}` : '',
    note.sourceUrl ? `- Source: ${note.sourceUrl}` : '',
    '- Audio retained: ' + (note.audioSaved ? 'yes (local only)' : 'no (transcript only)'),
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n')
    .trim()
    .concat('\n');
}

export function formatVoiceNoteAsText(note: VoiceNoteRecord): string {
  return `${note.title}\n\n${note.transcript}\n\nLanguage: ${note.language}\nDuration: ${formatDuration(
    note.durationMs
  )}\nTags: ${note.tags.join(', ')}\n`;
}

export function languageLabel(language: VoiceResolvedLanguage): string {
  return language === 'en' ? 'English' : language === 'hi' ? 'Hindi' : 'Marathi';
}
