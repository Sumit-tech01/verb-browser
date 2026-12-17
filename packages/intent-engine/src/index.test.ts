import { describe, it, expect } from 'vitest';
import { classifyIntent, resolveNamedEntity } from './index.js';

describe('@verb/intent-engine Tier 1', () => {
  it('recognizes explicit URLs and open commands', () => {
    const a = classifyIntent('Open github.com');
    expect(a.kind).toBe('url');
    if (a.kind === 'url') expect(a.normalizedUrl).toBe('https://github.com/');

    const b = classifyIntent('https://verb.sumitjagtap.dev');
    expect(b.kind).toBe('url');
  });

  it('blocks unsafe schemes cleanly', () => {
    const res = classifyIntent('file:///etc/passwd');
    expect(res.kind).toBe('unsupported_ai');
  });

  it('parses Phase 1 and Phase 2 deterministic browser commands without an LLM', () => {
    const cases: Array<[string, string, string?]> = [
      ['Open a new tab', 'new_tab'],
      ['Close this tab', 'close_tab'],
      ['Close all other tabs', 'close_other_tabs'],
      ['Switch to the next tab', 'next_tab'],
      ['Go back', 'go_back'],
      ['Go forward', 'go_forward'],
      ['Reload this page', 'reload_page'],
      ['Enable dark mode', 'enable_dark_mode'],
      ['Open a private window', 'open_private_window'],
      ['Zoom in', 'zoom_in'],
      ['Zoom out', 'zoom_out'],
      ['Reset zoom', 'zoom_reset'],
      ['Show my history', 'show_history'],
      ['Open bookmarks', 'open_bookmarks'],
      ['Bookmark this page', 'bookmark_page'],
      ['Show my downloads', 'show_downloads'],
      ['Open my College workspace', 'switch_workspace', 'College'],
      ['Create a new workspace', 'create_workspace'],
      ['Switch to my Personal profile', 'switch_profile', 'Personal'],
      ['Open reader mode', 'open_reader_mode'],
      ['Close reader mode', 'close_reader_mode'],
      ['Split this window', 'split_window'],
      ['Restore my last session', 'restore_session'],
      ['Open privacy settings', 'open_privacy_settings'],
      ['Open verb pulse', 'open_pulse'],
      ['Open Verb Intelligence', 'toggle_intelligence'],
      ['Open Verb Autopilot', 'toggle_autopilot'],
    ];

    for (const [input, expectedCmd, expectedTarget] of cases) {
      const parsed = classifyIntent(input);
      expect(parsed.kind).toBe('command');
      if (parsed.kind === 'command') {
        expect(parsed.command).toBe(expectedCmd);
        if (expectedTarget) expect(parsed.targetName).toBe(expectedTarget);
      }
    }
  });

  it('validates named workspace/profile resolution without picking unrelated entries', () => {
    const workspaces = [
      { id: '1', name: 'Personal' },
      { id: '2', name: 'College' },
      { id: '3', name: 'College CS' },
    ];
    expect(resolveNamedEntity(workspaces, 'Personal').match?.id).toBe('1');
    expect(resolveNamedEntity(workspaces, 'Coll').error).toContain('Ambiguous');
    expect(resolveNamedEntity(workspaces, 'Unknown').error).toContain('No match');
  });

  it('recognizes explicit and implicit search queries', () => {
    const res = classifyIntent('Search for JavaScript tutorials', 'duckduckgo');
    expect(res.kind).toBe('search');
    if (res.kind === 'search') {
      expect(res.query).toBe('JavaScript tutorials');
      expect(res.searchUrl).toContain('duckduckgo.com/?q=JavaScript%20tutorials');
    }
  });

  it('differentiates Ask prompts and routes Act prompts cleanly to Autopilot', () => {
    const askPage = classifyIntent('Explain this page');
    expect(askPage.kind).toBe('ask');
    if (askPage.kind === 'ask') {
      expect(askPage.suggestedTaskMode).toBe('explain');
      expect(askPage.suggestAttachCurrentPage).toBe(true);
    }

    const askCompare = classifyIntent('Compare these open tabs');
    expect(askCompare.kind).toBe('ask');
    if (askCompare.kind === 'ask') {
      expect(askCompare.suggestedTaskMode).toBe('compare');
      expect(askCompare.suggestCompareTabs).toBe(true);
    }

    const actReq = classifyIntent('Submit this application');
    expect(actReq.kind).toBe('act');
    if (actReq.kind === 'act') {
      expect(actReq.suggestedWorkflow).toBe('form_preparation');
    }

    const docAct = classifyIntent('Find three official tutorials about AI agents');
    expect(docAct.kind).toBe('act');
    if (docAct.kind === 'act') {
      expect(docAct.suggestedWorkflow).toBe('documentation_research');
    }

    const forcedAsk = classifyIntent('TypeScript vs Rust', 'duckduckgo', 'ask');
    expect(forcedAsk.kind).toBe('ask');
  });
});
