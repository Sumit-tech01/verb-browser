import crypto from 'node:crypto';
import { sanitizeHistoryUrl, validateWebUrl } from '@verb/security';
import type {
  ContextSourceRecord,
  ContextSourceType,
  TabSnapshot,
} from '@verb/shared-types';
import { redactSensitiveContextText } from './redaction.js';

export interface BuildSourceInput {
  sourceLabel: string;
  sourceType: ContextSourceType;
  profileId: string;
  tabId: string | null;
  navigationEpoch: number | null;
  rawUrl: string | null;
  title: string;
  rawText: string;
  maxChars?: number;
  metadata?: ContextSourceRecord['metadata'];
}

export interface SafeExtractedDomPayload {
  title: string;
  url: string;
  selectedText: string;
  headings: string[];
  bodyText: string;
  links: Array<{ text: string; url: string }>;
  description?: string;
}

export function buildBoundedContextSource(input: BuildSourceInput): ContextSourceRecord {
  const maxChars = Math.max(200, Math.min(16_000, input.maxChars ?? 5_500));
  const { sanitized, redactedCount } = redactSensitiveContextText(input.rawText.trim());
  const originalCharCount = sanitized.length;
  const truncated = originalCharCount > maxChars;
  const excerpt = truncated ? sanitized.slice(0, maxChars) : sanitized;
  const coveragePct =
    originalCharCount === 0
      ? 100
      : Math.max(1, Math.min(100, Math.round((excerpt.length / originalCharCount) * 100)));

  let cleanUrl: string | null = null;
  if (input.rawUrl) {
    const histClean = sanitizeHistoryUrl(input.rawUrl, []);
    if (histClean.eligible && histClean.sanitizedUrl) {
      cleanUrl = histClean.sanitizedUrl;
    } else {
      const valid = validateWebUrl(input.rawUrl);
      cleanUrl = valid.ok && valid.url && !valid.isInternalNewTab ? valid.url : null;
    }
  }

  const sanitizedLinks = (input.metadata?.links ?? [])
    .map((l) => {
      const check = validateWebUrl(l.url);
      if (!check.ok || !check.url || check.isInternalNewTab) return null;
      return { text: l.text.slice(0, 120), url: check.url };
    })
    .filter((x): x is { text: string; url: string } => Boolean(x))
    .slice(0, 12);

  return {
    id: `src-${crypto.randomUUID().slice(0, 8)}`,
    sourceLabel: input.sourceLabel,
    sourceType: input.sourceType,
    profileId: input.profileId,
    tabId: input.tabId,
    navigationEpoch: input.navigationEpoch,
    url: cleanUrl,
    title: input.title.trim().slice(0, 240) || 'Untitled Source',
    excerpt,
    charCount: excerpt.length,
    originalCharCount,
    truncated,
    coveragePct,
    redactedCount,
    trustLevel: input.sourceType === 'user_text' ? 'user_input' : 'untrusted_web',
    stale: false,
    extractedAt: Date.now(),
    metadata: {
      ...(input.metadata?.headings?.length ? { headings: input.metadata.headings.slice(0, 15) } : {}),
      ...(sanitizedLinks.length > 0 ? { links: sanitizedLinks } : {}),
      ...(input.metadata?.byline ? { byline: input.metadata.byline } : {}),
      ...(input.metadata?.siteName ? { siteName: input.metadata.siteName } : {}),
    },
  };
}

/**
 * Verifies attached sources against active tabs for a given profile and window.
 * Marks navigated, closed, cross-profile, or private tabs as stale immediately.
 */
export function refreshSourceStaleness(
  sources: ContextSourceRecord[],
  activeProfileId: string,
  liveTabs: TabSnapshot[]
): ContextSourceRecord[] {
  const tabMap = new Map(liveTabs.map((t) => [t.id, t]));
  return sources.map((src, idx) => {
    const label = `Source ${idx + 1}`;
    if (src.profileId !== activeProfileId) {
      return {
        ...src,
        sourceLabel: label,
        stale: true,
        staleReason: 'Cross-profile context blocked.',
      };
    }
    if (!src.tabId || src.sourceType === 'user_text') {
      return { ...src, sourceLabel: label };
    }
    const tab = tabMap.get(src.tabId);
    if (!tab) {
      return {
        ...src,
        sourceLabel: label,
        stale: true,
        staleReason: 'Source tab was closed.',
      };
    }
    if (tab.isPrivate) {
      return {
        ...src,
        sourceLabel: label,
        stale: true,
        staleReason: 'Private browsing tabs cannot remain attached to regular AI context.',
      };
    }
    if (src.navigationEpoch !== null && tab.navigationEpoch !== src.navigationEpoch) {
      return {
        ...src,
        sourceLabel: label,
        stale: true,
        staleReason: 'Tab navigated since extraction; refresh context before relying on it.',
      };
    }
    return { ...src, sourceLabel: label, stale: false, staleReason: undefined };
  });
}

export function allocateMultiSourceBudget(
  sources: ContextSourceRecord[],
  maxContextTokens: number,
  reservedOutputTokens: number,
  historyEstimatedTokens: number
): {
  budgetedSources: ContextSourceRecord[];
  estimatedPromptTokens: number;
  truncatedSources: number;
} {
  const usableTokens = Math.max(
    320,
    maxContextTokens - reservedOutputTokens - historyEstimatedTokens - 220
  );
  const totalBudgetChars = Math.max(900, Math.floor(usableTokens * 3.2));
  const activeCount = Math.max(1, sources.length);
  const perSourceMaxChars = Math.max(350, Math.floor(totalBudgetChars / activeCount));

  let truncatedSources = 0;
  let usedChars = 0;

  const budgetedSources = sources.map((src, index) => {
    const sourceLabel = `Source ${index + 1}`;
    if (src.excerpt.length <= perSourceMaxChars && !src.truncated) {
      usedChars += src.excerpt.length;
      return { ...src, sourceLabel };
    }
    const sliced = src.excerpt.slice(0, perSourceMaxChars);
    const truncated = sliced.length < src.originalCharCount;
    if (truncated) truncatedSources += 1;
    usedChars += sliced.length;
    const coveragePct =
      src.originalCharCount === 0
        ? 100
        : Math.max(1, Math.min(100, Math.round((sliced.length / src.originalCharCount) * 100)));
    return {
      ...src,
      sourceLabel,
      excerpt: sliced,
      charCount: sliced.length,
      truncated,
      coveragePct,
    };
  });

  return {
    budgetedSources,
    estimatedPromptTokens: historyEstimatedTokens + Math.ceil(usedChars / 3.4) + 180,
    truncatedSources,
  };
}
