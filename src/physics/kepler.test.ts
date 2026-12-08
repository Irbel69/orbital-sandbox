import { describe, expect, it } from 'vitest';
import { elementsToState, solveKepler, stateToElements } from './kepler';

const MU = 1.32712440041e20;
const angleDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

describe('kepler', () => {
  it('solveKepler satisfies E - e·sinE = M', () => {
    for (const e of [0, 0.1, 0.5, 0.9, 0.99]) {
      for (const M of [-3, -1, 0, 0.5, 2, 3.1, 10]) {
        const E = solveKepler(M, e);
        expect(angleDiff(E - e * Math.sin(E), M)).toBeLessThan(1e-12);
      }
    }
  });

  it('solveKepler converges for e just below 1 and a tiny mean anomaly', () => {
    const e = 1 - 1e-9, M = 1e-9;
    const E = solveKepler(M, e);
    expect(Math.abs(E - e * Math.sin(E) - M)).toBeLessThan(1e-12);
  });

  it('circular orbit has |r| = a and |v| = sqrt(mu/a)', () => {
    const a = 1e11;
    const s = elementsToState({ a, e: 0, i: 0.2, node: 1, argPeri: 0, meanAnomaly: 0.7 }, MU);
    expect(Math.hypot(s.x, s.y, s.z) / a).toBeCloseTo(1, 12);
    expect(Math.hypot(s.vx, s.vy, s.vz) / Math.sqrt(MU / a)).toBeCloseTo(1, 12);
  });

  it('round-trips a generic elliptic orbit', () => {
    const el = { a: 1.5e11, e: 0.3, i: 0.4, node: 1.0, argPeri: 2.0, meanAnomaly: 0.5 };
    const s = elementsToState(el, MU);
    const back = stateToElements(s.x, s.y, s.z, s.vx, s.vy, s.vz, MU);
    expect(back.a / el.a).toBeCloseTo(1, 10);
    expect(back.e).toBeCloseTo(el.e, 10);
    expect(back.i).toBeCloseTo(el.i, 10);
    expect(angleDiff(back.node, el.node)).toBeLessThan(1e-9);
    expect(angleDiff(back.argPeri, el.argPeri)).toBeLessThan(1e-9);
    expect(angleDiff(back.meanAnomaly, el.meanAnomaly)).toBeLessThan(1e-9);
    expect(back.period).toBeCloseTo(2 * Math.PI * Math.sqrt(el.a ** 3 / MU), 0);
  });

  it('round-trips a retrograde inclined orbit', () => {
    const el = { a: 2e11, e: 0.2, i: 2.5, node: 4.0, argPeri: 5.5, meanAnomaly: 3.0 };
    const s = elementsToState(el, MU);
    const back = stateToElements(s.x, s.y, s.z, s.vx, s.vy, s.vz, MU);
    expect(back.a / el.a).toBeCloseTo(1, 10);
    expect(back.e).toBeCloseTo(el.e, 10);
    expect(back.i).toBeCloseTo(el.i, 10);
    expect(angleDiff(back.node, el.node)).toBeLessThan(1e-9);
    expect(angleDiff(back.argPeri, el.argPeri)).toBeLessThan(1e-9);
    expect(angleDiff(back.meanAnomaly, el.meanAnomaly)).toBeLessThan(1e-9);
  });

  it('reports hyperbolic orbits with a < 0, e > 1 and infinite period', () => {
    const r = 1e11;
    const vEscape = Math.sqrt((2 * MU) / r);
    const el = stateToElements(r, 0, 0, 0, 1.5 * vEscape, 0, MU);
    expect(el.a).toBeLessThan(0);
    expect(el.e).toBeGreaterThan(1);
    expect(el.period).toBe(Infinity);
  });

  it('handles equatorial circular orbits without NaN', () => {
    const el = stateToElements(1e11, 0, 0, 0, Math.sqrt(MU / 1e11), 0, MU);
    for (const v of Object.values(el)) expect(Number.isNaN(v)).toBe(false);
    expect(el.i).toBeCloseTo(0, 12);
  });

  it('handles radial (zero angular momentum) states without NaN in the geometry', () => {
    // A body released at rest falls straight in: h = 0, e = 1, the plane is undefined.
    const el = stateToElements(1e11, 2e10, 3e10, 0, 0, 0, MU);
    for (const k of ['a', 'e', 'i', 'node', 'argPeri', 'trueAnomaly', 'period'] as const) {
      expect(Number.isNaN(el[k])).toBe(false);
    }
    expect(el.e).toBeCloseTo(1, 12);
    expect(el.a).toBeCloseTo(Math.hypot(1e11, 2e10, 3e10) / 2, 0);
  });
});
