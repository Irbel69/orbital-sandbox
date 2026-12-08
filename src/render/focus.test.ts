import { describe, expect, it } from 'vitest';
import { fallbackFocus } from './focus';

const frame = (ids: number[], radii: number[]) => ({
  count: ids.length, ids: Uint32Array.from(ids), radii: Float64Array.from(radii),
});

describe('fallbackFocus', () => {
  it('returns null for an empty frame', () => {
    expect(fallbackFocus(frame([], []))).toBeNull();
  });

  it('picks the body with the largest radius', () => {
    expect(fallbackFocus(frame([4, 7, 9], [6.4e6, 7e8, 7e7]))).toBe(7);
  });

  it('keeps the first of equal radii', () => {
    expect(fallbackFocus(frame([3, 5], [10, 10]))).toBe(3);
  });

  it('skips bodies that are not eligible', () => {
    expect(fallbackFocus(frame([4, 7, 9], [6.4e6, 7e8, 7e7]), (id) => id !== 7)).toBe(9);
    expect(fallbackFocus(frame([4], [1]), () => false)).toBeNull();
  });

  it('ignores only the count, not the capacity, of the arrays', () => {
    const f = { count: 1, ids: Uint32Array.from([2, 8]), radii: Float64Array.from([1, 100]) };
    expect(fallbackFocus(f)).toBe(2);
  });
});
