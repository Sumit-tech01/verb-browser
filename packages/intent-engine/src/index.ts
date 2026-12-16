import { normalizeExplicitUrlCandidate } from '@verb/security';
import type {
  DeterministicCommandType,
  IntentResult,
  SearchEngineId,
} from '@verb/shared-types';

const SEARCH_TEMPLATES: Record<SearchEngineId, (q: string) => string> = {
  duckduckgo: (q) => `https://duckduckgo.com/?q=${encodeURIComponent(q)}`,
  google: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
  bing: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}`,
  startpage: (q) => `https://www.startpage.com/sp/search?query=${encodeURIComponent(q)}`,
};

const COMMAND_PATTERNS: Array<{ pattern: RegExp; command: DeterministicCommandType; label: string }> = [
  { pattern: /^(?:open\s+(?:a\s+)?)?new\s+tab$/i, command: 'new_tab', label: 'Open new tab' },
  { pattern: /^close\s+(?:this\s+|current\s+)?tab$/i, command: 'close_tab', label: 'Close current tab' },
  {
    pattern: /^close\s+(?:all\s+)?other\s+tabs$/i,
    command: 'close_other_tabs',
    label: 'Close all other tabs',
  },
  {
    pattern: /^reopen\s+(?:last\s+|recently\s+)?closed\s+tab$/i,
    command: 'reopen_closed_tab',
    label: 'Reopen closed tab',
  },
  {
    pattern: /^(?:switch\s+(?:to\s+)?(?:the\s+)?)?next\s+tab$/i,
    command: 'next_tab',
    label: 'Switch to next tab',
  },
  {
    pattern: /^(?:switch\s+(?:to\s+)?(?:the\s+)?)?(?:prev|previous)\s+tab$/i,
    command: 'prev_tab',
    label: 'Switch to previous tab',
  },
  { pattern: /^(?:go\s+)?back$/i, command: 'go_back', label: 'Go back' },
  { pattern: /^(?:go\s+)?forward$/i, command: 'go_forward', label: 'Go forward' },
  {
    pattern: /^(?:reload|refresh)(?:\s+(?:this\s+)?(?:page|tab))?$/i,
    command: 'reload_page',
    label: 'Reload page',
  },
  { pattern: /^stop(?:\s+loading)?$/i, command: 'stop_loading', label: 'Stop loading' },
  {
    pattern: /^(?:enable|use|switch\s+to)\s+dark\s+(?:mode|theme)$/i,
    command: 'enable_dark_mode',
    label: 'Enable dark mode',
  },
  {
    pattern: /^(?:enable|use|switch\s+to)\s+light\s+(?:mode|theme)$/i,
    command: 'enable_light_mode',
    label: 'Enable light mode',
  },
  {
    pattern: /^(?:open\s+(?:a\s+)?)?private\s+(?:window|browsing)$/i,
    command: 'open_private_window',
    label: 'Open private window',
  },
  { pattern: /^zoom\s+in$/i, command: 'zoom_in', label: 'Zoom in' },
  { pattern: /^zoom\s+out$/i, command: 'zoom_out', label: 'Zoom out' },
  { pattern: /^reset\s+zoom$/i, command: 'zoom_reset', label: 'Reset zoom' },
  {
    pattern: /^(?:use|switch\s+to|enable)\s+vertical\s+tabs$/i,
    command: 'toggle_vertical_tabs',
    label: 'Switch to vertical tabs',
  },
  {
    pattern: /^(?:use|switch\s+to|enable)\s+horizontal\s+tabs$/i,
    command: 'toggle_horizontal_tabs',
    label: 'Switch to horizontal tabs',
  },
  { pattern: /^(?:pin|unpin)\s+(?:this\s+)?tab$/i, command: 'toggle_pin_tab', label: 'Toggle pin tab' },
  { pattern: /^duplicate\s+(?:this\s+)?tab$/i, command: 'duplicate_tab', label: 'Duplicate tab' },
  { pattern: /^(?:toggle\s+)?fullscreen$/i, command: 'toggle_fullscreen', label: 'Toggle fullscreen' },
  { pattern: /^find(?:\s+in\s+page)?$/i, command: 'focus_find', label: 'Find in page' },
];

const AI_AGENT_INTENT_PREFIX =
  /^(?:summarize|explain|translate|compare|analyze|analyse|extract|find\s+me|apply\s+to|book|buy|order|email|draft|write\s+an?\s+email|fill\s+out|automate|ask\s+ai)\b/i;

const EXPLICIT_SEARCH_PREFIX = /^(?:search(?:\s+for)?|google|duckduckgo|look\s+up)\s+(.+)$/i;
const EXPLICIT_OPEN_PREFIX = /^(?:open|go\s+to|visit|navigate\s+to)\s+(.+)$/i;

export function buildSearchUrl(query: string, engine: SearchEngineId = 'duckduckgo'): string {
  const fn = SEARCH_TEMPLATES[engine] ?? SEARCH_TEMPLATES.duckduckgo;
  return fn(query.trim());
}

/**
 * Deterministic Tier 1 intent parser.
 * Zero LLM inference; never executes arbitrary code or silently runs unrelated actions on AI prompts.
 */
export function classifyIntent(
  rawInput: string,
  searchEngine: SearchEngineId = 'duckduckgo'
): IntentResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      kind: 'unsupported_ai',
      rawInput,
      reason: 'Enter a URL, search query, or browser command.',
      label: 'Empty input',
    };
  }

  // 1. Check exact deterministic browser commands first (e.g. "open a new tab", "go back").
  for (const entry of COMMAND_PATTERNS) {
    if (entry.pattern.test(trimmed)) {
      return {
        kind: 'command',
        rawInput,
        command: entry.command,
        label: entry.label,
      };
    }
  }

  // 2. Check explicit "open <url>" / "visit <url>" / "go to <url>" before general URL check.
  const openMatch = EXPLICIT_OPEN_PREFIX.exec(trimmed);
  if (openMatch && openMatch[1]) {
    const target = openMatch[1].trim();
    const urlResult = normalizeExplicitUrlCandidate(target);
    if (urlResult?.ok && urlResult.url) {
      return {
        kind: 'url',
        rawInput,
        normalizedUrl: urlResult.url,
        label: `Open ${urlResult.url}`,
      };
    }
    if (urlResult && !urlResult.ok) {
      return {
        kind: 'unsupported_ai',
        rawInput,
        reason: urlResult.reason || 'Blocked unsafe URL.',
        label: 'Blocked URL',
      };
    }
  }

  // 3. Direct URL or blocked scheme check (e.g., "github.com", "https://...", "file:///...").
  const directUrl = normalizeExplicitUrlCandidate(trimmed);
  if (directUrl) {
    if (directUrl.ok && directUrl.url) {
      return {
        kind: 'url',
        rawInput,
        normalizedUrl: directUrl.url,
        label: `Navigate to ${directUrl.url}`,
      };
    }
    return {
      kind: 'unsupported_ai',
      rawInput,
      reason: directUrl.reason || 'Blocked unsafe URL scheme.',
      label: 'Blocked URL',
    };
  }

  // 4. Explicit "search for ..." prefix.
  const searchMatch = EXPLICIT_SEARCH_PREFIX.exec(trimmed);
  if (searchMatch && searchMatch[1]) {
    const query = searchMatch[1].trim();
    return {
      kind: 'search',
      rawInput,
      query,
      engine: searchEngine,
      searchUrl: buildSearchUrl(query, searchEngine),
      label: `Search: ${query}`,
    };
  }

  // 5. Recognize unsupported Phase 3–5 AI / Autopilot requests explicitly without running an unrelated web search.
  if (AI_AGENT_INTENT_PREFIX.test(trimmed) || trimmed.startsWith('@ai ') || trimmed.startsWith('/ai ')) {
    return {
      kind: 'unsupported_ai',
      rawInput,
      reason:
        'AI Intelligence and Autopilot execution arrive in Phases 3–5. Phase 1 supports deterministic commands, URL navigation, and web search.',
      label: 'AI / Agent (Phase 3–5)',
    };
  }

  // 6. Default fallback: ordinary web search.
  return {
    kind: 'search',
    rawInput,
    query: trimmed,
    engine: searchEngine,
    searchUrl: buildSearchUrl(trimmed, searchEngine),
    label: `Search ${searchEngine}: ${trimmed}`,
  };
}
