import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TRAIL_CAPACITY, TrailLine } from './trailLine';

const ORIGIN = [0, 0, 0] as const;
const REF = [0, 0, 0] as const;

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
const at = (a: number): [number, number, number] => [1e11 * Math.cos(a), 1e11 * Math.sin(a), 0];

/** Appends the point at angle `a` and draws the live point there. */
function step(t: TrailLine, a: number, origin: readonly number[] = ORIGIN): void {
  t.append(...at(a));
  t.update(at(a), REF, origin);
}

describe('TrailLine uploads', () => {
  it('is hidden until it has a point', () => {
    const t = new TrailLine('#ffffff');
    t.update(at(0), REF, ORIGIN);
    expect(t.line.visible).toBe(false);
    step(t, 0);
    expect(t.line.visible).toBe(true);
    expect(t.line.geometry.drawRange.count).toBe(2); // the point and the live vertex
  });

  it('uploads only the live vertex when the body moved without a new point', () => {
    const t = new TrailLine('#ffffff');
    step(t, 0); // first point: full upload
    drawn(t);
    const { pos } = attrs(t);
    const v = pos.version;
    t.update(at(0.001), REF, ORIGIN);
    expect(pos.version).toBe(v + 1);
    expect(pos.updateRanges).toEqual([{ start: 3, count: 3 }]); // vertex n = 1
  });

  it('adds the live-vertex range once when it moves twice before the line is drawn', () => {
    const t = new TrailLine('#ffffff');
    step(t, 0);
    drawn(t);
    t.update(at(0.001), REF, ORIGIN);
    t.update(at(0.002), REF, ORIGIN);
    expect(attrs(t).pos.updateRanges).toEqual([{ start: 3, count: 3 }]);
  });

  it('keeps a pending whole-buffer upload whole when the live vertex moves before the line is drawn', () => {
    const t = new TrailLine('#ffffff');
    step(t, 0);
    t.update(at(0.001), REF, ORIGIN); // not drawn in between (hidden)
    expect(attrs(t).pos.updateRanges).toEqual([]);
  });

  it('skips the upload when nothing changed (paused)', () => {
    const t = new TrailLine('#ffffff');
    step(t, 0);
    t.update(at(0.001), REF, ORIGIN);
    const { pos, col } = attrs(t);
    const pv = pos.version;
    const cv = col.version;
    t.update(at(0.001), REF, [5, 5, 5]); // only the origin moved: a transform, no upload
    expect(pos.version).toBe(pv);
    expect(col.version).toBe(cv);
    expect(t.line.position.x).toBe(-5);
  });

  it('uploads the whole buffer when points were appended', () => {
    const t = new TrailLine('#ffffff');
    step(t, 0);
    drawn(t);
    t.update(at(0.001), REF, ORIGIN); // leaves a live-vertex range behind
    expect(attrs(t).pos.updateRanges).toHaveLength(1);
    const { pos } = attrs(t);
    t.append(...at(0.01));
    t.append(...at(0.02));
    t.update(at(0.02), REF, ORIGIN);
    expect(pos.updateRanges).toEqual([]);
    expect(t.line.geometry.drawRange.count).toBe(4);
    expect(pos.array[3 * 2]).toBeCloseTo(at(0.02)[0], -4);
  });

  it('stops rewriting colours once the buffer is full', () => {
    const t = new TrailLine('#ffffff');
    let k = 0;
    for (; k < TRAIL_CAPACITY; k++) step(t, k * 0.01);
    const { col, pos } = attrs(t);
    const cv = col.version;
    const pv = pos.version;
    step(t, k * 0.01); // a new point, buffer already full
    expect(pos.version).toBe(pv + 1);
    expect(col.version).toBe(cv);
    expect(t.line.geometry.drawRange.count).toBe(TRAIL_CAPACITY + 1);
  });

  it('rewrites colours after clear(), and forgets the reference', () => {
    const t = new TrailLine('#ffffff');
    t.refId = 3;
    for (let k = 0; k < TRAIL_CAPACITY; k++) step(t, k * 0.01);
    t.clear();
    expect(t.refId).toBe(-1);
    const { col } = attrs(t);
    const cv = col.version;
    step(t, 0);
    step(t, 0.01);
    expect(col.version).toBeGreaterThan(cv);
    expect(col.array[4 * 1 + 3]).toBeCloseTo(0.6 * 1 / 2, 6); // vertex 1 of n = 2
  });

  it('draws a highlighted trail opaque at its head', () => {
    const t = new TrailLine('#ffffff');
    step(t, 0);
    step(t, 0.01);
    t.highlight = true;
    t.update(at(0.01), REF, ORIGIN);
    const { col } = attrs(t);
    expect(col.array[4 * 2 + 3]).toBeCloseTo(1, 6);
    t.highlight = false;
    t.update(at(0.01), REF, ORIGIN);
    expect(col.array[4 * 2 + 3]).toBeCloseTo(0.6, 6);
  });

  it('ends at its newest point when the live position is far off the trail (a chord at extreme warp)', () => {
    const t = new TrailLine('#ffffff');
    step(t, 0);
    step(t, 0.01);
    t.update(at(Math.PI), REF, ORIGIN); // half an orbit away: the interpolated body cut the chord
    const { pos } = attrs(t);
    expect(pos.array[3 * 2]).toBeCloseTo(at(0.01)[0], -4);
    t.update(at(0.015), REF, ORIGIN); // near the newest point: drawn
    expect(pos.array[3 * 2]).toBeCloseTo(at(0.015)[0], -4);
  });
});
