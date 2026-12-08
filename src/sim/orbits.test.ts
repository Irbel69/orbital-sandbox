import { describe, expect, it } from 'vitest';
import { AU, G } from '../physics/constants';
import { computeParents } from '../physics/hill';
import { BodyState, Kind } from '../physics/state';
import { computeOrbits } from './orbits';

describe('computeOrbits', () => {
  it('gives every massive body its mass and its orbit around the Hill parent', () => {
    const s = new BodyState(8);
    const M = 2e30;
    const sun = s.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: M, radius: 7e8 });
    const v = Math.sqrt((G * (M + 6e24)) / AU);
    const planet = s.add({ x: AU, y: 0, z: 0, vx: 0, vy: v, vz: 0, mass: 6e24, radius: 6.4e6 });
    s.add({ x: 2 * AU, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 0, radius: 1, kind: Kind.Test });
    const orbits = computeOrbits(s, computeParents(s));
    expect(orbits.map((o) => o.id)).toEqual([sun, planet]);
    expect(orbits[0]).toEqual({ id: sun, parentId: null, mass: M, orbit: null });
    const o = orbits[1];
    expect(o.parentId).toBe(sun);
    expect(o.mass).toBe(6e24);
    expect(o.orbit!.p / AU).toBeCloseTo(1, 12);
    expect(o.orbit!.e).toBeLessThan(1e-9);
  });

  it('treats a parent that is gone as none', () => {
    const s = new BodyState(4);
    const a = s.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1, radius: 1 });
    expect(computeOrbits(s, new Map([[a, 99]]))[0].orbit).toBeNull();
  });
});
