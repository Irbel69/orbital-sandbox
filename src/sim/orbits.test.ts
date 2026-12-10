import { describe, expect, it } from 'vitest';
import { AU, G } from '../physics/constants';
import { computeParents } from '../physics/hill';
import { BodyState, Kind } from '../physics/state';
import { PARENT_CONFIRM, ParentHysteresis, computeOrbits, isBound } from './orbits';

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

describe('ParentHysteresis', () => {
  const always = () => true;
  const P = (pairs: [number, number | null][]) => new Map(pairs);

  it('adopts the first parent at once and keeps it while it does not change', () => {
    const h = new ParentHysteresis();
    expect(h.update(P([[2, 1]]), always, always).get(2)).toBe(1);
    expect(h.update(P([[2, 1]]), always, always).get(2)).toBe(1);
  });

  it('switches only after the new parent won PARENT_CONFIRM updates in a row', () => {
    const h = new ParentHysteresis();
    h.update(P([[3, 1]]), always, always);
    for (let k = 1; k < PARENT_CONFIRM; k++) expect(h.update(P([[3, 2]]), always, always).get(3)).toBe(1);
    expect(h.update(P([[3, 2]]), always, always).get(3)).toBe(2);
  });

  it('restarts the count when the candidate flickers back', () => {
    const h = new ParentHysteresis();
    h.update(P([[3, 1]]), always, always);
    for (let k = 0; k < 5; k++) {
      expect(h.update(P([[3, 2]]), always, always).get(3)).toBe(1);
      expect(h.update(P([[3, 1]]), always, always).get(3)).toBe(1);
    }
  });

  it('switches at once when the old parent is gone', () => {
    const h = new ParentHysteresis();
    h.update(P([[3, 1]]), always, always);
    expect(h.update(P([[3, 2]]), (id) => id !== 1, always).get(3)).toBe(2);
  });

  it('switches at once when the body is unbound from the old parent but bound to the new one', () => {
    const h = new ParentHysteresis();
    h.update(P([[3, 1]]), always, always);
    expect(h.update(P([[3, 2]]), always, (_id, parent) => parent === 2).get(3)).toBe(2);
  });

  it('forgets bodies that are gone, and everything on reset()', () => {
    const h = new ParentHysteresis();
    h.update(P([[3, 1]]), always, always);
    h.update(P([[4, 1]]), always, always);
    // Body 3 came back: adopted at once, as a new body.
    expect(h.update(P([[3, 2]]), always, always).get(3)).toBe(2);
    h.reset();
    expect(h.update(P([[3, 1]]), always, always).get(3)).toBe(1);
  });
});

describe('isBound', () => {
  it('is true on a circular orbit and false above the escape speed', () => {
    const s = new BodyState(4);
    const M = 2e30;
    const sun = s.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: M, radius: 7e8 });
    const vc = Math.sqrt((G * M) / AU);
    const a = s.add({ x: AU, y: 0, z: 0, vx: 0, vy: vc, vz: 0, mass: 1, radius: 1 });
    const b = s.add({ x: -AU, y: 0, z: 0, vx: 0, vy: 1.5 * vc, vz: 0, mass: 1, radius: 1 });
    expect(isBound(s, s.indexOf(a), s.indexOf(sun))).toBe(true);
    expect(isBound(s, s.indexOf(b), s.indexOf(sun))).toBe(false);
  });
});
