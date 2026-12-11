import { describe, expect, it } from 'vitest';
import {
  GHOST_END_FRACTION, MERGE_MAX_MS, MERGE_MIN_MS, MergeClock, ghostEndRadius, ghostRadius, mergeOffset,
  mergeProgress, sinkDurationMs, sinkEase, sinkEntrySlope, sinkStart, tweenRadius,
} from './mergeAnimation';

type Vec3 = [number, number, number];

/** Earth + Mars contact distance (m): the sink depth. */
const DEPTH = 6371e3 + 3390e3;

/**
 * The ghost's distance from the centre (m) at time `ms` of a sink entered at `speed` (m per wall second),
 * as SceneView drives it: duration, slope, then the offset along the straight path.
 */
function sink(speed: number): { duration: number; at: (ms: number) => number } {
  const duration = sinkDurationMs(DEPTH, speed);
  const slope = sinkEntrySlope(DEPTH, speed, duration);
  const start: Vec3 = [DEPTH, 0, 0];
  return {
    duration,
    at: (ms) => Math.hypot(...mergeOffset([0, 0, 0], start, mergeProgress(ms, duration), slope)),
  };
}

describe('sinkDurationMs', () => {
  it('is T = 2d / v0 (constant deceleration to rest at the centre) inside the clamp', () => {
    expect(sinkDurationMs(DEPTH, 2 * DEPTH)).toBeCloseTo(1000, 9); // v0 = 2d per second: 1 s
    expect(sinkDurationMs(DEPTH, 5 * DEPTH)).toBeCloseTo(400, 9);
    expect(sinkDurationMs(DEPTH, DEPTH)).toBeCloseTo(2000, 9);
    // Faster is shorter.
    expect(sinkDurationMs(DEPTH, 4 * DEPTH)).toBeLessThan(sinkDurationMs(DEPTH, 2 * DEPTH));
  });
  it('clamps at both ends', () => {
    expect(sinkDurationMs(DEPTH, 1e3)).toBe(MERGE_MAX_MS); // a crawl
    expect(sinkDurationMs(DEPTH, 1e12)).toBe(MERGE_MIN_MS); // a hard plunge
    expect(sinkDurationMs(DEPTH, 0)).toBe(MERGE_MAX_MS);
    expect(sinkDurationMs(DEPTH, Number.NaN)).toBe(MERGE_MAX_MS);
    expect(sinkDurationMs(DEPTH, Infinity)).toBe(MERGE_MIN_MS);
    expect(sinkDurationMs(0, 1e6)).toBe(MERGE_MIN_MS);
    expect(MERGE_MIN_MS).toBe(250);
    expect(MERGE_MAX_MS).toBe(3500);
  });
});

describe('sinkEase', () => {
  it('runs from 0 to 1 with entry slope k and zero exit slope, for every k in [0, 3]', () => {
    const h = 1e-6;
    for (const k of [0, 0.5, 1, 2, 2.5, 3]) {
      expect(sinkEase(0, k)).toBe(0);
      expect(sinkEase(1, k)).toBeCloseTo(1, 12);
      expect((sinkEase(h, k) - sinkEase(0, k)) / h).toBeCloseTo(k, 4);
      expect((sinkEase(1, k) - sinkEase(1 - h, k)) / h).toBeCloseTo(0, 4);
    }
  });
  it('is constant deceleration (2t − t²) for k = 2', () => {
    for (const t of [0.1, 0.3, 0.5, 0.9]) expect(sinkEase(t, 2)).toBeCloseTo(2 * t - t * t, 12);
  });
  it('never goes back out or past the centre (monotonic)', () => {
    for (const k of [0, 1, 2, 3]) {
      let last = 0;
      for (let t = 0; t <= 1.0001; t += 0.001) {
        const u = sinkEase(t, k);
        expect(u).toBeGreaterThanOrEqual(last - 1e-12);
        expect(u).toBeLessThanOrEqual(1 + 1e-12);
        last = u;
      }
    }
  });
});

describe('sinkEntrySlope and the sink as driven', () => {
  it('enters at the approach speed v0 (no stop at contact) when T = 2d / v0', () => {
    const v0 = DEPTH; // 2 s
    const s = sink(v0);
    expect(s.duration).toBeCloseTo(2000, 9);
    expect(sinkEntrySlope(DEPTH, v0, s.duration)).toBeCloseTo(2, 12);
    const speed0 = (s.at(0) - s.at(1)) / 1e-3; // m per wall second over the first ms
    expect(speed0 / v0).toBeCloseTo(1, 2);
  });
  it('ends at the centre at T with zero speed', () => {
    const s = sink(DEPTH);
    expect(s.at(s.duration)).toBeLessThan(1e-6);
    const speedEnd = (s.at(s.duration - 1) - s.at(s.duration)) / 1e-3;
    expect(speedEnd / DEPTH).toBeLessThan(1e-3);
  });
  it('keeps a slow body slow at contact when T is clamped up (the speed is still v0)', () => {
    const v0 = 0.2 * DEPTH; // T would be 10 s: clamped to 3.5 s
    const s = sink(v0);
    expect(s.duration).toBe(MERGE_MAX_MS);
    expect((s.at(0) - s.at(1)) / 1e-3 / v0).toBeCloseTo(1, 2);
    expect(s.at(s.duration)).toBeLessThan(1e-6);
  });
  it('plunges a fast body in the minimum time, at up to 1.5× the constant-deceleration entry speed', () => {
    const v0 = 100 * DEPTH; // T would be 20 ms: clamped to 250 ms, slope capped at 3
    const s = sink(v0);
    expect(s.duration).toBe(MERGE_MIN_MS);
    expect(sinkEntrySlope(DEPTH, v0, s.duration)).toBe(3);
    expect(s.at(s.duration)).toBeLessThan(1e-6);
  });
  it('is slow for a slow throw and quick for a fast one', () => {
    expect(sink(0.5 * DEPTH).duration).toBeGreaterThan(3 * sink(5 * DEPTH).duration);
  });
  it('has no slope without a depth or a speed', () => {
    expect(sinkEntrySlope(0, 1e6, 1000)).toBe(0);
    expect(sinkEntrySlope(DEPTH, 0, 1000)).toBe(0);
  });
});

describe('mergeProgress', () => {
  it('runs from 0 to 1, clamped', () => {
    expect(mergeProgress(-5, 1000)).toBe(0);
    expect(mergeProgress(500, 1000)).toBe(0.5);
    expect(mergeProgress(2000, 1000)).toBe(1);
    expect(mergeProgress(10, 0)).toBe(1);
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
    expect(mergeOffset(out, start, 0, 2)).toEqual(start);
    const mid = mergeOffset([0, 0, 0], start, 0.5, 2);
    expect(mid[1] / mid[0]).toBeCloseTo(start[1] / start[0], 12);
    expect(Math.hypot(...mergeOffset(out, start, 1, 2))).toBeLessThan(1e-6);
  });
  it('writes into out without allocating a new array', () => {
    const out: Vec3 = [1, 2, 3];
    expect(mergeOffset(out, start, 0.5, 2)).toBe(out);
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
    expect(tweenRadius(6371e3, merged, 0, 2)).toBe(6371e3);
    expect(tweenRadius(6371e3, merged, 1, 2)).toBe(merged);
    const mid = tweenRadius(6371e3, merged, 0.5, 2);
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
