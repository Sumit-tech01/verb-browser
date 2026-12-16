import { describe, it, expect } from 'vitest';
import {
  computeViewportBounds,
  clampZoomFactor,
  shouldIgnoreLoadError,
} from './index.js';

describe('@verb/browser-core helpers', () => {
  it('computes resized WebContentsView bounds respecting chrome insets', () => {
    const bounds = computeViewportBounds(1280, 820, {
      topOffset: 84,
      leftOffset: 240,
      rightOffset: 0,
      modalOpen: false,
    });
    expect(bounds).toEqual({ x: 240, y: 84, width: 1040, height: 736 });
  });

  it('clamps zoom factor between 0.25 and 3.0', () => {
    expect(clampZoomFactor(0.1)).toBe(0.25);
    expect(clampZoomFactor(5.0)).toBe(3.0);
    expect(clampZoomFactor(1.1)).toBe(1.1);
  });

  it('ignores ERR_ABORTED (-3) redirects while surfacing real load errors', () => {
    expect(shouldIgnoreLoadError(-3)).toBe(true);
    expect(shouldIgnoreLoadError(-105)).toBe(false); // ERR_NAME_NOT_RESOLVED
  });
});
