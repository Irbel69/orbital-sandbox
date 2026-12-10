import { describe, expect, it } from 'vitest';
import { AU } from './constants';
import { TrajectoryStepper, predictTrajectory } from './predict';
import { BodyState, Kind, type BodyInit } from './state';
import { M_EARTH, M_SUN, twoBody } from './testUtils';

/** The Sun of a circular Sun–Earth pair (COM at rest), with the Earth as the body to predict. */
function sunAndEarth() {
  const { state: pair, period } = twoBody(M_SUN, M_EARTH, AU, 0);
  const state = new BodyState();
  const sun = state.add({
    x: pair.x[0], y: pair.y[0], z: pair.z[0], vx: pair.vx[0], vy: pair.vy[0], vz: pair.vz[0],
    mass: M_SUN, radius: 6.96e8,
  });
  const earth: BodyInit = {
    x: pair.x[1], y: pair.y[1], z: pair.z[1], vx: pair.vx[1], vy: pair.vy[1], vz: pair.vz[1],
    mass: M_EARTH, radius: 6.371e6,
  };
  return { state, sun, earth, period };
}

/** Every live value of the state, for exact comparisons. */
function dump(s: BodyState) {
  const n = s.count;
  const f = (a: Float64Array | Uint8Array | Uint32Array) => Array.from(a.subarray(0, n));
  return {
    count: n, id: f(s.id), kind: f(s.kind), x: f(s.x), y: f(s.y), z: f(s.z), vx: f(s.vx), vy: f(s.vy),
    vz: f(s.vz), ax: f(s.ax), ay: f(s.ay), az: f(s.az), mass: f(s.mass), radius: f(s.radius), born: f(s.born),
    accValid: s.accValid, accSoftening: s.accSoftening,
  };
}

describe('predictTrajectory', () => {
  it('closes a circular orbit after one period', () => {
    const { state, earth, period } = sunAndEarth();
    const steps = 200;
    const { points, impactId, impactIndex } = predictTrajectory(state, earth, { dt: period / steps, steps, sampleEvery: 2 });
    expect(impactId).toBeNull();
    expect(impactIndex).toBe(-1);
    // The start, then one sample every 2 steps.
    expect(points.length).toBe(3 * (1 + steps / 2));
    expect([points[0], points[1], points[2]]).toEqual([earth.x, earth.y, earth.z]);
    const n = points.length;
    const gap = Math.hypot(points[n - 3] - earth.x, points[n - 2] - earth.y, points[n - 1] - earth.z);
    // Measured at 5.7e-6 of the orbit radius: the Yoshida-4 phase error at T/200 (5.7e-6 rad per orbit,
    // as in integrator.test.ts). 1e-4 keeps a 17× margin and is tighter than the plan's 1e-3.
    expect(gap / Math.hypot(earth.x, earth.y)).toBeLessThan(1e-4);
    // Half a period later it is on the far side.
    const h = 3 * (steps / 4);
    expect(points[h] / earth.x).toBeCloseTo(-1, 5);
  });

  it('tracks another body at the same samples, so the path can be drawn in its co-moving frame', () => {
    // The same circular orbit around a Sun that moves at 30 km/s (both bodies boosted): in the world
    // frame the path is a long helix-like smear; relative to the tracked Sun it stays on the circle.
    const { state, sun, earth, period } = sunAndEarth();
    const boost = 3e4;
    state.vx[0] += boost;
    const moving = { ...earth, vx: earth.vx + boost };
    const steps = 200;
    const { points, tracked } = predictTrajectory(state, moving, { dt: period / steps, steps, sampleEvery: 2, trackId: sun });
    expect(tracked).not.toBeNull();
    expect(tracked!.length).toBe(points.length);
    expect(Array.from(tracked!.subarray(0, 3))).toEqual([state.x[0], state.y[0], state.z[0]]);
    let maxDev = 0;
    for (let k = 0; k < points.length; k += 3) {
      const r = Math.hypot(points[k] - tracked![k], points[k + 1] - tracked![k + 1], points[k + 2] - tracked![k + 2]);
      maxDev = Math.max(maxDev, Math.abs(r / AU - 1));
    }
    // Measured at 1.0035e-6, the same as without the boost to 8 digits (Galilean invariance): the
    // Yoshida-4 radial wobble at T/200. 2e-6 keeps a 2× margin; a frame bug would be of order 1.
    expect(maxDev).toBeLessThan(2e-6);
    // The world-frame path moved by about boost × period: nowhere near a circle.
    const last = points.length - 3;
    expect(Math.hypot(points[last] - points[0], points[last + 1] - points[1])).toBeGreaterThan(0.9 * boost * period);
  });

  it('tracks nothing without trackId, or for an id that is not there', () => {
    const { state, earth, period } = sunAndEarth();
    const opts = { dt: period / 10, steps: 10, sampleEvery: 1 };
    expect(predictTrajectory(state, earth, opts).tracked).toBeNull();
    expect(predictTrajectory(state, earth, { ...opts, trackId: 999 }).tracked).toBeNull();
  });

  it('stops at an impact and reports the body it hits', () => {
    const s = new BodyState();
    const earth = s.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: M_EARTH, radius: 6.371e6 });
    // 10 km/s straight at Earth from 1e8 m, speeding up to ~15 km/s: contact during steps 140–149 at
    // dt = 60, so after the 15 samples at steps 0, 10, …, 140.
    const rock: BodyInit = { x: 1e8, y: 0, z: 0, vx: -1e4, vy: 0, vz: 0, mass: 1e15, radius: 1e3 };
    const steps = 2000;
    const { points, impactId, impactIndex } = predictTrajectory(s, rock, { dt: 60, steps, sampleEvery: 10 });
    expect(impactId).toBe(earth);
    // The impact point is the last point, on the surface.
    expect(impactIndex).toBe(points.length / 3 - 1);
    expect(points.length / 3).toBeLessThan(1 + steps / 10);
    const r = Math.hypot(points[3 * impactIndex], points[3 * impactIndex + 1], points[3 * impactIndex + 2]);
    expect(r / (6.371e6 + 1e3)).toBeCloseTo(1, 6);
    // Samples before it are every 10 steps of 60 s, falling towards Earth.
    expect(impactIndex).toBe(15);
    for (let k = 1; k <= impactIndex; k++) expect(points[3 * k]).toBeLessThan(points[3 * (k - 1)]);
  });

  it('reports an immediate impact for a body placed inside another', () => {
    const s = new BodyState();
    const earth = s.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: M_EARTH, radius: 6.371e6 });
    const inside: BodyInit = { x: 1e6, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1e15, radius: 1e3 };
    const { points, impactId, impactIndex } = predictTrajectory(s, inside, { dt: 60, steps: 100, sampleEvery: 1 });
    expect(impactId).toBe(earth);
    expect(impactIndex).toBe(1);
    expect(Array.from(points)).toEqual([1e6, 0, 0, 1e6, 0, 0]);
  });

  it('ignores debris: it neither attracts nor stops the prediction', () => {
    const { state, earth, period } = sunAndEarth();
    const opts = { dt: period / 200, steps: 50, sampleEvery: 5 };
    const clean = predictTrajectory(state, earth, opts);
    // A cloud of large test particles right on the path.
    for (let k = 0; k < 20; k++) {
      state.add({ x: earth.x, y: 1e9 * k, z: 0, vx: 0, vy: 0, vz: 0, mass: 0, radius: 1e9, kind: Kind.Test });
    }
    const dirty = predictTrajectory(state, earth, opts);
    expect(dirty.impactId).toBeNull();
    expect(Array.from(dirty.points)).toEqual(Array.from(clean.points));
  });

  it('never modifies the input state', () => {
    const { state, earth, period } = sunAndEarth();
    state.add({ x: 2 * AU, y: 0, z: 0, vx: 0, vy: 2e4, vz: 0, mass: 0, radius: 1, kind: Kind.Test });
    state.add({ x: 0, y: 5 * AU, z: 0, vx: -1.3e4, vy: 0, vz: 0, mass: 1.9e27, radius: 7e7 });
    const before = dump(state);
    predictTrajectory(state, earth, { dt: period / 200, steps: 300, sampleEvery: 3 });
    expect(dump(state)).toEqual(before);
    // The next body added still gets the id it would have had.
    const probe = state.clone().add(earth);
    const fresh = new BodyState();
    for (let k = 0; k < before.count; k++) fresh.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1, radius: 1 });
    expect(probe).toBe(fresh.add(earth));
  });

  it('rejects invalid options', () => {
    const { state, earth } = sunAndEarth();
    for (const opts of [
      { dt: 0, steps: 10, sampleEvery: 1 },
      { dt: NaN, steps: 10, sampleEvery: 1 },
      { dt: 60, steps: -1, sampleEvery: 1 },
      { dt: 60, steps: 1.5, sampleEvery: 1 },
      { dt: 60, steps: 10, sampleEvery: 0 },
    ]) {
      expect(() => predictTrajectory(state, earth, opts)).toThrow(RangeError);
    }
  });

  it('gives the same result in slices (TrajectoryStepper), with or without an impact', () => {
    const { state, earth, period } = sunAndEarth();
    const opts = { dt: period / 200, steps: 403, sampleEvery: 4 };
    const whole = predictTrajectory(state, earth, opts);
    const stepper = new TrajectoryStepper(state, earth, opts);
    let slices = 0;
    while (!stepper.advance(37)) slices++;
    expect(slices).toBe(10);
    expect(stepper.stepsDone).toBe(403);
    expect(stepper.result()).toEqual(whole);
    // Straight into the Sun: stops at the contact in a slice, like the whole prediction.
    const fall = { ...earth, vx: 0, vy: 0, vz: 0 };
    const hitWhole = predictTrajectory(state, fall, opts);
    expect(hitWhole.impactId).not.toBeNull();
    const hit = new TrajectoryStepper(state, fall, opts);
    while (!hit.done) hit.advance(5);
    expect(hit.result()).toEqual(hitWhole);
  });
});
