import { describe, expect, it } from 'vitest';
import { AU } from './constants';
import { computeParents } from './hill';
import { BodyState, Kind, type BodyInit } from './state';
import { M_EARTH, M_MOON, M_SUN } from './testUtils';

const at = (x: number, mass: number, kind: BodyInit['kind'] = Kind.Massive): BodyInit => ({
  x, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass, radius: 1, kind,
});

describe('computeParents', () => {
  it('Moon belongs to Earth, Earth to Sun, Sun to nothing', () => {
    const s = new BodyState();
    const sun = s.add(at(0, M_SUN));
    const moon = s.add(at(AU + 3.844e8, M_MOON));
    const earth = s.add(at(AU, M_EARTH));
    const p = computeParents(s);
    expect(p.get(sun)).toBeNull();
    expect(p.get(earth)).toBe(sun);
    expect(p.get(moon)).toBe(earth);
  });

  it('a body outside every Hill sphere falls back to the most massive body', () => {
    const s = new BodyState();
    const sun = s.add(at(0, M_SUN));
    s.add(at(AU, M_EARTH));
    const far = s.add(at(1.1 * AU, M_MOON));
    expect(computeParents(s).get(far)).toBe(sun);
  });

  it('skips test particles', () => {
    const s = new BodyState();
    s.add(at(0, M_SUN));
    const dust = s.add(at(AU, 0, Kind.Test));
    expect(computeParents(s).has(dust)).toBe(false);
  });

  describe('equal-mass binary (A at 0, B at d)', () => {
    const d = 10 * AU;
    const binary = (planetX: number) => {
      const s = new BodyState();
      const a = s.add(at(0, M_SUN));
      const b = s.add(at(d, M_SUN));
      const planet = s.add(at(planetX, M_EARTH));
      return { p: computeParents(s), a, b, planet };
    };

    it('an S-type planet 0.3d from B, on either side, orbits B', () => {
      for (const x of [1.3 * d, 0.7 * d]) {
        const { p, b, planet } = binary(x);
        expect(p.get(planet)).toBe(b);
      }
    });

    it('an S-type planet 0.4d from the root star A orbits A, not B', () => {
      // Uncapped, B's Hill sphere would be d·∛(1/3) ≈ 0.69d and swallow this planet, 0.6d from B.
      const { p, a, b, planet } = binary(0.4 * d);
      expect(p.get(b)).toBe(a);
      expect(p.get(planet)).toBe(a);
    });

    it('the cap also binds for a companion of half the mass', () => {
      // Uncapped: d·∛(1/6) ≈ 0.55d; capped at 0.5d, so a body 0.52d from B (0.48d from A) belongs to A.
      const s = new BodyState();
      const a = s.add(at(0, M_SUN));
      s.add(at(d, M_SUN / 2));
      const planet = s.add(at(0.48 * d, M_EARTH));
      expect(computeParents(s).get(planet)).toBe(a);
    });
  });
});
