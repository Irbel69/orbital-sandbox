import { describe, expect, it } from 'vitest';
import { AU, DAY, DEG, G, YEAR } from '../physics/constants';
import { GM_SUN } from '../physics/ephemeris';
import { stateToElements } from '../physics/kepler';
import { Simulation } from '../physics/simulation';
import { loadScenario } from './index';
import { ROGUE, roguePlanetScenario } from './roguePlanet';
import { solarSystemScenario } from './solarSystem';

const M_JUPITER = 1.26686534e17 / G;

/** The rogue's state relative to the Sun. */
function relative() {
  const sc = roguePlanetScenario();
  const sun = sc.bodies.find((b) => b.name === 'Sun')!;
  const r = sc.bodies.find((b) => b.name === 'Rogue planet')!;
  return {
    sc, r,
    x: r.x - sun.x, y: r.y - sun.y, z: r.z - sun.z,
    vx: r.vx - sun.vx, vy: r.vy - sun.vy, vz: r.vz - sun.vz,
  };
}

describe('roguePlanetScenario', () => {
  it('is the Solar System plus a 5 M♃ body, 40 AU from the Sun at 15 km/s', () => {
    const { sc, r, x, y, z, vx, vy, vz } = relative();
    expect(sc.id).toBe('rogue-planet');
    const ss = solarSystemScenario();
    expect(sc.bodies.slice(0, ss.bodies.length)).toEqual(ss.bodies);
    expect(sc.bodies).toHaveLength(ss.bodies.length + 1);
    expect(sc.dt).toBe(ss.dt);
    expect(loadScenario('rogue-planet').bodies).toHaveLength(11);
    expect(r.mass).toBe(5 * M_JUPITER);
    expect(Math.hypot(x, y, z) / AU).toBeCloseTo(40, 9);
    expect(Math.hypot(vx, vy, vz)).toBeCloseTo(15e3, 6);
    // Inbound.
    expect(x * vx + y * vy + z * vz).toBeLessThan(0);
  });

  it('is unbound from the Sun at the start', () => {
    const { r, x, y, z, vx, vy, vz } = relative();
    const mu = GM_SUN + G * r.mass;
    const energy = 0.5 * (vx * vx + vy * vy + vz * vz) - mu / Math.hypot(x, y, z);
    // v∞ ≈ 13.4 km/s: specific energy ≈ 9e7 J/kg.
    expect(energy).toBeGreaterThan(0);
  });

  it('is aimed at a 2 AU perihelion, inclined 30°, at the ascending node', () => {
    const { r, x, y, z, vx, vy, vz } = relative();
    const el = stateToElements(x, y, z, vx, vy, vz, GM_SUN + G * r.mass);
    expect(el.e).toBeGreaterThan(1);
    // Measured: q = 2 − 7e-15 AU and i = 30° − 7e-15° (rounding); 1e-9 leaves ≥ 1e5×.
    expect((el.a * (1 - el.e)) / AU).toBeCloseTo(ROGUE.perihelion / AU, 9);
    expect(el.i / DEG).toBeCloseTo(30, 9);
    expect(ROGUE.node).toBe(0);
    expect(ROGUE.argPeri).toBe(0);
  });

  it('passes through the inner system near its 2 AU perihelion, about 11 years in', () => {
    const sc = roguePlanetScenario();
    const sim = new Simulation({ dt: sc.dt, collisions: false });
    for (const b of sc.bodies) sim.state.add(b);
    const s = sim.state, k = s.count - 1;
    let min = Infinity, tMin = 0;
    for (let d = 0; d < (15 * YEAR) / DAY; d++) {
      sim.advance(DAY);
      const r = Math.hypot(s.x[k] - s.x[0], s.y[k] - s.y[0], s.z[k] - s.z[0]);
      if (r < min) {
        min = r;
        tMin = sim.time;
      }
    }
    // Measured: 2.032 AU after 11.22 years (the planets, mostly Jupiter, perturb the Keplerian 2 AU).
    // The bounds only claim "near 2 AU, about 11 years in".
    expect(min / AU).toBeGreaterThan(1.8);
    expect(min / AU).toBeLessThan(2.3);
    expect(tMin / YEAR).toBeGreaterThan(10.5);
    expect(tMin / YEAR).toBeLessThan(12);
  }, 30_000);
});
