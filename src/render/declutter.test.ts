import { describe, expect, it } from 'vitest';
import { declutter } from './declutter';

describe('declutter', () => {
  it('hides a lower-priority label overlapping a higher-priority one', () => {
    const shown = declutter(
      [
        { id: 1, x: 100, y: 100, priority: 10 }, // Earth
        { id: 2, x: 104, y: 102, priority: 1 }, // Moon, almost on top of Earth
        { id: 3, x: 300, y: 100, priority: 5 },
      ],
      16,
    );
    expect([...shown].sort((a, b) => a - b)).toEqual([1, 3]);
  });

  it('keeps everything when labels are apart', () => {
    expect(declutter([{ id: 1, x: 0, y: 0, priority: 1 }, { id: 2, x: 50, y: 0, priority: 2 }], 16).size).toBe(2);
  });

  it('is independent of input order', () => {
    const a = { id: 1, x: 0, y: 0, priority: 1 };
    const b = { id: 2, x: 5, y: 0, priority: 2 };
    expect([...declutter([a, b], 16)]).toEqual([2]);
    expect([...declutter([b, a], 16)]).toEqual([2]);
  });

  it('always keeps a label with priority Infinity (the focused body)', () => {
    const focused = { id: 7, x: 0, y: 0, priority: Infinity };
    const big = { id: 1, x: 3, y: 0, priority: 1e9 };
    expect([...declutter([big, focused], 16)]).toEqual([7]);
  });

  describe('with label boxes (x, y is the bottom-left corner)', () => {
    const box = (id: number, x: number, y: number, priority: number, width = 40, height = 14) =>
      ({ id, x, y, priority, width, height });

    it('hides a label whose box overlaps a kept one even when the corners are far apart', () => {
      // Earth's label is 40 px wide; the Moon's starts 30 px to the right, 5 px lower: corners 30 px apart
      // (more than minDist), but the boxes overlap.
      const shown = declutter([box(1, 100, 100, 10), box(2, 130, 105, 1)], 18);
      expect([...shown]).toEqual([1]);
    });

    it('keeps labels whose boxes do not overlap even when the corners are close', () => {
      // Stacked: the Moon's box sits just below Earth's (14 px tall), corners 15 px apart (< minDist).
      const shown = declutter([box(1, 100, 100, 10), box(2, 100, 115, 1)], 18);
      expect([...shown].sort((a, b) => a - b)).toEqual([1, 2]);
    });

    it('requires a gap of boxGapPx between boxes', () => {
      const a = box(1, 0, 100, 10);
      const b = box(2, 42, 100, 1); // 2 px right of a's right edge
      expect(declutter([a, b], 18, 2).size).toBe(2);
      expect(declutter([a, b], 18, 3).size).toBe(1);
    });

    it('falls back to the anchor distance when either label has no box', () => {
      expect(declutter([box(1, 0, 0, 10), { id: 2, x: 30, y: 0, priority: 1 }], 18).size).toBe(2);
      expect(declutter([box(1, 0, 0, 10), { id: 2, x: 10, y: 0, priority: 1 }], 18).size).toBe(1);
    });
  });
});
