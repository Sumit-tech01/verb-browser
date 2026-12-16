import { describe, it, expect } from 'vitest';
import {
  CreateTabInputSchema,
  NavigateInputSchema,
  UpdateSettingsSchema,
} from './index.js';

describe('@verb/shared-types IPC schemas', () => {
  it('accepts valid navigation payloads and rejects oversized inputs', () => {
    expect(NavigateInputSchema.safeParse({ input: 'https://example.com' }).success).toBe(true);
    expect(NavigateInputSchema.safeParse({ input: '' }).success).toBe(false);
    expect(NavigateInputSchema.safeParse({ input: 'a'.repeat(5000) }).success).toBe(false);
  });

  it('validates tab creation and settings payloads', () => {
    expect(CreateTabInputSchema.safeParse({ isPrivate: true }).success).toBe(true);
    expect(
      UpdateSettingsSchema.safeParse({
        theme: 'dark',
        tabLayout: 'vertical',
        searchEngine: 'duckduckgo',
      }).success
    ).toBe(true);
    expect(UpdateSettingsSchema.safeParse({ theme: 'neon' }).success).toBe(false);
  });
});
