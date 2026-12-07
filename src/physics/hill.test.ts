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
});
