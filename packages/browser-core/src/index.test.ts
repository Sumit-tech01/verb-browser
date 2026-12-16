import { describe, it, expect } from 'vitest';
import {
  computeViewportBounds,
  computeSplitPaneBounds,
  clampZoomFactor,
  shouldIgnoreLoadError,
} from './index.js';

describe('@verb/browser-core helpers', () => {
  it('computes resized WebContentsView bounds respecting chrome insets and right sidebar', () => {
    const bounds = computeViewportBounds(1280, 820, {
      topOffset: 84,
      leftOffset: 240,
      rightOffset: 380,
      modalOpen: false,
    });
    expect(bounds).toEqual({ x: 240, y: 84, width: 660, height: 736 });
  });

  it('computes side-by-side split pane bounds with divider gap and ratio clamping', () => {
    const total = { x: 0, y: 84, width: 1200, height: 736 };
    const split = computeSplitPaneBounds(total, 0.5, 6);
    expect(split.left.x).toBe(0);
    expect(split.left.width).toBe(597);
    expect(split.right.x).toBe(603);
    expect(split.right.width).toBe(597);

    const clamped = computeSplitPaneBounds(total, 0.05, 6);
    expect(clamped.left.width).toBe(237);
  });

  it('clamps zoom factor between 0.25 and 3.0', () => {
    expect(clampZoomFactor(0.1)).toBe(0.25);
    expect(clampZoomFactor(5.0)).toBe(3.0);
    expect(clampZoomFactor(1.1)).toBe(1.1);
  });

  it('ignores ERR_ABORTED (-3) redirects while surfacing real load errors', () => {
    expect(shouldIgnoreLoadError(-3)).toBe(true);
    expect(shouldIgnoreLoadError(-105)).toBe(false);
  });
});
