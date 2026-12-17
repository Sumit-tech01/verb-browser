import { validateWebUrl } from '@verb/security';
import type { ContextSourceRecord, ValidatedCitation } from '@verb/shared-types';

export interface OutputEvaluation {
  sanitizedText: string;
  citations: ValidatedCitation[];
  invalidCitedLabels: string[];
  groundingNote: string | null;
  repetitionDetected: boolean;
}

/**
 * Strips dangerous javascript:/data:/file: Markdown links while preserving standard http(s) links.
 */
export function sanitizeMarkdownLinks(text: string): string {
  return text.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_full, label: string, rawUrl: string) => {
    const check = validateWebUrl(rawUrl);
    if (!check.ok || !check.url || check.isInternalNewTab) {
      return `${label} [blocked unsafe link]`;
    }
    return `[${label}](${check.url})`;
  });
}

/**
 * Detects repetitive n-gram looping common in very small 0.5B models on unfamiliar scripts.
 */
export function detectRepetitionLoop(text: string): boolean {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length < 18) return false;
  const counts = new Map<string, number>();
  for (let i = 0; i <= words.length - 4; i++) {
    const gram = words.slice(i, i + 4).join(' ');
    const next = (counts.get(gram) ?? 0) + 1;
    counts.set(gram, next);
    if (next >= 4) return true;
  }
  return false;
}

export function validateSourceCitations(
  text: string,
  attachedSources: ContextSourceRecord[]
): {
  citations: ValidatedCitation[];
  invalidCitedLabels: string[];
  groundingNote: string | null;
} {
  const byLabel = new Map<string, ContextSourceRecord>();
  for (const src of attachedSources) {
    byLabel.set(src.sourceLabel.toLowerCase(), src);
  }

  const matched = new Set<string>();
  const regex = /\[(Source\s+\d+)\]/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    if (m[1]) {
      matched.add(m[1].replace(/\s+/, ' '));
    }
  }

  const citations: ValidatedCitation[] = [];
  const invalidCitedLabels: string[] = [];

  for (const rawLabel of matched) {
    const key = rawLabel.toLowerCase();
    const found = byLabel.get(key);
    if (found) {
      citations.push({
        sourceLabel: found.sourceLabel,
        sourceId: found.id,
        title: found.title,
        url: found.url,
        excerpt: found.excerpt.slice(0, 220),
        coveragePct: found.coveragePct,
        extractedAt: found.extractedAt,
        groundingStatus: 'verified_source_id',
      });
    } else {
      invalidCitedLabels.push(rawLabel);
      citations.push({
        sourceLabel: rawLabel,
        sourceId: null,
        title: 'Unresolved Reference',
        url: null,
        excerpt: 'Model cited a source label that is not attached to this conversation.',
        coveragePct: 0,
        extractedAt: Date.now(),
        groundingStatus: 'uncertain_grounding',
      });
    }
  }

  const notes: string[] = [];
  if (invalidCitedLabels.length > 0) {
    notes.push(
      `Rejected unattached citation(s): ${invalidCitedLabels.join(', ')}. Verify claims manually.`
    );
  }
  const truncated = attachedSources.filter((s) => s.truncated || s.coveragePct < 100);
  if (truncated.length > 0) {
    notes.push(
      `Partial page context (${truncated.map((s) => `${s.sourceLabel}: ${s.coveragePct}%`).join(', ')}). Valid source IDs indicate attachment, not independent fact verification.`
    );
  }
  if (attachedSources.length > 0 && citations.length === 0) {
    notes.push(
      'Uncertain grounding: response did not reference an explicit [Source N] identifier from attached context.'
    );
  }

  return {
    citations,
    invalidCitedLabels,
    groundingNote: notes.length > 0 ? notes.join(' ') : null,
  };
}

export function evaluateAssistantOutput(
  rawText: string,
  attachedSources: ContextSourceRecord[]
): OutputEvaluation {
  const sanitizedText = sanitizeMarkdownLinks(rawText.trim());
  const repetitionDetected = detectRepetitionLoop(sanitizedText);
  const { citations, invalidCitedLabels, groundingNote } = validateSourceCitations(
    sanitizedText,
    attachedSources
  );

  const combinedNote = repetitionDetected
    ? [
        groundingNote,
        'Repetitive output loop detected in generation; consider switching to a higher-capacity model or regenerating.',
      ]
        .filter(Boolean)
        .join(' ')
    : groundingNote;

  return {
    sanitizedText,
    citations,
    invalidCitedLabels,
    groundingNote: combinedNote,
    repetitionDetected,
  };
}
