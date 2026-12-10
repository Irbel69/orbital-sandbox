import { describe, expect, it } from 'vitest';
import { AU } from '../physics/constants';
import {
  HYPERBOLA_EXTENT, M_SUN, ORBIT_ALPHA, ORBIT_CHANGE_EMA, ORBIT_CHANGE_HALF, ORBIT_MIN_ALPHA, ORBIT_POINTS, gridStep,
  habitableZone, hasHabitableZone, luminosity, orbitAlpha, orbitChange, orbitPoints, smoothChange, trueAnomalyOf,
} from './overlays';
import type { OrbitShape } from '../sim/orbits';

const norm = (a: Float64Array, k: number) => Math.hypot(a[3 * k], a[3 * k + 1], a[3 * k + 2]);

describe('gridStep', () => {
  it('is a 1-2-5 step of about a quarter of the camera distance', () => {
    expect(gridStep(4)).toBe(1);
    expect(gridStep(5)).toBe(2);
    expect(gridStep(8)).toBe(2);
    expect(gridStep(10)).toBe(5);
    expect(gridStep(20)).toBe(5);
    expect(gridStep(21)).toBe(10);
    expect(gridStep(4 * AU)).toBe(2e11);
    for (const d of [1e3, 3.7e7, 1.5e11, 9e15]) {
      const s = gridStep(d);
      expect(s).toBeGreaterThanOrEqual(d / 4 * (1 - 1e-12));
      expect(s).toBeLessThan(d / 4 * 2.5 + 1e-9 * d);
    }
  });
});

describe('habitable zone', () => {
  it('uses L = M^3.5 and 0.95–1.67 AU × √L', () => {
    expect(hasHabitableZone(M_SUN)).toBe(true);
    expect(hasHabitableZone(150 * M_SUN)).toBe(true);
    // A galaxy's core (1e9 M☉) is no main-sequence star: no zone.
    expect(hasHabitableZone(151 * M_SUN)).toBe(false);
    expect(hasHabitableZone(1e9 * M_SUN)).toBe(false);
    expect(luminosity(M_SUN)).toBeCloseTo(1, 12);
    expect(luminosity(2 * M_SUN)).toBeCloseTo(2 ** 3.5, 9);
    const sun = habitableZone(1);
    expect(sun.inner).toBeCloseTo(0.95 * AU, 0);
    expect(sun.outer).toBeCloseTo(1.67 * AU, 0);
    const dwarf = habitableZone(luminosity(0.2 * M_SUN));
    expect(dwarf.inner / AU).toBeCloseTo(0.95 * Math.sqrt(0.2 ** 3.5), 9);
  });
});

describe('orbitPoints', () => {
  const out = new Float64Array(3 * (ORBIT_POINTS + 1));

  it('draws a closed circle of radius p', () => {
    const n = orbitPoints({ p: 1e9, e: 0, i: 0.3, node: 1, argPeri: 0 }, out);
    expect(n).toBe(ORBIT_POINTS + 1);
    for (let k = 0; k < n; k++) expect(norm(out, k)).toBeCloseTo(1e9, -1);
    for (let c = 0; c < 3; c++) expect(out[3 * (n - 1) + c]).toBeCloseTo(out[c], -1);
  });

  it('puts periapsis and apoapsis of an ellipse at a(1 ∓ e) along the right directions', () => {
    const a = 2e10, e = 0.5;
    const n = orbitPoints({ p: a * (1 - e * e), e, i: 0, node: 0, argPeri: Math.PI / 2 }, out);
    expect(out[0]).toBeCloseTo(0, -1);
    expect(out[1]).toBeCloseTo(a * (1 - e), -1); // periapsis along +y (ω = 90°)
    const apo = ORBIT_POINTS / 2;
    expect(out[3 * apo + 1]).toBeCloseTo(-a * (1 + e), -1);
    expect(n).toBe(ORBIT_POINTS + 1);
  });

  it('tilts by the inclination about the node line', () => {
    const i = 0.4;
    orbitPoints({ p: 1, e: 0, i, node: 0, argPeri: 0 }, out);
    let zMax = 0;
    for (let k = 0; k <= ORBIT_POINTS; k++) zMax = Math.max(zMax, out[3 * k + 2]);
    expect(zMax).toBeCloseTo(Math.sin(i), 4);
  });

  it('starts an ellipse at the given true anomaly, which trueAnomalyOf recovers', () => {
    const o = { p: 1.2e11, e: 0.2, i: 0.5, node: 2, argPeri: 1 };
    orbitPoints(o, out, 0.7);
    const first: [number, number, number] = [out[0], out[1], out[2]];
    const nu = trueAnomalyOf(o, first);
    expect(Math.cos(nu)).toBeCloseTo(Math.cos(0.7), 12);
    expect(Math.sin(nu)).toBeCloseTo(Math.sin(0.7), 12);
    expect(Math.hypot(...first)).toBeCloseTo(o.p / (1 + o.e * Math.cos(0.7)), 0);
  });

  it('draws the near branch of a hyperbola from periapsis out to 3 periapsis distances', () => {
    for (const e of [1, 1.2, 3, 30]) {
      const p = 1e8;
      const q = p / (1 + e);
      const n = orbitPoints({ p, e, i: 0, node: 0, argPeri: 0 }, out);
      expect(n).toBe(ORBIT_POINTS);
      let lo = Infinity, hi = 0;
      for (let k = 0; k < n; k++) {
        lo = Math.min(lo, norm(out, k));
        hi = Math.max(hi, norm(out, k));
      }
      expect(hi).toBeCloseTo(HYPERBOLA_EXTENT * q, -1);
      expect(lo).toBeGreaterThanOrEqual(q * (1 - 1e-12));
      expect(lo).toBeLessThan(q * 1.001);
      expect(norm(out, 0)).toBeCloseTo(norm(out, n - 1), -1); // symmetric about periapsis
    }
  });
});

describe('orbit stability', () => {
  const shape = (p: number, e: number): OrbitShape => ({ p, e, i: 0, node: 0, argPeri: 0 });

  it('orbitChange is the relative change of p plus the change of e', () => {
    expect(orbitChange(shape(1, 0.1), shape(1, 0.1))).toBe(0);
    expect(orbitChange(shape(1, 0.1), shape(1.1, 0.15))).toBeCloseTo(0.1 / 1.1 + 0.05, 12);
    expect(orbitChange(shape(0, 1), shape(0, 1))).toBe(0); // radial orbits
  });

  it('smoothChange starts at the first change, then follows by EMA', () => {
    expect(smoothChange(null, 0.5)).toBe(0.5);
    expect(smoothChange(0, 1)).toBeCloseTo(ORBIT_CHANGE_EMA, 12);
  });

  it('orbitAlpha is full for a stable orbit, halves at ORBIT_CHANGE_HALF and has a floor', () => {
    expect(orbitAlpha(0)).toBe(ORBIT_ALPHA);
    expect(orbitAlpha(1e-5)).toBeCloseTo(ORBIT_ALPHA, 4); // a perturbed planet
    expect(orbitAlpha(ORBIT_CHANGE_HALF)).toBeCloseTo(ORBIT_ALPHA / 2, 12);
    expect(orbitAlpha(10)).toBe(ORBIT_MIN_ALPHA);
  });
});
