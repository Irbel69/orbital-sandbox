import { describe, expect, it } from 'vitest';
import {
  GHOST_END_FRACTION, MERGE_MAX_MS, MERGE_MIN_MS, MergeClock, ghostEndRadius, ghostRadius, mergeDurationMs,
  mergeEase, mergeOffset, mergeProgress, sinkStart, tweenRadius,
} from './mergeAnimation';

type Vec3 = [number, number, number];

describe('mergeDurationMs', () => {
  it('grows with the size ratio and stays within its clamps', () => {
    expect(mergeDurationMs(1, 1e6)).toBeCloseTo(MERGE_MIN_MS, 0);
    const marsEarth = mergeDurationMs(3390e3, 6371e3);
    expect(marsEarth).toBeGreaterThan(2000);
    expect(marsEarth).toBeLessThan(3000);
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
  it('starts at rest, then sinks at a steady speed, monotonic and continuous', () => {
    expect(mergeEase(0)).toBe(0);
    expect(mergeEase(1)).toBeCloseTo(1, 12);
    expect(mergeEase(2)).toBeCloseTo(1, 12);
    // Slow start: the first 5% of the time covers well under 5% of the way.
    expect(mergeEase(0.05)).toBeLessThan(0.01);
    let last = 0;
    for (let t = 0.01; t <= 1; t += 0.01) {
      const u = mergeEase(t);
      expect(u).toBeGreaterThanOrEqual(last);
      expect(u - last).toBeLessThan(0.013); // no jump anywhere (steady speed 1/0.85 per unit time)
      last = u;
    }
    // Steady (linear) after the ramp.
    expect(mergeEase(0.8) - mergeEase(0.6)).toBeCloseTo(mergeEase(0.6) - mergeEase(0.4), 12);
  });
  it('keeps Mars part in, part out of Earth for most of the sink', () => {
    const rs = 6371e3;
    const ra = 3390e3;
    const start: Vec3 = [rs + ra, 0, 0];
    // Part out while the centre distance exceeds rs - ra.
    let partOut = 0;
    for (let t = 0; t < 1; t += 0.001) if (Math.hypot(...mergeOffset([0, 0, 0], start, t)) > rs - ra) partOut++;
    expect(partOut / 1000).toBeGreaterThan(0.7);
    expect(mergeDurationMs(ra, rs) * (partOut / 1000)).toBeGreaterThan(1700);
  });
});

describe('sinkStart', () => {
  it('brings an offset beyond contact in to contact, along the same direction', () => {
    const s = sinkStart([0, 0, 0], [12e6, 0, 5e6], 9.761e6);
    expect(Math.hypot(...s)).toBeCloseTo(9.761e6, 3);
    expect(s[2] / s[0]).toBeCloseTo(5 / 12, 12);
  });
  it('keeps an offset already within contact', () => {
    expect(sinkStart([0, 0, 0], [9e6, 0, 0], 9.761e6)).toEqual([9e6, 0, 0]);
    expect(sinkStart([0, 0, 0], [0, 0, 0], 1)).toEqual([0, 0, 0]);
  });
  it('may write in place', () => {
    const v: Vec3 = [20, 0, 0];
    expect(sinkStart(v, v, 10)).toBe(v);
    expect(v).toEqual([10, 0, 0]);
  });
});

describe('mergeOffset', () => {
  const start: Vec3 = [9e6, 3e6, 0];
  it('starts at the contact offset and ends at the centre, straight in', () => {
    const out: Vec3 = [0, 0, 0];
    expect(mergeOffset(out, start, 0)).toEqual(start);
    const mid = mergeOffset([0, 0, 0], start, 0.5);
    expect(mid[1] / mid[0]).toBeCloseTo(start[1] / start[0], 12);
    const end = mergeOffset(out, start, 1);
    expect(Math.hypot(...end)).toBeLessThan(1e-6);
  });
  it('writes into out without allocating a new array', () => {
    const out: Vec3 = [1, 2, 3];
    expect(mergeOffset(out, start, 0.5)).toBe(out);
  });
});

describe('ghost radius', () => {
  it('keeps its size, then shrinks to fit well inside the survivor', () => {
    const end = ghostEndRadius(3390e3, 6371e3);
    expect(end).toBe(GHOST_END_FRACTION * 6371e3);
    expect(ghostRadius(3390e3, end, 0)).toBe(3390e3);
    expect(ghostRadius(3390e3, end, 0.84)).toBe(3390e3); // full size until mostly inside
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
