import { describe, expect, it } from 'vitest';
import { alphaFor, interpolateFrames } from './interpolate';
import type { FrameSnapshot } from './protocol';

function frame(time: number, bodies: [id: number, x: number][]): FrameSnapshot {
  return {
    time,
    achievedWarp: 1,
    count: bodies.length,
    ids: Uint32Array.from(bodies.map(([id]) => id)),
    kinds: new Uint8Array(bodies.length),
    radii: new Float64Array(bodies.length).fill(1),
    positions: Float64Array.from(bodies.flatMap(([, x]) => [x, 0, 0])),
    trail: new Float64Array(0),
    trailEpoch: 0,
  };
}

describe('interpolation', () => {
  it('alphaFor is the fraction of one frame interval elapsed since the latest frame', () => {
    expect(alphaFor(100, 50, 100)).toBe(0);
    expect(alphaFor(125, 50, 100)).toBe(0.5);
    expect(alphaFor(500, 50, 100)).toBe(1);
    expect(alphaFor(100, 100, 100)).toBe(1);
  });

  it('matches bodies by id even when their order changed', () => {
    const prev = frame(0, [[1, 0], [2, 100]]);
    const curr = frame(10, [[2, 200], [1, 10]]);
    const out = interpolateFrames(prev, curr, 0.5);
    expect(out.time).toBe(5);
    expect(out.positions[0]).toBe(150); // id 2
    expect(out.positions[3]).toBe(5); // id 1
    expect([...out.ids]).toEqual([2, 1]);
  });

  it('uses the latest position for new bodies and when there is no previous frame', () => {
    const curr = frame(10, [[1, 10], [3, 30]]);
    expect(interpolateFrames(frame(0, [[1, 0]]), curr, 0.5).positions[3]).toBe(30);
    expect(interpolateFrames(null, curr, 0.5).positions[0]).toBe(10);
  });

  it('drops bodies removed since the previous frame and passes kinds through', () => {
    const prev = frame(0, [[1, 0], [2, 100], [3, 300]]);
    const curr = frame(10, [[3, 310], [1, 10]]);
    curr.kinds[0] = 1;
    const out = interpolateFrames(prev, curr, 0.5);
    expect(out.count).toBe(2);
    expect([...out.ids]).toEqual([3, 1]);
    expect([...out.positions]).toEqual([305, 0, 0, 5, 0, 0]);
    expect([...out.kinds]).toEqual([1, 0]);
  });

  it('does not modify its inputs', () => {
    const prev = frame(0, [[1, 0]]);
    const curr = frame(10, [[1, 10]]);
    interpolateFrames(prev, curr, 0.5);
    expect(curr.positions[0]).toBe(10);
  });

  describe('relative to the parent', () => {
    const R = 3.844e8;
    /** A frame of bodies at explicit xyz positions. */
    function frame3(time: number, bodies: [id: number, x: number, y: number, z?: number][]): FrameSnapshot {
      const f = frame(time, bodies.map(([id]) => [id, 0]));
      bodies.forEach(([, x, y, z = 0], i) => f.positions.set([x, y, z], 3 * i));
      return f;
    }
    const at = (out: { positions: Float64Array }, i: number) =>
      [out.positions[3 * i], out.positions[3 * i + 1], out.positions[3 * i + 2]] as const;

    it('a Moon on a circle stays on it at the half step, where plain blending dips inside', () => {
      // Earth (1) moves along x; the Moon (2) sweeps 90° around it between the frames.
      const prev = frame3(0, [[1, 0, 0], [2, R, 0]]);
      const curr = frame3(10, [[1, 1000, 0], [2, 1000, R]]);
      const plain = interpolateFrames(prev, curr, 0.5);
      const [ex, ey] = at(plain, 0);
      const [mx, my] = at(plain, 1);
      expect(Math.hypot(mx - ex, my - ey) / R).toBeCloseTo(Math.SQRT1_2, 9); // the chord: 29% inside

      const out = interpolateFrames(prev, curr, 0.5, new Map([[2, 1], [1, null]]));
      const [ex2, ey2] = at(out, 0);
      const [mx2, my2, mz2] = at(out, 1);
      expect([ex2, ey2]).toEqual([500, 0]);
      expect(Math.hypot(mx2 - ex2, my2 - ey2, mz2) / R).toBeCloseTo(1, 12);
      expect(Math.atan2(my2 - ey2, mx2 - ex2)).toBeCloseTo(Math.PI / 4, 12);
    });

    it('chains through the hierarchy (Sun → Earth → Moon) and blends the distance linearly', () => {
      const AU = 1.496e11;
      const prev = frame3(0, [[0, 0, 0], [1, AU, 0], [2, AU + R, 0]]);
      // Earth sweeps 60° around the Sun; the Moon 100° around Earth (below the 120° limit) and 10% further out.
      const e1 = [AU * Math.cos(Math.PI / 3), AU * Math.sin(Math.PI / 3)];
      const m1 = [e1[0] + 1.1 * R * Math.cos((5 * Math.PI) / 9), e1[1] + 1.1 * R * Math.sin((5 * Math.PI) / 9)];
      const curr = frame3(10, [[2, m1[0], m1[1]], [0, 0, 0], [1, e1[0], e1[1]]]);
      const out = interpolateFrames(prev, curr, 0.5, new Map([[1, 0], [2, 1], [0, null]]));
      const [mx, my] = at(out, 0);
      const [ex, ey] = at(out, 2);
      expect(Math.hypot(ex, ey) / AU).toBeCloseTo(1, 12);
      expect(Math.atan2(ey, ex)).toBeCloseTo(Math.PI / 6, 12);
      expect(Math.hypot(mx - ex, my - ey) / R).toBeCloseTo(1.05, 9);
      expect(Math.atan2(my - ey, mx - ex)).toBeCloseTo((5 * Math.PI) / 18, 9);
    });

    it('is exact at both ends', () => {
      const prev = frame3(0, [[1, 0, 0], [2, R, 0]]);
      const curr = frame3(10, [[1, 1000, 0], [2, 1000, R]]);
      const parents = new Map([[2, 1]]);
      expect([...interpolateFrames(prev, curr, 0, parents).positions]).toEqual([...prev.positions]);
      const end = interpolateFrames(prev, curr, 1, parents).positions;
      for (let k = 0; k < 6; k++) expect(end[k]).toBeCloseTo(curr.positions[k], 3);
    });

    it('falls back to plain blending without a usable parent', () => {
      const prev = frame3(0, [[1, 0, 0], [2, R, 0]]);
      const curr = frame3(10, [[2, 0, R], [3, 7, 7]]);
      const plain = interpolateFrames(prev, curr, 0.5).positions;
      // Parent 1 is gone from `curr`; parent 3 is new in `curr`; parent 9 was never there.
      for (const pid of [1, 3, 9]) {
        expect([...interpolateFrames(prev, curr, 0.5, new Map([[2, pid]])).positions]).toEqual([...plain]);
      }
    });

    it('falls back to plain blending for opposite directions and at zero distance', () => {
      const prev = frame3(0, [[1, 0, 0], [2, R, 0]]);
      const opposite = frame3(10, [[1, 0, 0], [2, -R, 0]]);
      expect(interpolateFrames(prev, opposite, 0.5, new Map([[2, 1]])).positions[3]).toBeCloseTo(0, 6);
      const onTop = frame3(10, [[1, 0, 0], [2, 0, 0]]);
      expect(interpolateFrames(prev, onTop, 0.5, new Map([[2, 1]])).positions[3]).toBeCloseTo(R / 2, 6);
    });

    it('falls back to plain blending beyond 120° per frame rather than sweeping backwards', () => {
      // 200° forwards between the frames: the short arc would go 160° backwards.
      const rad = (d: number) => (d * Math.PI) / 180;
      const prev = frame3(0, [[1, 0, 0], [2, R, 0]]);
      const curr = frame3(10, [[1, 0, 0], [2, R * Math.cos(rad(200)), R * Math.sin(rad(200))]]);
      const parents = new Map([[2, 1]]);
      const plain = interpolateFrames(prev, curr, 0.5).positions;
      expect([...interpolateFrames(prev, curr, 0.5, parents).positions]).toEqual([...plain]);
      // 125° also falls back; 115° still follows the arc.
      const at125 = frame3(10, [[1, 0, 0], [2, R * Math.cos(rad(125)), R * Math.sin(rad(125))]]);
      expect([...interpolateFrames(prev, at125, 0.5, parents).positions]).toEqual([...interpolateFrames(prev, at125, 0.5).positions]);
      const at115 = frame3(10, [[1, 0, 0], [2, R * Math.cos(rad(115)), R * Math.sin(rad(115))]]);
      const out = interpolateFrames(prev, at115, 0.5, parents).positions;
      expect(Math.hypot(out[3], out[4]) / R).toBeCloseTo(1, 12);
      expect(Math.atan2(out[4], out[3])).toBeCloseTo(rad(57.5), 12);
    });

    it('survives a cycle in a stale hierarchy', () => {
      const prev = frame3(0, [[1, 0, 0], [2, R, 0]]);
      const curr = frame3(10, [[1, 10, 0], [2, R + 10, 0]]);
      const out = interpolateFrames(prev, curr, 0.5, new Map([[1, 2], [2, 1]]));
      expect(out.positions[0]).toBeCloseTo(5, 6);
      expect(out.positions[3]).toBeCloseTo(R + 5, 6);
    });
  });
});
