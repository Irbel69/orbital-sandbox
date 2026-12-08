import { describe, expect, it } from 'vitest';
import { YEAR } from '../physics/constants';
import { linearMomentum } from '../physics/diagnostics';
import { Simulation } from '../physics/simulation';
import { earthMoonScenario } from './earthMoon';
import { loadScenario } from './index';
import { solarSystemScenario } from './solarSystem';

describe('earthMoonScenario', () => {
  it('has only Earth and the Moon, focused on Earth, with a 60 s step', () => {
    const sc = earthMoonScenario();
    expect(sc.id).toBe('earth-moon');
    expect(sc.bodies.map((b) => b.name)).toEqual(['Earth', 'Moon']);
    expect(sc.initialView.focus).toBe('Earth');
    expect(sc.dt).toBe(60);
    expect(loadScenario('earth-moon').bodies).toHaveLength(2);
  });

  it('keeps the J2000 split, re-centred on the barycentre at rest', () => {
    const sc = earthMoonScenario();
    const ss = solarSystemScenario();
    const [earth, moon] = sc.bodies;
    const sEarth = ss.bodies.find((b) => b.name === 'Earth')!;
    const sMoon = ss.bodies.find((b) => b.name === 'Moon')!;
    expect(earth.mass).toBe(sEarth.mass);
    expect(moon.mass).toBe(sMoon.mass);
    // The relative state is the Solar System's split, to rounding (measured: identical). Positions there
    // are ~1.5e11 m, so one ulp is ~3e-5 m; velocities ~3e4 m/s, one ulp ~4e-12 m/s.
    expect(moon.x - earth.x).toBeCloseTo(sMoon.x - sEarth.x, 3);
    expect(moon.y - earth.y).toBeCloseTo(sMoon.y - sEarth.y, 3);
    expect(moon.z - earth.z).toBeCloseTo(sMoon.z - sEarth.z, 3);
    expect(moon.vx - earth.vx).toBeCloseTo(sMoon.vx - sEarth.vx, 9);
    expect(moon.vy - earth.vy).toBeCloseTo(sMoon.vy - sEarth.vy, 9);
    expect(moon.vz - earth.vz).toBeCloseTo(sMoon.vz - sEarth.vz, 9);

    const sim = new Simulation({ dt: sc.dt });
    for (const b of sc.bodies) sim.state.add(b);
    const M = earth.mass + moon.mass;
    for (const f of ['x', 'y', 'z'] as const) {
      // Measured ≤ 1.1e-5 m: the ulp of the ~1.5e11 m heliocentric positions it was shifted from. 1e-3 m: ~90×.
      expect(Math.abs((earth.mass * earth[f] + moon.mass * moon[f]) / M)).toBeLessThan(1e-3);
    }
    // Measured ≤ 2.3e13 kg·m/s, against the Moon's 7.5e25 (3e-13 relative). 1e15: ~40×.
    for (const p of linearMomentum(sim.state)) expect(Math.abs(p)).toBeLessThan(1e15);
  });

  it('keeps the Moon bound for a year, between 3.5e8 and 4.1e8 m', () => {
    const sc = earthMoonScenario();
    const sim = new Simulation({ dt: sc.dt, collisions: false });
    for (const b of sc.bodies) sim.state.add(b);
    const s = sim.state;
    let min = Infinity, max = 0;
    for (let h = 0; h < YEAR / 3600; h++) {
      sim.advance(3600);
      const d = Math.hypot(s.x[1] - s.x[0], s.y[1] - s.y[0], s.z[1] - s.z[0]);
      min = Math.min(min, d);
      max = Math.max(max, d);
    }
    // Two-body Kepler with a = 3.844e8 m, e = 0.0549 gives 3.633e8–4.055e8 m; measured (hourly samples)
    // 3.6330e8–4.0550e8 m. The bounds are the plan's.
    expect(min).toBeGreaterThan(3.5e8);
    expect(max).toBeLessThan(4.1e8);
  }, 30_000);
});
