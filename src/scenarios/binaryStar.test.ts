import { describe, expect, it } from 'vitest';
import { AU, DAY, G, YEAR } from '../physics/constants';
import { centerOfMass, linearMomentum } from '../physics/diagnostics';
import { GM_SUN } from '../physics/ephemeris';
import { Simulation } from '../physics/simulation';
import { binaryStarScenario } from './binaryStar';
import { loadScenario } from './index';

const M_SUN = GM_SUN / G;
// Measured exactly 0 for both (the construction cancels); the bounds are rounding scale with margin:
// one ulp of ~1.8e11 m is ~3e-5 m, and of ~6e34 kg·m/s (a star's momentum) ~1e19.
const MAX_COM = 1e-3; // m
const MAX_P = 1e21; // kg·m/s
// Measured: the separation stays within −4.4e-9 … +9.7e-9 AU of 0.2 AU over 5 years. ±1e-7 AU: ≥10×.
const MIN_SEP = 0.2 - 1e-7;
const MAX_SEP = 0.2 + 1e-7;

describe('binaryStarScenario', () => {
  it('has two 0.8 M☉ stars 0.2 AU apart and a planet at 1.2 AU, with a 1 h step', () => {
    const sc = binaryStarScenario();
    expect(sc.id).toBe('binary-star');
    expect(sc.dt).toBe(3600);
    expect(loadScenario('binary-star').bodies).toHaveLength(3);
    const [a, b, planet] = sc.bodies;
    expect([a.star, b.star, planet.star ?? false]).toEqual([true, true, false]);
    expect(a.mass).toBe(0.8 * M_SUN);
    expect(b.mass).toBe(0.8 * M_SUN);
    expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) / AU).toBeCloseTo(0.2, 12);
    const sim = new Simulation({ dt: sc.dt });
    for (const body of sc.bodies) sim.state.add(body);
    const com = centerOfMass(sim.state);
    expect(Math.hypot(planet.x - com.x, planet.y - com.y, planet.z - com.z) / AU).toBeCloseTo(1.2, 12);
  });

  it('starts at rest at the origin', () => {
    const sc = binaryStarScenario();
    const sim = new Simulation({ dt: sc.dt });
    for (const body of sc.bodies) sim.state.add(body);
    const com = centerOfMass(sim.state);
    expect(Math.hypot(com.x, com.y, com.z)).toBeLessThan(MAX_COM);
    for (const p of linearMomentum(sim.state)) expect(Math.abs(p)).toBeLessThan(MAX_P);
  });

  it('keeps the stars on a circular mutual orbit and the planet between 1.0 and 1.4 AU for 5 years', () => {
    const sc = binaryStarScenario();
    const sim = new Simulation({ dt: sc.dt, collisions: false });
    for (const body of sc.bodies) sim.state.add(body);
    const s = sim.state;
    let rMin = Infinity, rMax = 0, sMin = Infinity, sMax = 0;
    for (let d = 0; d < (5 * YEAR) / DAY; d++) {
      sim.advance(DAY);
      const com = centerOfMass(s);
      const r = Math.hypot(s.x[2] - com.x, s.y[2] - com.y, s.z[2] - com.z) / AU;
      const sep = Math.hypot(s.x[1] - s.x[0], s.y[1] - s.y[0], s.z[1] - s.z[0]) / AU;
      rMin = Math.min(rMin, r);
      rMax = Math.max(rMax, r);
      sMin = Math.min(sMin, sep);
      sMax = Math.max(sMax, sep);
    }
    // Measured 1.1856–1.2001 AU (the binary's quadrupole makes the orbit slightly eccentric). Plan's bounds.
    expect(rMin).toBeGreaterThan(1.0);
    expect(rMax).toBeLessThan(1.4);
    expect(sMin).toBeGreaterThan(MIN_SEP);
    expect(sMax).toBeLessThan(MAX_SEP);
  }, 30_000);
});
