import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TRAIL_CAPACITY, TRAIL_MIN_ANGLE, TrailLine } from './trailLine';

const ORIGIN = [0, 0, 0] as const;
const REF = [0, 0, 0];

function attrs(t: TrailLine): { pos: THREE.BufferAttribute; col: THREE.BufferAttribute } {
  return {
    pos: t.line.geometry.getAttribute('position') as THREE.BufferAttribute,
    col: t.line.geometry.getAttribute('color') as THREE.BufferAttribute,
  };
}

/** What drawing the line does for the upload bookkeeping. */
function drawn(t: TrailLine): void {
  (t.line.onAfterRender as () => void)();
}

/** A body on the unit circle (×1e11 m) at angle `a`. */
const at = (a: number): number[] => [1e11 * Math.cos(a), 1e11 * Math.sin(a), 0];

describe('TrailLine uploads', () => {
  it('uploads only the live vertex when the body moved without a new sample', () => {
    const t = new TrailLine('#ffffff');
    t.update(at(0), 0, REF, 0, ORIGIN); // first sample: full upload
    drawn(t);
    const { pos } = attrs(t);
    const v = pos.version;
    t.update(at(TRAIL_MIN_ANGLE / 4), 0, REF, 0, ORIGIN);
    expect(pos.version).toBe(v + 1);
    expect(pos.updateRanges).toEqual([{ start: 3, count: 3 }]); // vertex n = 1
  });

  it('adds the live-vertex range once when it moves twice before the line is drawn', () => {
    const t = new TrailLine('#ffffff');
    t.update(at(0), 0, REF, 0, ORIGIN);
    drawn(t);
    t.update(at(TRAIL_MIN_ANGLE / 4), 0, REF, 0, ORIGIN);
    t.update(at(TRAIL_MIN_ANGLE / 3), 0, REF, 0, ORIGIN);
    expect(attrs(t).pos.updateRanges).toEqual([{ start: 3, count: 3 }]);
  });

  it('keeps a pending whole-buffer upload whole when the live vertex moves before the line is drawn', () => {
    const t = new TrailLine('#ffffff');
    t.update(at(0), 0, REF, 0, ORIGIN);
    t.update(at(TRAIL_MIN_ANGLE / 4), 0, REF, 0, ORIGIN); // not drawn in between (hidden)
    expect(attrs(t).pos.updateRanges).toEqual([]);
  });

  it('skips the upload when nothing changed (paused)', () => {
    const t = new TrailLine('#ffffff');
    t.update(at(0), 0, REF, 0, ORIGIN);
    t.update(at(0.001), 0, REF, 0, ORIGIN);
    const { pos, col } = attrs(t);
    const pv = pos.version;
    const cv = col.version;
    t.update(at(0.001), 0, REF, 0, [5, 5, 5]); // only the origin moved: a transform, no upload
    expect(pos.version).toBe(pv);
    expect(col.version).toBe(cv);
    expect(t.line.position.x).toBe(-5);
  });

  it('uploads the whole buffer on a new sample', () => {
    const t = new TrailLine('#ffffff');
    t.update(at(0), 0, REF, 0, ORIGIN);
    drawn(t);
    t.update(at(TRAIL_MIN_ANGLE / 4), 0, REF, 0, ORIGIN); // leaves a live-vertex range behind
    expect(attrs(t).pos.updateRanges).toHaveLength(1);
    const { pos } = attrs(t);
    t.update(at(2 * TRAIL_MIN_ANGLE), 0, REF, 0, ORIGIN);
    expect(pos.updateRanges).toEqual([]);
    expect(t.line.geometry.drawRange.count).toBe(3);
  });

  it('stops rewriting colours once the buffer is full', () => {
    const t = new TrailLine('#ffffff');
    const step = 1.5 * TRAIL_MIN_ANGLE;
    let k = 0;
    for (; k < TRAIL_CAPACITY; k++) t.update(at(k * step), 0, REF, 0, ORIGIN);
    const { col, pos } = attrs(t);
    const cv = col.version;
    const pv = pos.version;
    t.update(at(k * step), 0, REF, 0, ORIGIN); // a new sample, buffer already full
    expect(pos.version).toBe(pv + 1);
    expect(col.version).toBe(cv);
    expect(t.line.geometry.drawRange.count).toBe(TRAIL_CAPACITY + 1);
  });

  it('rewrites colours after clear()', () => {
    const t = new TrailLine('#ffffff');
    for (let k = 0; k < TRAIL_CAPACITY; k++) t.update(at(k * 1.5 * TRAIL_MIN_ANGLE), 0, REF, 0, ORIGIN);
    t.clear();
    const { col } = attrs(t);
    const cv = col.version;
    t.update(at(0), 0, REF, 0, ORIGIN);
    t.update(at(2 * TRAIL_MIN_ANGLE), 0, REF, 0, ORIGIN);
    expect(col.version).toBeGreaterThan(cv);
    expect(col.array[4 * 1 + 3]).toBeCloseTo(0.6 * 1 / 2, 6); // vertex 1 of n = 2
  });
});
