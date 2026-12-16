import { describe, it, expect } from 'vitest';
import { classifyIntent } from './index.js';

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

  it('parses all deterministic browser commands without an LLM', () => {
    const cases: Array<[string, string]> = [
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
    ];

    for (const [input, expectedCmd] of cases) {
      const parsed = classifyIntent(input);
      expect(parsed.kind).toBe('command');
      if (parsed.kind === 'command') {
        expect(parsed.command).toBe(expectedCmd);
      }
    }
  });

  it('recognizes explicit and implicit search queries', () => {
    const res = classifyIntent('Search for JavaScript tutorials', 'duckduckgo');
    expect(res.kind).toBe('search');
    if (res.kind === 'search') {
      expect(res.query).toBe('JavaScript tutorials');
      expect(res.searchUrl).toContain('duckduckgo.com/?q=JavaScript%20tutorials');
    }
  });

  it('does not silently run searches for unsupported AI/agent requests', () => {
    const res = classifyIntent('Summarize this webpage for me');
    expect(res.kind).toBe('unsupported_ai');
  });
});
