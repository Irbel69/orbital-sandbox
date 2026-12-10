import { describe, expect, it } from 'vitest';
import { BodyState, Kind } from '../physics/state';
import {
  TRAIL_CAPACITY, TRAIL_MAX_GAP_STEPS, TRAIL_MIN_TURN, TRAIL_RECORD, TRAIL_TICK_CAP, TrailSampler, readTrailRecords,
} from './trailSampler';

/** A star at the origin and a planet on a circle of radius r at angle a, moving counter-clockwise at speed v. */
function system(a: number, r = 1e11, v = 3e4): { s: BodyState; star: number; planet: number } {
  const s = new BodyState();
  const star = s.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 2e30, radius: 7e8 });
  const planet = s.add({
    x: r * Math.cos(a), y: r * Math.sin(a), z: 0, vx: -v * Math.sin(a), vy: v * Math.cos(a), vz: 0, mass: 6e24, radius: 6e6,
  });
  return { s, star, planet };
}

/** Moves the planet of `sys` to angle a (and the star by `starShift` in x, at rest). */
function moveTo(sys: ReturnType<typeof system>, a: number, r = 1e11, v = 3e4): void {
  const { s, planet } = sys;
  const i = s.indexOf(planet);
  s.x[i] = r * Math.cos(a);
  s.y[i] = r * Math.sin(a);
  s.vx[i] = -v * Math.sin(a);
  s.vy[i] = v * Math.cos(a);
}

const parentsOf = (sys: ReturnType<typeof system>) => new Map<number, number | null>([[sys.star, null], [sys.planet, sys.star]]);

describe('TrailSampler', () => {
  it('records the first point of every trailed body at once, absolute in origin mode', () => {
    const sys = system(0);
    const t = new TrailSampler();
    t.configure('origin', null, 1);
    t.sample(sys.s, 10, parentsOf(sys));
    const recs = readTrailRecords(t.take());
    expect(recs).toHaveLength(2); // the star moves too in origin mode, so it has a trail
    const p = recs.find((r) => r.id === sys.planet);
    expect(p).toEqual({ id: sys.planet, time: 10, refId: 0, x: 1e11, y: 0, z: 0 });
    expect(t.take()).toHaveLength(0); // take() empties it
  });

  it('records a point once the velocity has turned by the threshold', () => {
    const sys = system(0);
    const t = new TrailSampler();
    t.configure('origin', null, 1);
    const parents = parentsOf(sys);
    t.sample(sys.s, 0, parents);
    t.take();
    moveTo(sys, 0.6 * TRAIL_MIN_TURN);
    t.sample(sys.s, 1, parents);
    expect(readTrailRecords(t.take()).filter((r) => r.id === sys.planet)).toHaveLength(0);
    moveTo(sys, 1.1 * TRAIL_MIN_TURN);
    t.sample(sys.s, 2, parents);
    expect(readTrailRecords(t.take()).filter((r) => r.id === sys.planet)).toHaveLength(1);
  });

  it('records a body that does not turn every TRAIL_MAX_GAP_STEPS steps', () => {
    const s = new BodyState();
    const id = s.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
    const t = new TrailSampler();
    t.configure('origin', null, 1);
    const parents = new Map([[id, null]]);
    let n = 0;
    for (let k = 0; k <= 2 * TRAIL_MAX_GAP_STEPS; k++) {
      s.x[0] = k;
      t.sample(s, k, parents);
      n += readTrailRecords(t.take()).length;
      if (k % 32 === 31) t.endTick();
    }
    expect(n).toBe(3); // the first, then one per gap
  });

  it('is relative to the Hill parent in parent mode, and skips the root', () => {
    const sys = system(0.3);
    const i = sys.s.indexOf(sys.star);
    sys.s.x[i] = 5e9; // the star is off the origin
    const t = new TrailSampler();
    t.configure('parent', null, 1);
    t.sample(sys.s, 0, parentsOf(sys));
    const recs = readTrailRecords(t.take());
    expect(recs).toHaveLength(1);
    expect(recs[0].refId).toBe(sys.star);
    expect(recs[0].x).toBeCloseTo(1e11 * Math.cos(0.3) - 5e9, -1);
  });

  it('is relative to the focus in focus mode, without a trail for the focus itself', () => {
    const sys = system(0);
    const t = new TrailSampler();
    t.configure('focus', sys.planet, 1);
    t.sample(sys.s, 0, parentsOf(sys));
    const recs = readTrailRecords(t.take());
    expect(recs.map((r) => [r.id, r.refId])).toEqual([[sys.star, sys.planet]]);
    expect(recs[0].x).toBeCloseTo(-1e11, -1);
  });

  it('records nothing when off, nor for debris and excluded bodies', () => {
    const sys = system(0);
    sys.s.add({ x: 1, y: 2, z: 3, vx: 0, vy: 0, vz: 0, mass: 0, radius: 1, kind: Kind.Test });
    const off = new TrailSampler();
    off.configure('off', null, 1);
    off.sample(sys.s, 0, parentsOf(sys));
    expect(off.take()).toHaveLength(0);
    const t = new TrailSampler({ exclude: (id) => id === sys.star });
    t.configure('origin', null, 1);
    t.sample(sys.s, 0, parentsOf(sys));
    expect(readTrailRecords(t.take()).map((r) => r.id)).toEqual([sys.planet]);
  });

  it('starts a body over when its parent changes', () => {
    const sys = system(0);
    const third = sys.s.add({ x: 2e11, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1e30, radius: 1e8 });
    const t = new TrailSampler({ exclude: (id) => id !== sys.planet });
    t.configure('parent', null, 1);
    t.sample(sys.s, 0, parentsOf(sys));
    t.take();
    t.sample(sys.s, 1, new Map([[sys.star, null], [third, sys.star], [sys.planet, third]]));
    const recs = readTrailRecords(t.take());
    expect(recs).toHaveLength(1);
    expect(recs[0].refId).toBe(third);
  });

  it('keeps at most TRAIL_TICK_CAP points per body per tick and widens the threshold after a full tick', () => {
    const sys = system(0);
    const t = new TrailSampler({ exclude: (id) => id === sys.star });
    t.configure('origin', null, 1);
    const parents = parentsOf(sys);
    // Two full turns in one tick, in steps of 1.2 × the minimum turn: ~600 steps that each turn enough.
    const steps = Math.ceil((4 * Math.PI) / (1.2 * TRAIL_MIN_TURN));
    for (let k = 0; k < steps; k++) {
      moveTo(sys, k * 1.2 * TRAIL_MIN_TURN);
      t.sample(sys.s, k, parents);
    }
    t.endTick();
    expect(t.take().length / TRAIL_RECORD).toBe(TRAIL_TICK_CAP);
    // The next tick does the same: the threshold has grown, so the points spread over both turns.
    for (let k = 0; k < steps; k++) {
      moveTo(sys, k * 1.2 * TRAIL_MIN_TURN);
      t.sample(sys.s, steps + k, parents);
    }
    t.endTick();
    const n = t.take().length / TRAIL_RECORD;
    expect(n).toBeLessThan(TRAIL_TICK_CAP);
    expect(n).toBeGreaterThan(TRAIL_TICK_CAP / 4);
  });

  it('configure() and reset() forget the tracks and the records', () => {
    const sys = system(0);
    const t = new TrailSampler();
    t.configure('origin', null, 1);
    t.sample(sys.s, 0, parentsOf(sys));
    t.reset();
    expect(t.take()).toHaveLength(0);
    t.sample(sys.s, 1, parentsOf(sys));
    expect(readTrailRecords(t.take())).toHaveLength(2); // first points again
    t.configure('origin', null, 2);
    expect(t.epoch).toBe(2);
  });

  it('ties the per-tick cap to the trail capacity: one tick fills at most a quarter of the ring', () => {
    expect(TRAIL_TICK_CAP).toBe(TRAIL_CAPACITY / 4);
  });

  it('forgets the tracks of bodies not seen during a tick, but keeps them over a tick without steps', () => {
    const sys = system(0);
    const t = new TrailSampler();
    t.configure('origin', null, 1);
    t.sample(sys.s, 0, parentsOf(sys));
    t.endTick();
    expect(t.trackCount).toBe(2);
    // Paused: a tick without a step keeps every track.
    t.endTick();
    expect(t.trackCount).toBe(2);
    sys.s.removeById(sys.planet);
    t.sample(sys.s, 1, new Map([[sys.star, null]]));
    t.endTick();
    expect(t.trackCount).toBe(1);
  });
});
