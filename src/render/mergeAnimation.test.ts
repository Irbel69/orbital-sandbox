import { describe, expect, it } from 'vitest';
import {
  GHOST_END_FRACTION, MERGE_MAX_MS, MERGE_MIN_MS, MergeClock, approachDirection, ghostEndRadius, ghostRadius,
  mergeDurationMs, mergeEase, mergeOffset, mergeProgress, tweenRadius,
} from './mergeAnimation';

type Vec3 = [number, number, number];

describe('mergeDurationMs', () => {
  it('grows with the size ratio and stays within its clamps', () => {
    expect(mergeDurationMs(1, 1e6)).toBeCloseTo(MERGE_MIN_MS, 0);
    expect(mergeDurationMs(3390e3, 6371e3)).toBeGreaterThan(mergeDurationMs(1737e3, 6371e3));
    expect(mergeDurationMs(5, 1)).toBe(MERGE_MAX_MS);
    expect(mergeDurationMs(0, 1)).toBe(MERGE_MIN_MS);
    expect(mergeDurationMs(1, 0)).toBe(MERGE_MAX_MS);
    expect(mergeDurationMs(Number.NaN, 1)).toBe(MERGE_MAX_MS);
  });
});

describe('mergeProgress and mergeEase', () => {
  it('runs from 0 to 1, clamped', () => {
    expect(mergeProgress(-5, 1000)).toBe(0);
    expect(mergeProgress(500, 1000)).toBe(0.5);
    expect(mergeProgress(2000, 1000)).toBe(1);
    expect(mergeProgress(10, 0)).toBe(1);
  });
  it('eases out: monotonic, fast at the start, flat at the end', () => {
    expect(mergeEase(0)).toBe(0);
    expect(mergeEase(1)).toBe(1);
    let last = 0;
    for (let t = 0.05; t <= 1; t += 0.05) {
      expect(mergeEase(t)).toBeGreaterThanOrEqual(last);
      last = mergeEase(t);
    }
    expect(mergeEase(0.01) / 0.01).toBeCloseTo(3, 1);
    expect((1 - mergeEase(0.99)) / 0.01).toBeLessThan(0.01);
  });
});

describe('mergeOffset', () => {
  const start: Vec3 = [9e6, 0, 0];
  const dir: Vec3 = [-0.6, 0.8, 0];
  it('starts at the contact offset and ends at the centre', () => {
    const out: Vec3 = [0, 0, 0];
    expect(mergeOffset(out, start, dir, 0)).toEqual(start);
    const end = mergeOffset(out, start, dir, 1);
    expect(Math.hypot(...end)).toBe(0);
  });
  it('leaves along the approach direction', () => {
    const a = mergeOffset([0, 0, 0], start, dir, 0);
    const b = mergeOffset([0, 0, 0], start, dir, 1e-4);
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const n = Math.hypot(d[0], d[1], d[2]);
    expect(d[0] / n).toBeCloseTo(dir[0], 3);
    expect(d[1] / n).toBeCloseTo(dir[1], 3);
  });
  it('writes into out without allocating a new array', () => {
    const out: Vec3 = [1, 2, 3];
    expect(mergeOffset(out, start, dir, 0.5)).toBe(out);
  });
});

describe('approachDirection', () => {
  it('is the unit motion between the last two drawn offsets', () => {
    const d = approachDirection([0, 0, 0], [10, 0, 0], [10, 4, 3]);
    expect(d[0]).toBeCloseTo(0);
    expect(d[1]).toBeCloseTo(-0.8);
    expect(d[2]).toBeCloseTo(-0.6);
  });
  it('falls back to straight in when the body did not move or there is no previous offset', () => {
    expect(approachDirection([0, 0, 0], [0, 5, 0], [0, 5, 0])).toEqual([-0, -1, -0]);
    expect(approachDirection([0, 0, 0], [0, 0, 2], null)).toEqual([-0, -0, -1]);
    expect(approachDirection([9, 9, 9], [0, 0, 0], null)).toEqual([0, 0, 0]);
  });
});

describe('ghost radius', () => {
  it('keeps its size, then shrinks to fit well inside the survivor', () => {
    const end = ghostEndRadius(3390e3, 6371e3);
    expect(end).toBe(GHOST_END_FRACTION * 6371e3);
    expect(ghostRadius(3390e3, end, 0)).toBe(3390e3);
    expect(ghostRadius(3390e3, end, 0.4)).toBe(3390e3);
    expect(ghostRadius(3390e3, end, 1)).toBe(end);
    // A small body keeps its own radius to the end.
    expect(ghostEndRadius(1e3, 6371e3)).toBe(1e3);
    // A large body into a black hole shrinks to half the hole's radius: fully inside at the end.
    expect(ghostEndRadius(7e8, 3e4)).toBe(1.5e4);
  });
});

describe('tweenRadius', () => {
  it('goes from the pre-merge radius to the merged one', () => {
    const merged = Math.cbrt(6371e3 ** 3 + 3390e3 ** 3);
    expect(tweenRadius(6371e3, merged, 0)).toBe(6371e3);
    expect(tweenRadius(6371e3, merged, 1)).toBe(merged);
    const mid = tweenRadius(6371e3, merged, 0.5);
    expect(mid).toBeGreaterThan(6371e3);
    expect(mid).toBeLessThan(merged);
  });
});

describe('MergeClock', () => {
  it('advances with wall time only while the simulated time moves', () => {
    const c = new MergeClock(100);
    expect(c.advance(1000, 0)).toBe(0);
    expect(c.advance(1016, 10)).toBe(16);
    expect(c.advance(1032, 10)).toBe(16); // paused: same frame time
    expect(c.advance(1048, 20)).toBe(32);
    expect(c.advance(5000, 30)).toBe(132); // a long gap counts at most 100 ms
  });
});
