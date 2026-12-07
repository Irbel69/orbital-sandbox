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
});
