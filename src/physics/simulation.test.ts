import { describe, expect, it } from 'vitest';
import { AU } from './constants';
import { DEFAULT_DEBRIS, type DebrisOptions } from './debris';
import { Simulation } from './simulation';
import { Kind } from './state';
import { M_EARTH, M_SUN, twoBody } from './testUtils';

/** Earth-sized and Moon-sized bodies on a head-on course; they touch after about 500 s. */
function impact(seed = 7, debris: DebrisOptions | null = DEFAULT_DEBRIS) {
  const sim = new Simulation({ dt: 60, seed, debris });
  sim.state.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 6e24, radius: 6.4e6 });
  sim.state.add({ x: 2e7, y: 0, z: 0, vx: -2e4, vy: 0, vz: 0, mass: 7e22, radius: 1.7e6 });
  return sim;
}

/** Every live value of the state, for bit-for-bit comparisons. */
function dump(sim: Simulation) {
  const s = sim.state, n = s.count;
  const f = (a: Float64Array | Uint8Array | Uint32Array) => Array.from(a.subarray(0, n));
  return {
    time: sim.time, count: n, id: f(s.id), kind: f(s.kind), x: f(s.x), y: f(s.y), z: f(s.z),
    vx: f(s.vx), vy: f(s.vy), vz: f(s.vz), mass: f(s.mass), radius: f(s.radius), born: f(s.born),
  };
}

const countKind = (sim: Simulation, kind: Kind) => {
  let n = 0;
  for (let i = 0; i < sim.state.count; i++) if (sim.state.kind[i] === kind) n++;
  return n;
};

describe('Simulation', () => {
  it('advances in whole steps and carries the remainder', () => {
    const sim = new Simulation({ dt: 10 });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
    expect(sim.advance(25)).toBe(2);
    expect(sim.time).toBe(20);
    expect(sim.advance(5)).toBe(1);
    expect(sim.time).toBe(30);
  });

  it('counts steps exactly despite rounding (dt = 0.1, advance 0.3 takes 3 steps)', () => {
    const sim = new Simulation({ dt: 0.1 });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
    expect(sim.advance(0.3)).toBe(3);
    expect(sim.time).toBeCloseTo(0.3, 15);
  });

  it('takes exactly one step per frame, and whole steps over many frames', () => {
    const a = new Simulation({ dt: 1 / 60 });
    a.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
    let steps = 0;
    for (let f = 0; f < 600; f++) steps += a.advance(1 / 60);
    expect(steps).toBe(600);
    expect(a.steps).toBe(600);
    expect(a.time).toBeCloseTo(10, 12);

    const b = new Simulation({ dt: 0.1 });
    b.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
    steps = 0;
    for (let f = 0; f < 600; f++) steps += b.advance(1 / 60);
    expect(steps).toBe(100);
    expect(b.time).toBeCloseTo(10, 12);
  });

  it('computes time from the step count, not by summing dt', () => {
    const sim = new Simulation({ dt: 0.1 });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
    for (let k = 0; k < 1000; k++) sim.step();
    expect(sim.time).toBe(100);
  });

  it('keeps time continuous when dt changes', () => {
    const sim = new Simulation({ dt: 10 });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
    expect(sim.advance(25)).toBe(2);
    sim.dt = 5;
    expect(sim.time).toBe(20);
    expect(sim.advance(10)).toBe(3);
    expect(sim.time).toBe(35);
  });

  it('setTime moves the clock to t and advance continues from there', () => {
    const sim = new Simulation({ dt: 10 });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
    sim.advance(25); // two steps and a 5 s remainder
    const t0 = 7.3e8;
    sim.setTime(t0);
    expect(sim.time).toBe(t0);
    // The remainder is discarded: the clock starts fresh at t0.
    expect(sim.advance(5)).toBe(0);
    expect(sim.advance(15)).toBe(2);
    expect(sim.time).toBe(t0 + 20);
    sim.dt = 5;
    expect(sim.advance(10)).toBe(2);
    expect(sim.time).toBe(t0 + 30);
  });

  it('setTime counts time from t by steps, not by summing dt', () => {
    const sim = new Simulation({ dt: 0.1 });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
    sim.setTime(-50);
    for (let k = 0; k < 1000; k++) sim.step();
    expect(sim.time).toBe(50);
  });

  it('setTime rejects a non-finite time and changes nothing', () => {
    const sim = new Simulation({ dt: 10 });
    sim.setTime(100);
    for (const t of [NaN, Infinity, -Infinity]) expect(() => sim.setTime(t)).toThrow(RangeError);
    expect(sim.time).toBe(100);
  });

  it('a snapshot keeps a time set by setTime through restore', () => {
    const { state, period } = twoBody(M_SUN, M_EARTH, AU, 0.2);
    const sim = new Simulation({ dt: period / 200 });
    sim.state = state;
    sim.setTime(1.5e9);
    sim.advance(period / 10);
    const snap = sim.snapshot();
    const t = sim.time;
    expect(snap.time).toBe(t);
    sim.advance(period / 2);
    const first = [sim.state.x[1], sim.time];
    sim.restore(snap);
    expect(sim.time).toBe(t);
    sim.advance(period / 2);
    expect([sim.state.x[1], sim.time]).toEqual(first);
  });

  it('clock() is the snapshot without the state', () => {
    const sim = new Simulation({ dt: 10, seed: 3 });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
    sim.setTime(1e6);
    sim.advance(25);
    sim.dt = 4;
    sim.advance(9);
    const { state, ...clock } = sim.snapshot();
    expect(state.count).toBe(1);
    expect(sim.clock()).toEqual(clock);
  });

  it('rejects a step that is not positive and finite', () => {
    for (const dt of [0, -1, NaN, Infinity]) expect(() => new Simulation({ dt })).toThrow(RangeError);
    const sim = new Simulation({ dt: 10 });
    sim.dt = 0;
    expect(() => sim.advance(1)).toThrow(RangeError);
    expect(() => sim.step()).toThrow(RangeError);
  });

  it('rejects advancing by a negative or non-finite amount, leaving the remainder intact', () => {
    const sim = new Simulation({ dt: 10 });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
    sim.advance(5);
    for (const t of [-1, NaN, Infinity]) expect(() => sim.advance(t)).toThrow(RangeError);
    expect(sim.advance(5)).toBe(1);
    expect(sim.time).toBe(10);
  });

  it('restoring a snapshot replays bit-for-bit', () => {
    const { state, period } = twoBody(M_SUN, M_EARTH, AU, 0.2);
    const sim = new Simulation({ dt: period / 200 });
    sim.state = state;
    sim.advance(period / 10);
    const snap = sim.snapshot();
    const x0 = snap.state.x[1];
    sim.advance(period / 2);
    const first = [sim.state.x[1], sim.state.y[1], sim.time];
    expect(snap.state.x[1]).toBe(x0);
    sim.restore(snap);
    sim.advance(period / 2);
    expect([sim.state.x[1], sim.state.y[1], sim.time]).toEqual(first);
  });

  it('merges a head-on impact, records the event and spawns debris', () => {
    const sim = new Simulation({ dt: 60, seed: 7 });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 6e24, radius: 6.4e6 });
    sim.state.add({ x: 2e7, y: 0, z: 0, vx: -2e4, vy: 0, vz: 0, mass: 7e22, radius: 1.7e6 });
    sim.advance(3600);
    const events = sim.drainEvents();
    expect(events).toHaveLength(1);
    expect(sim.drainEvents()).toHaveLength(0);
    let massive = 0, debris = 0;
    for (let i = 0; i < sim.state.count; i++) {
      if (sim.state.kind[i] === Kind.Massive) massive++;
      else debris++;
    }
    expect(massive).toBe(1);
    expect(debris).toBeGreaterThan(0);
  });

  it('chained merges in one step spawn debris for every event, from the final survivor', () => {
    // A absorbs B, then C absorbs A, all within the first step. Both events must name C, which is the
    // only one left, so spawnDebris finds it for both.
    const debris = { ...DEFAULT_DEBRIS, energyThreshold: 1 };
    const sim = new Simulation({ dt: 1, seed: 5, debris });
    const s = sim.state;
    const b = s.add({ x: -2e6, y: 0, z: 0, vx: 3e3, vy: 0, vz: 0, mass: 1e20, radius: 1.5e6 });
    const a = s.add({ x: 0, y: 0, z: 0, vx: 0, vy: -2e3, vz: 0, mass: 1e22, radius: 1e6 });
    const c = s.add({ x: 3e6, y: 0, z: 0, vx: 0, vy: 0, vz: 1e3, mass: 1e24, radius: 2.5e6 });
    sim.step();
    const events = sim.drainEvents();
    expect(events.map((e) => [e.survivorId, e.absorbedId])).toEqual([
      [c, b],
      [c, a],
    ]);
    expect(countKind(sim, Kind.Massive)).toBe(1);
    expect(sim.state.id[0]).toBe(c);
    // Each event spawns 64·(1 + log10(E / 1 J)) particles; their sum proves both spawned.
    const wanted = events.reduce((n, e) => n + Math.floor(64 * (1 + Math.log10(e.impactEnergy))), 0);
    expect(countKind(sim, Kind.Test)).toBe(wanted);
    expect(events.every((e) => e.impactEnergy > 1)).toBe(true);
  });

  it('can run with collisions disabled', () => {
    const sim = new Simulation({ dt: 60, collisions: false });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 6e24, radius: 6.4e6 });
    sim.state.add({ x: 1e6, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1, radius: 1 });
    sim.step();
    expect(sim.state.count).toBe(2);
  });

  it('restoring discards undrained events', () => {
    const sim = impact();
    const snap = sim.snapshot();
    sim.advance(3600);
    sim.restore(snap);
    expect(sim.drainEvents()).toHaveLength(0);
  });

  it('restoring a snapshot replays debris bit-for-bit (the RNG is rewound)', () => {
    const sim = impact();
    sim.advance(120);
    const snap = sim.snapshot();
    sim.advance(3480);
    const first = dump(sim);
    expect(countKind(sim, Kind.Test)).toBeGreaterThan(0);
    sim.restore(snap);
    sim.advance(3480);
    expect(dump(sim)).toEqual(first);
  });

  it('two simulations with the same seed and scenario end in identical states', () => {
    const a = impact(3), b = impact(3);
    a.advance(3600);
    b.advance(3600);
    expect(countKind(a, Kind.Test)).toBeGreaterThan(0);
    expect(dump(b)).toEqual(dump(a));
  });

  it('conserves the momentum of the massive bodies across a step that merges and spawns debris', () => {
    // A third body keeps gravity at work during the merge step, and the impactor comes in obliquely.
    const sim = impact();
    sim.state.vy[1] = 3e3;
    sim.state.add({ x: 3e8, y: 4e8, z: 1e8, vx: 500, vy: -800, vz: 100, mass: 2e24, radius: 3e6 });
    const momentum = () => {
      const s = sim.state;
      let px = 0, py = 0, pz = 0, scale = 0;
      for (let i = 0; i < s.count; i++) {
        if (s.kind[i] !== Kind.Massive) continue;
        px += s.mass[i] * s.vx[i];
        py += s.mass[i] * s.vy[i];
        pz += s.mass[i] * s.vz[i];
        scale += s.mass[i] * Math.hypot(s.vx[i], s.vy[i], s.vz[i]);
      }
      return { p: [px, py, pz], scale };
    };
    let before = momentum();
    for (let k = 0; k < 100; k++) {
      before = momentum();
      sim.step();
      if (sim.drainEvents().length > 0) break;
    }
    expect(countKind(sim, Kind.Massive)).toBe(2);
    expect(countKind(sim, Kind.Test)).toBeGreaterThan(0);
    const after = momentum();
    const dp = Math.hypot(...after.p.map((v, c) => v - before.p[c]));
    // Measured at 7.9e-17 (rounding only): the merge conserves momentum, debris is massless.
    expect(dp / before.scale).toBeLessThan(8e-16);
  });

  it('expires debris through step() once it outlives its lifetime', () => {
    const sim = impact(7, { ...DEFAULT_DEBRIS, lifetime: 600 });
    while (sim.drainEvents().length === 0) sim.step();
    expect(countKind(sim, Kind.Test)).toBeGreaterThan(0);
    sim.advance(600 + 2 * sim.dt);
    expect(countKind(sim, Kind.Test)).toBe(0);
    expect(countKind(sim, Kind.Massive)).toBe(1);
  });
});
