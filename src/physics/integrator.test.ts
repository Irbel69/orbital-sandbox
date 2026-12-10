import { describe, expect, it } from 'vitest';
import { AU, G } from './constants';
import { linearMomentum, totalEnergy } from './diagnostics';
import { computeAccelerations } from './gravity';
import { kdk, yoshida4 } from './integrator';
import { BodyState, Kind } from './state';
import { M_EARTH, M_MOON, M_SUN, relativeAngle, twoBody } from './testUtils';

describe('integrators', () => {
  it('move a free body in a straight line', () => {
    for (const step of [kdk, yoshida4]) {
      const s = new BodyState();
      s.add({ x: 0, y: 0, z: 0, vx: 10, vy: -2, vz: 1, mass: 1, radius: 1 });
      step(s, 5);
      expect(s.x[0]).toBeCloseTo(50, 9);
      expect(s.y[0]).toBeCloseTo(-10, 9);
      expect(s.z[0]).toBeCloseTo(5, 9);
    }
  });

  it('yoshida4 keeps a circular orbit in phase for 100 orbits at dt = T/200', () => {
    const { state, period } = twoBody(M_SUN, M_EARTH, AU, 0);
    const dt = period / 200;
    for (let k = 0; k < 100 * 200; k++) yoshida4(state, dt);
    // Measured at 5.7e-4 rad, which is a relative period error of about 9e-7.
    expect(Math.abs(relativeAngle(state))).toBeLessThan(1e-3);
    const r = Math.hypot(state.x[1] - state.x[0], state.y[1] - state.y[0]);
    expect(Math.abs(r / AU - 1)).toBeLessThan(1e-6);
  });

  it('yoshida4 bounds energy drift below 1e-8 over 1000 eccentric orbits', () => {
    const { state, period } = twoBody(M_SUN, M_EARTH, AU, 0.3);
    const dt = period / 200;
    const e0 = totalEnergy(state);
    let maxDrift = 0;
    for (let orbit = 0; orbit < 1000; orbit++) {
      for (let k = 0; k < 200; k++) yoshida4(state, dt);
      maxDrift = Math.max(maxDrift, Math.abs((totalEnergy(state) - e0) / e0));
    }
    // Measured at 4e-11.
    expect(maxDrift).toBeLessThan(1e-8);
  });

  it('yoshida4 is far more accurate than kdk at the same dt', () => {
    const phaseError = (step: typeof kdk) => {
      const { state, period } = twoBody(M_SUN, M_EARTH, AU, 0.3);
      const dt = period / 100;
      for (let k = 0; k < 10 * 100; k++) step(state, dt);
      return Math.abs(relativeAngle(state));
    };
    expect(phaseError(yoshida4)).toBeLessThan(phaseError(kdk) / 10);
  });

  it('kdk recomputes cached accelerations computed with a different softening', () => {
    const eps = 1e7;
    const make = () => {
      const s = new BodyState();
      s.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1e24, radius: 1 });
      s.add({ x: 1e7, y: 0, z: 0, vx: 0, vy: 2e3, vz: 0, mass: 1, radius: 1 });
      return s;
    };
    const cached = make();
    computeAccelerations(cached, 0);
    kdk(cached, 60, eps);
    const fresh = make();
    kdk(fresh, 60, eps);
    for (const f of ['x', 'y', 'vx', 'vy'] as const) expect(cached[f][1]).toBe(fresh[f][1]);
  });

  it('yoshida4 conserves momentum and energy for Sun–Earth–Moon plus a test particle', () => {
    const s = new BodyState();
    const vEarth = Math.sqrt((G * M_SUN) / AU);
    const dMoon = 3.844e8;
    const vMoon = Math.sqrt((G * M_EARTH) / dMoon);
    // The test particle sits at index 0, below the massive bodies.
    s.add({ x: 1.5 * AU, y: 0, z: 0, vx: 0, vy: 2.4e4, vz: 0, mass: 0, radius: 1, kind: Kind.Test });
    s.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: M_SUN, radius: 1 });
    s.add({ x: AU, y: 0, z: 0, vx: 0, vy: vEarth, vz: 0, mass: M_EARTH, radius: 1 });
    s.add({ x: AU + dMoon, y: 0, z: 0, vx: 0, vy: vEarth + vMoon, vz: 0, mass: M_MOON, radius: 1 });
    const p0 = linearMomentum(s);
    const e0 = totalEnergy(s);
    const v0 = [s.vx[0], s.vy[0]];
    const dt = 3600;
    for (let k = 0; k < 30 * 24; k++) yoshida4(s, dt);
    const p = linearMomentum(s);
    const dp = Math.hypot(p[0] - p0[0], p[1] - p0[1], p[2] - p0[2]) / (M_EARTH * 3e4);
    const drift = Math.abs((totalEnergy(s) - e0) / e0);
    // Measured at 1.8e-15 (momentum) and 2.2e-16 (energy): round-off level.
    expect(dp).toBeLessThan(1e-13);
    expect(drift).toBeLessThan(1e-14);
    // About 0.28 rad around the Sun at 24 km/s turns the velocity by roughly 6.7 km/s.
    expect(Math.hypot(s.vx[0] - v0[0], s.vy[0] - v0[1])).toBeGreaterThan(1e3);
  });
});

describe('position lock', () => {
  it('keeps a locked body in place at rest while it still attracts the others', () => {
    const s = new BodyState();
    const sun = s.add({ x: 0, y: 0, z: 0, vx: 5, vy: 0, vz: 0, mass: M_SUN, radius: 7e8, locked: true });
    const vc = Math.sqrt((G * M_SUN) / AU);
    s.add({ x: AU, y: 0, z: 0, vx: 0, vy: vc, vz: 0, mass: M_EARTH, radius: 6.4e6 });
    expect(s.vx[0]).toBe(0); // locking zeroes the velocity
    const T = 2 * Math.PI * Math.sqrt(AU ** 3 / (G * M_SUN));
    const dt = T / 400;
    for (let k = 0; k < 200; k++) yoshida4(s, dt);
    expect([s.x[0], s.y[0], s.z[0], s.vx[0], s.vy[0], s.vz[0]]).toEqual([0, 0, 0, 0, 0, 0]);
    // Half an orbit around the fixed Sun: on the far side, still at 1 AU (the Sun did pull it round). The
    // radius is off by 6.3e-8 (measured: Yoshida-4 at T/400), hence 6 digits.
    expect(s.x[1] / AU).toBeCloseTo(-1, 6);
    expect(Math.hypot(s.x[1], s.y[1]) / AU).toBeCloseTo(1, 6);
    // Momentum is not conserved: the lock absorbs the Earth's change of momentum.
    expect(Math.abs(linearMomentum(s)[1] + M_EARTH * vc)).toBeLessThan(1e-6 * M_EARTH * vc);
    expect(s.indexOf(sun)).toBe(0);
  });

  it('conserves the energy of the others around a locked source', () => {
    // A fixed Sun is an external static potential: the planets' energy (kinetic + every pair's potential,
    // the locked body's kinetic term 0) is conserved by the symplectic integrator.
    const s = new BodyState();
    s.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: M_SUN, radius: 7e8, locked: true });
    const vc = Math.sqrt((G * M_SUN) / AU);
    s.add({ x: AU, y: 0, z: 0, vx: 0, vy: vc, vz: 0, mass: M_EARTH, radius: 6.4e6 });
    // A Mars-like body on an eccentric orbit (10% above circular speed), so the two also pull on each other.
    const r2 = 1.524 * AU, v2 = 1.1 * Math.sqrt((G * M_SUN) / r2);
    s.add({ x: 0, y: r2, z: 0, vx: -v2, vy: 0, vz: 0, mass: 6.4e23, radius: 3.4e6 });
    const T = 2 * Math.PI * Math.sqrt(AU ** 3 / (G * M_SUN));
    const e0 = totalEnergy(s);
    let worst = 0;
    for (let k = 0; k < 4000; k++) {
      yoshida4(s, T / 400);
      worst = Math.max(worst, Math.abs((totalEnergy(s) - e0) / e0));
    }
    expect([s.x[0], s.y[0], s.vx[0], s.vy[0]]).toEqual([0, 0, 0, 0]);
    // Measured: worst relative drift 4.7e-11 over 10 Earth orbits at T/400; 1e-9 leaves a 20x margin.
    expect(worst).toBeLessThan(1e-9);
  });

  it('setLocked zeroes the velocity, and the flag survives clone and removal of another body', () => {
    const s = new BodyState(1);
    const a = s.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1, radius: 1 });
    const b = s.add({ x: 1, y: 0, z: 0, vx: 3, vy: 4, vz: 0, mass: 1, radius: 1 });
    s.setLocked(b, true);
    expect([s.vx[1], s.vy[1]]).toEqual([0, 0]);
    s.removeById(a); // b moves into slot 0
    expect(s.locked[s.indexOf(b)]).toBe(1);
    expect(s.clone().locked[0]).toBe(1);
    s.setLocked(b, false);
    expect(s.locked[0]).toBe(0);
    expect(() => s.setLocked(99, true)).toThrow(RangeError);
  });
});
