import { describe, expect, it } from 'vitest';
import { totalEnergy } from '../physics/diagnostics';
import { GM_SUN, R_SUN } from '../physics/ephemeris';
import { G } from '../physics/constants';
import { Simulation } from '../physics/simulation';
import { loadScenario } from './index';
import { GALAXY, KPC, smallGalaxyScenario, starColor } from './smallGalaxy';

const M_SUN = GM_SUN / G;

function simulate(sc = smallGalaxyScenario()) {
  const sim = new Simulation({ dt: sc.dt, softening: sc.softening, collisions: sc.collisions });
  for (const b of sc.bodies) sim.state.add(b);
  return sim;
}

describe('starColor', () => {
  it('is red when cool, white near 6500 K and blue when hot', () => {
    const rgb = (hex: string) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
    for (const t of [2500, 3000, 4500, 6500, 8000, 12000]) expect(starColor(t)).toMatch(/^#[0-9a-f]{6}$/);
    const [r3, , b3] = rgb(starColor(3000));
    expect(r3).toBeGreaterThan(b3 + 100);
    const [r12, , b12] = rgb(starColor(12000));
    expect(b12).toBeGreaterThan(r12);
    const white = rgb(starColor(6500));
    for (const c of white) expect(c).toBeGreaterThan(235);
    expect(starColor(5000)).toBe(starColor(5000));
  });
});

describe('smallGalaxyScenario', () => {
  it('has a 4e9 M☉ core star and N point masses of 5e6 M☉ inside 4 kpc, half the mass of the core', () => {
    const sc = smallGalaxyScenario();
    expect(sc.id).toBe('small-galaxy');
    expect(sc.collisions).toBe(false);
    expect(sc.softening).toBeCloseTo(50e-3 * KPC, 0);
    expect(sc.dt).toBe(1e5 * 365.25 * 86_400);
    expect(sc.initialView.focus).toBe('Core');
    const [core, ...stars] = sc.bodies;
    expect(core).toMatchObject({ name: 'Core', star: true, style: 'Sun', mass: 4e9 * M_SUN });
    expect(core.point ?? false).toBe(false);
    expect(stars).toHaveLength(GALAXY.stars);
    for (const s of stars) {
      expect(s.point).toBe(true);
      expect(s.mass).toBe(5e6 * M_SUN);
      expect(s.radius).toBe(R_SUN);
      expect(s.color).toMatch(/^#[0-9a-f]{6}$/);
      expect(Math.hypot(s.x - core.x, s.y - core.y)).toBeLessThanOrEqual(4 * KPC);
    }
    expect(loadScenario('small-galaxy').bodies).toHaveLength(GALAXY.stars + 1);
    // Self-gravity matters: the disk is half the core.
    expect(stars.reduce((m, s) => m + s.mass, 0) / core.mass).toBeCloseTo(0.5, 12);
  });

  it('follows an exponential disk with a 1 kpc scale length', () => {
    const [core, ...stars] = smallGalaxyScenario().bodies;
    const R = stars.map((s) => Math.hypot(s.x - core.x, s.y - core.y) / KPC);
    // p(R) ∝ R·e^(−R) cut at 4: mean = (2 − 26e^(−4)) / (1 − 5e^(−4)) ≈ 1.678 kpc, sd ≈ 0.96 kpc, so the
    // standard error of the mean of N samples is 0.96/√N kpc (0.048 at N = 400); allow 5 of them.
    // Measured (seeds 1, 2, 3, 7, 8): 1.677, 1.703, 1.714, 1.676, 1.659 kpc.
    const mean = R.reduce((a, b) => a + b, 0) / R.length;
    expect(Math.abs(mean - MEAN_R)).toBeLessThan((5 * 0.96) / Math.sqrt(stars.length));
  });

  it('starts on near-circular orbits around the core, in its plane', () => {
    const [core, ...stars] = smallGalaxyScenario().bodies;
    let prograde = 0;
    for (const s of stars) {
      const x = s.x - core.x, y = s.y - core.y, vx = s.vx - core.vx, vy = s.vy - core.vy;
      if (x * vy - y * vx > 0) prograde++;
    }
    expect(prograde).toBe(stars.length);
  });

  it('has total momentum zero to rounding', () => {
    const sim = simulate();
    const s = sim.state;
    let px = 0, py = 0, pz = 0, scale = 0;
    for (let i = 0; i < s.count; i++) {
      px += s.mass[i] * s.vx[i];
      py += s.mass[i] * s.vy[i];
      pz += s.mass[i] * s.vz[i];
      scale += s.mass[i] * Math.hypot(s.vx[i], s.vy[i], s.vz[i]);
    }
    expect(Math.hypot(px, py, pz) / scale).toBeLessThan(MAX_REL_MOMENTUM);
  });

  it('is deterministic for a seed, and differs between seeds', () => {
    expect(smallGalaxyScenario(7)).toEqual(smallGalaxyScenario(7));
    expect(smallGalaxyScenario(7).bodies[5].x).not.toBe(smallGalaxyScenario(8).bodies[5].x);
  });

  it('runs 20 steps without NaNs and with energy drift below 1%', () => {
    const sc = smallGalaxyScenario();
    const sim = simulate(sc);
    const e0 = totalEnergy(sim.state, sc.softening);
    for (let k = 0; k < 20; k++) sim.step();
    const s = sim.state;
    for (let i = 0; i < s.count; i++) {
      expect(Number.isFinite(s.x[i] + s.y[i] + s.z[i] + s.vx[i] + s.vy[i] + s.vz[i])).toBe(true);
    }
    expect(s.count).toBe(sc.bodies.length);
    const drift = Math.abs((totalEnergy(s, sc.softening) - e0) / e0);
    expect(drift).toBeLessThan(0.01);
    expect(drift).toBeLessThan(MAX_DRIFT);
  }, 30_000);

  it('conserves energy tightly in the old, gentle configuration (1 M☉ points, a 1e6 M☉ core)', () => {
    // Far from the stability limit (ω·dt ≈ 0.02 in the core), so any drift here is an integrator regression.
    const sc = smallGalaxyScenario(1, GALAXY.stars, M_SUN, 1e6 * M_SUN);
    const sim = simulate(sc);
    const e0 = totalEnergy(sim.state, sc.softening);
    for (let k = 0; k < 20; k++) sim.step();
    expect(Math.abs((totalEnergy(sim.state, sc.softening) - e0) / e0)).toBeLessThan(MAX_DRIFT_GENTLE);
  }, 30_000);
});

const MEAN_R = (2 - 26 * Math.exp(-4)) / (1 - 5 * Math.exp(-4));
// |Σ m·v| / Σ |m·v|, measured 4.8e-16 (seed 1) and at most 1.3e-15 over seeds 1, 2, 3, 7, 8: rounding.
const MAX_REL_MOMENTUM = 1e-13;
// Relative energy drift over 20 steps (2 Myr, against orbits of ~1.5 Myr at 0.1 kpc to ~250 Myr at the
// edge), measured with 5e6 M☉ points and a 4e9 M☉ core: 5.33e-5 (seed 1), 6.50e-5, 7.48e-5, 1.45e-4, 4.51e-5
// (seeds 2, 3, 7, 8). The plan's 1% is far looser; 5e-4 is 3.4× the worst seed. It stays bounded: over 2000
// steps (200 Myr) at most 6.3e-4 for these seeds.
const MAX_DRIFT = 5e-4;
// The same 20 steps with 1 M☉ points around a 1e6 M☉ core: 1.42e-14 (seed 1), 5.45e-14, 7.25e-14,
// 2.54e-12, 1.10e-13 (seeds 2, 3, 7, 8). 1e-10 is 39× the worst seed (7000× seed 1, the one tested).
const MAX_DRIFT_GENTLE = 1e-10;
