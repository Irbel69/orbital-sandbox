import { describe, expect, it } from 'vitest';
import { AU } from './constants';
import { totalEnergy } from './diagnostics';
import { kdk, yoshida4 } from './integrator';
import { BodyState } from './state';
import { M_EARTH, M_SUN, relativeAngle, twoBody } from './testUtils';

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
});
