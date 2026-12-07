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
});
