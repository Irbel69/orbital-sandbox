import { describe, expect, it } from 'vitest';
import fixture from './__fixtures__/horizons-emb.json';
import { AU, DAY, YEAR } from './constants';
import { solarSystemJ2000 } from './ephemeris';
import { Simulation } from './simulation';

function load() {
  const sim = new Simulation({ dt: 6 * 3600, collisions: false });
  const ids = new Map<string, number>();
  for (const b of solarSystemJ2000()) ids.set(b.name, sim.state.add(b));
  const helio = (name: string) => {
    const s = sim.state;
    const i = s.indexOf(ids.get(name)!), k = s.indexOf(ids.get('Sun')!);
    return {
      pos: [s.x[i] - s.x[k], s.y[i] - s.y[k], s.z[i] - s.z[k]].map((v) => v / AU),
      vel: [s.vx[i] - s.vx[k], s.vy[i] - s.vy[k], s.vz[i] - s.vz[k]].map((v) => (v / AU) * DAY),
    };
  };
  return { sim, helio };
}

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('solarSystemJ2000', () => {
  it('returns the Sun and eight planets in a barycentric frame', () => {
    const bodies = solarSystemJ2000();
    expect(bodies.map((b) => b.name)).toEqual([
      'Sun', 'Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune',
    ]);
    let px = 0, py = 0, pz = 0, scale = 0;
    for (const b of bodies) {
      px += b.mass * b.vx;
      py += b.mass * b.vy;
      pz += b.mass * b.vz;
      scale += b.mass * Math.hypot(b.vx, b.vy, b.vz);
    }
    expect(Math.hypot(px, py, pz) / scale).toBeLessThan(1e-12);
  });

  it('matches JPL Horizons for the Earth–Moon barycentre at J2000', () => {
    const { helio } = load();
    const emb = helio('Earth');
    const ref = fixture.epochs[0];
    // Measured at 1.3e-5 AU and 0.6 m/s, the accuracy of the JPL approximate elements.
    expect(dist(emb.pos, ref.pos)).toBeLessThan(5e-5);
    expect((dist(emb.vel, ref.vel) * AU) / DAY).toBeLessThan(2);
  });

  it('stays within 2e-4 AU of Horizons after one simulated year', () => {
    const { sim, helio } = load();
    sim.advance(YEAR);
    // Measured at 4.6e-5 AU.
    expect(dist(helio('Earth').pos, fixture.epochs[1].pos)).toBeLessThan(2e-4);
  });
});
