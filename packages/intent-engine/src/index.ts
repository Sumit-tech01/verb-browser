import { normalizeExplicitUrlCandidate } from '@verb/security';
import type {
  AutopilotWorkflowKind,
  DeterministicCommandType,
  IntelligenceTaskMode,
  IntentResult,
  SearchEngineId,
  VerbIntentMode,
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
  // Phase 2 Deterministic Commands
  { pattern: /^(?:show\s+(?:my\s+)?|open\s+)?history$/i, command: 'show_history', label: 'Show history' },
  { pattern: /^(?:open\s+|show\s+(?:my\s+)?)?bookmarks$/i, command: 'open_bookmarks', label: 'Open bookmarks' },
  { pattern: /^(?:bookmark\s+(?:this\s+)?page|add\s+bookmark)$/i, command: 'bookmark_page', label: 'Bookmark this page' },
  { pattern: /^(?:show\s+(?:my\s+)?|open\s+)?downloads$/i, command: 'show_downloads', label: 'Show downloads' },
  {
    pattern: /^(?:open\s+|enter\s+|enable\s+)?reader\s+mode$/i,
    command: 'open_reader_mode',
    label: 'Open reader mode',
  },
  {
    pattern: /^(?:close\s+|exit\s+|disable\s+)reader\s+mode$/i,
    command: 'close_reader_mode',
    label: 'Close reader mode',
  },
  {
    pattern: /^(?:split\s+(?:this\s+)?window|(?:open\s+)?split\s+(?:view|screen))$/i,
    command: 'split_window',
    label: 'Split this window',
  },
  {
    pattern: /^(?:close|exit)\s+split(?:\s+(?:view|screen))?$/i,
    command: 'close_split',
    label: 'Close split view',
  },
  {
    pattern: /^restore\s+(?:my\s+)?(?:last\s+)?session$/i,
    command: 'restore_session',
    label: 'Restore last session',
  },
  {
    pattern: /^(?:open\s+|show\s+)?privacy(?:\s+(?:settings|center))?$/i,
    command: 'open_privacy_settings',
    label: 'Open privacy settings',
  },
  {
    pattern: /^(?:open\s+|show\s+)?(?:verb\s+)?(?:pulse|model\s+manager|ai\s+(?:settings|setup|models))$/i,
    command: 'open_pulse',
    label: 'Open Verb Pulse',
  },
  {
    pattern: /^(?:open\s+|show\s+|toggle\s+)?(?:verb\s+)?(?:intelligence|ai\s+sidebar|assistant)$/i,
    command: 'toggle_intelligence',
    label: 'Toggle Verb Intelligence',
  },
  {
    pattern: /^(?:open\s+|show\s+|toggle\s+)?(?:verb\s+)?(?:autopilot|agent\s+panel)$/i,
    command: 'toggle_autopilot',
    label: 'Toggle Verb Autopilot',
  },
];

const NAMED_WORKSPACE_SWITCH_RE =
  /^(?:open|switch\s+to)\s+(?:my\s+)?(.+?)\s+workspace$/i;
const NAMED_WORKSPACE_CREATE_RE =
  /^(?:create|new)\s+(?:a\s+new\s+)?workspace(?:\s+(?:named\s+|called\s+)?(.+))?$/i;
const NAMED_PROFILE_SWITCH_RE =
  /^(?:open|switch\s+to)\s+(?:my\s+)?(.+?)\s+profile$/i;

const ASK_INTENT_PREFIX =
  /^(?:summarize|explain|simplify|translate|compare|analyze|analyse|extract|draft|write\s+(?:an?|my)|generate\s+(?:notes|questions|flashcards|quiz|a\s+summary)|create\s+(?:notes|flashcards|questions)|what\s+does\s+(?:this|the)\s+(?:page|article)|ask\s+ai|@ai\s+|\/ai\s+)/i;

const ACT_TASK_PREFIX =
  /^(?:submit|apply\s+to|find\s+(?:me\s+)?(?:\d+\s+|suitable\s+|three\s+)?(?:[a-z]+\s+){0,2}(?:tutorials|internships|jobs|courses|articles|results|documentation)|research\s+.+?\s+across|compare\s+.+?\s+using\s+(?:the\s+)?(?:available\s+)?website|open\s+(?:the\s+)?relevant\s+documentation|extract\s+information\s+from|prepare\s+(?:this\s+|the\s+)?form|fill\s+out|automate|click\s+on|book|buy|order|purchase|send\s+(?:an?\s+)?email|post\s+on)\b/i;

function inferActWorkflow(input: string): AutopilotWorkflowKind {
  const lower = input.toLowerCase();
  if (/documentation|tutorial|install/i.test(lower)) return 'documentation_research';
  if (/form|fill|prepare|submit|apply/i.test(lower)) return 'form_preparation';
  if (/internship|job|career/i.test(lower)) return 'internship_discovery';
  if (/product|price|laptop|compare/i.test(lower)) return 'product_comparison';
  if (/click|step|dynamic|navigate/i.test(lower)) return 'dynamic_interaction';
  return 'general_task';
}

function inferAskTaskDetails(input: string): {
  prompt: string;
  suggestedTaskMode: IntelligenceTaskMode;
  suggestAttachCurrentPage: boolean;
  suggestCompareTabs: boolean;
} {
  const cleaned = input.replace(/^(?:@ai|\/ai|ask\s+ai:?)\s*/i, '').trim() || input.trim();
  const lower = cleaned.toLowerCase();
  let suggestedTaskMode: IntelligenceTaskMode = 'chat';
  if (/^summarize|\bsummary\b/i.test(lower)) suggestedTaskMode = 'summarize';
  else if (/^explain|^simplify|\bexplain\b/i.test(lower)) suggestedTaskMode = 'explain';
  else if (/^translate|\btranslate\b/i.test(lower)) suggestedTaskMode = 'translate';
  else if (/^compare|\bcompare\b/i.test(lower)) suggestedTaskMode = 'compare';
  else if (/notes|flashcard|quiz|study/i.test(lower)) suggestedTaskMode = 'study';
  else if (/^draft|^write\b/i.test(lower)) suggestedTaskMode = 'write';

  const suggestCompareTabs = /\b(tabs|compare\s+these)\b/i.test(lower);
  const suggestAttachCurrentPage =
    !suggestCompareTabs && /\b(this\s+page|current\s+page|this\s+article|this\s+website|webpage)\b/i.test(lower);

  return {
    prompt: cleaned,
    suggestedTaskMode,
    suggestAttachCurrentPage,
    suggestCompareTabs,
  };
}

const EXPLICIT_SEARCH_PREFIX = /^(?:search(?:\s+for)?|google|duckduckgo|look\s+up)\s+(.+)$/i;
const EXPLICIT_OPEN_PREFIX = /^(?:open|go\s+to|visit|navigate\s+to)\s+(.+)$/i;

export function buildSearchUrl(query: string, engine: SearchEngineId = 'duckduckgo'): string {
  const fn = SEARCH_TEMPLATES[engine] ?? SEARCH_TEMPLATES.duckduckgo;
  return fn(query.trim());
}

/**
 * Resolves a named workspace or profile unambiguously without silently picking an unrelated match.
 */
export function resolveNamedEntity<T extends { id: string; name: string }>(
  items: T[],
  rawName: string
): { match?: T; error?: string } {
  const target = rawName.trim().toLowerCase();
  if (!target) {
    return { error: 'No target name provided.' };
  }
  const exact = items.filter((item) => item.name.trim().toLowerCase() === target);
  if (exact.length === 1) return { match: exact[0] };
  if (exact.length > 1) {
    return { error: `Multiple items match "${rawName}". Select one from the switcher.` };
  }
  const prefix = items.filter((item) => item.name.trim().toLowerCase().startsWith(target));
  if (prefix.length === 1) return { match: prefix[0] };
  if (prefix.length > 1) {
    return {
      error: `Ambiguous name "${rawName}" matches: ${prefix.map((p) => p.name).join(', ')}.`,
    };
  }
  return {
    error: `No match found for "${rawName}". Available: ${items.map((p) => p.name).join(', ')}.`,
  };
}

/**
 * Deterministic Tier 1 intent parser.
 * Zero LLM inference; never executes arbitrary code or silently runs unrelated actions on AI prompts.
 */
export function classifyIntent(
  rawInput: string,
  searchEngine: SearchEngineId = 'duckduckgo',
  explicitMode: VerbIntentMode = 'auto'
): IntentResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      kind: 'unsupported_ai',
      rawInput,
      reason: 'Enter a URL, search query, browser command, or question.',
      label: 'Empty input',
    };
  }

  // Explicit mode overrides bypass ambiguous heuristics cleanly (except scheme safety).
  if (explicitMode === 'act') {
    const cleaned = trimmed.replace(/^(?:@act|\/act)\s*/i, '').trim() || trimmed;
    return {
      kind: 'act',
      mode: 'act',
      rawInput,
      objective: cleaned,
      suggestedWorkflow: inferActWorkflow(cleaned),
      label: `Act (Autopilot): ${cleaned.slice(0, 48)}`,
    };
  }

  if (explicitMode === 'ask') {
    const details = inferAskTaskDetails(trimmed);
    return {
      kind: 'ask',
      mode: 'ask',
      rawInput,
      ...details,
      label: `Ask Verb: ${details.prompt.slice(0, 48)}`,
    };
  }

  if (explicitMode === 'search') {
    return {
      kind: 'search',
      mode: 'search',
      rawInput,
      query: trimmed,
      engine: searchEngine,
      searchUrl: buildSearchUrl(trimmed, searchEngine),
      label: `Search ${searchEngine}: ${trimmed}`,
    };
  }

  if (explicitMode === 'navigate') {
    const candidate = normalizeExplicitUrlCandidate(trimmed);
    if (candidate?.ok && candidate.url) {
      return {
        kind: 'url',
        mode: 'navigate',
        rawInput,
        normalizedUrl: candidate.url,
        label: `Navigate to ${candidate.url}`,
      };
    }
    return {
      kind: 'unsupported_ai',
      rawInput,
      reason: candidate?.reason || `Cannot navigate directly to "${trimmed}". Enter a valid http/https URL.`,
      label: 'Invalid navigation target',
    };
  }

  // 1. Exact deterministic browser commands (0 LLM)
  for (const entry of COMMAND_PATTERNS) {
    if (entry.pattern.test(trimmed)) {
      return {
        kind: 'command',
        mode: 'command',
        rawInput,
        command: entry.command,
        label: entry.label,
      };
    }
  }

  // 2. Named Phase 2 workspace/profile commands
  const wsSwitch = NAMED_WORKSPACE_SWITCH_RE.exec(trimmed);
  if (wsSwitch?.[1]) {
    return {
      kind: 'command',
      mode: 'command',
      rawInput,
      command: 'switch_workspace',
      targetName: wsSwitch[1].trim(),
      label: `Switch workspace: ${wsSwitch[1].trim()}`,
    };
  }

  const wsCreate = NAMED_WORKSPACE_CREATE_RE.exec(trimmed);
  if (wsCreate) {
    return {
      kind: 'command',
      mode: 'command',
      rawInput,
      command: 'create_workspace',
      targetName: wsCreate[1]?.trim() || undefined,
      label: wsCreate[1]?.trim() ? `Create workspace: ${wsCreate[1].trim()}` : 'Create workspace',
    };
  }

  const profSwitch = NAMED_PROFILE_SWITCH_RE.exec(trimmed);
  if (profSwitch?.[1]) {
    return {
      kind: 'command',
      mode: 'command',
      rawInput,
      command: 'switch_profile',
      targetName: profSwitch[1].trim(),
      label: `Switch profile: ${profSwitch[1].trim()}`,
    };
  }

  // 3. Explicit "open <url>" / "visit <url>" / "go to <url>"
  const openMatch = EXPLICIT_OPEN_PREFIX.exec(trimmed);
  if (openMatch && openMatch[1]) {
    const target = openMatch[1].trim();
    const urlResult = normalizeExplicitUrlCandidate(target);
    if (urlResult?.ok && urlResult.url) {
      return {
        kind: 'url',
        mode: 'navigate',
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

  // 4. Direct URL or blocked scheme check
  const directUrl = normalizeExplicitUrlCandidate(trimmed);
  if (directUrl) {
    if (directUrl.ok && directUrl.url) {
      return {
        kind: 'url',
        mode: 'navigate',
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

  // 5. Explicit "search for ..." prefix
  const searchMatch = EXPLICIT_SEARCH_PREFIX.exec(trimmed);
  if (searchMatch && searchMatch[1]) {
    const query = searchMatch[1].trim();
    return {
      kind: 'search',
      mode: 'search',
      rawInput,
      query,
      engine: searchEngine,
      searchUrl: buildSearchUrl(query, searchEngine),
      label: `Search: ${query}`,
    };
  }

  // 6. Autonomous Act prompts -> Verb Autopilot (enforced by Verb Guard + human approvals)
  if (ACT_TASK_PREFIX.test(trimmed)) {
    return {
      kind: 'act',
      mode: 'act',
      rawInput,
      objective: trimmed,
      suggestedWorkflow: inferActWorkflow(trimmed),
      label: `Act (Autopilot): ${trimmed.slice(0, 48)}`,
    };
  }

  // 7. Read-only Ask prompts -> Verb Intelligence sidebar
  if (ASK_INTENT_PREFIX.test(trimmed)) {
    const details = inferAskTaskDetails(trimmed);
    return {
      kind: 'ask',
      mode: 'ask',
      rawInput,
      ...details,
      label: `Ask: ${details.prompt.slice(0, 48)}`,
    };
  }

  // 8. Default web search
  return {
    kind: 'search',
    mode: 'search',
    rawInput,
    query: trimmed,
    engine: searchEngine,
    searchUrl: buildSearchUrl(trimmed, searchEngine),
    label: `Search ${searchEngine}: ${trimmed}`,
  };
}
