import { describe, expect, it } from 'vitest';
import { DAY, YEAR } from '../physics/constants';
import { solarSystemJ2000 } from '../physics/ephemeris';
import { computeParents } from '../physics/hill';
import { Simulation } from '../physics/simulation';
import { loadScenario } from './index';
import { solarSystemScenario } from './solarSystem';

const dist = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe('solarSystemScenario', () => {
  it('has the Sun, eight planets and the Moon, each with a colour', () => {
    const sc = solarSystemScenario();
    expect(sc.bodies.map((b) => b.name)).toEqual([
      'Sun', 'Mercury', 'Venus', 'Earth', 'Moon', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune',
    ]);
    for (const b of sc.bodies) expect(b.color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(sc.bodies.filter((b) => b.star).map((b) => b.name)).toEqual(['Sun']);
    expect(loadScenario('solar-system').bodies).toHaveLength(10);
  });

  it('splits the Earth–Moon barycentre without moving it', () => {
    const sc = solarSystemScenario();
    const emb = solarSystemJ2000().find((b) => b.name === 'Earth')!;
    const earth = sc.bodies.find((b) => b.name === 'Earth')!;
    const moon = sc.bodies.find((b) => b.name === 'Moon')!;
    const M = earth.mass + moon.mass;
    const com = {
      x: (earth.mass * earth.x + moon.mass * moon.x) / M,
      y: (earth.mass * earth.y + moon.mass * moon.y) / M,
      z: (earth.mass * earth.z + moon.mass * moon.z) / M,
    };
    expect(dist(com, emb)).toBeLessThan(1); // metres
    const comV = {
      x: (earth.mass * earth.vx + moon.mass * moon.vx) / M,
      y: (earth.mass * earth.vy + moon.mass * moon.vy) / M,
      z: (earth.mass * earth.vz + moon.mass * moon.vz) / M,
    };
    // Measured 3.6e-12 m/s: one ulp at the EMB's ~3e4 m/s. 1e-9 leaves a margin of about 275×.
    expect(dist(comV, { x: emb.vx, y: emb.vy, z: emb.vz })).toBeLessThan(1e-9);
    const d = dist(earth, moon);
    expect(d).toBeGreaterThan(3.56e8);
    expect(d).toBeLessThan(4.07e8);
  });

  it('puts the Moon in Earth’s Hill sphere and keeps it bound for a year', () => {
    const sc = solarSystemScenario();
    const sim = new Simulation({ dt: sc.dt, collisions: false });
    const ids = new Map(sc.bodies.map((b) => [b.name, sim.state.add(b)]));
    expect(computeParents(sim.state).get(ids.get('Moon')!)).toBe(ids.get('Earth'));
    const s = sim.state;
    let min = Infinity, max = 0;
    for (let day = 0; day < YEAR / DAY; day++) {
      sim.advance(DAY);
      const e = s.indexOf(ids.get('Earth')!), m = s.indexOf(ids.get('Moon')!);
      const d = Math.hypot(s.x[m] - s.x[e], s.y[m] - s.y[e], s.z[m] - s.z[e]);
      min = Math.min(min, d);
      max = Math.max(max, d);
    }
    // The real range is 3.56e8–4.07e8 m. Mean elements are approximate, so allow a little more.
    expect(min).toBeGreaterThan(3.5e8);
    expect(max).toBeLessThan(4.1e8);
  });
});
