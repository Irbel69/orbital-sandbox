import { describe, expect, it } from 'vitest';
import { AU, DAY, G } from '../physics/constants';
import { computeParents, hillRadius } from '../physics/hill';
import { BodyState, Kind, type BodyInit } from '../physics/state';
import { solarSystemScenario } from '../scenarios/solarSystem';
import { circularVelocity, dominantBodyAt, hierarchyOf, inspectBody, sameHierarchy, velocityForSpeed } from './inspect';

const M_SUN = 1.989e30;
const M_EARTH = 5.972e24;

function solarSystem() {
  const s = new BodyState();
  const ids = new Map<string, number>();
  for (const b of solarSystemScenario().bodies) ids.set(b.name, s.add(b));
  return { s, ids, parents: computeParents(s) };
}

const body = (p: Partial<BodyInit>): BodyInit => ({
  x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1, radius: 1, ...p,
});

const rel = (s: BodyState, id: number, ref: number) => {
  const i = s.indexOf(id), j = s.indexOf(ref);
  return [s.vx[i] - s.vx[j], s.vy[i] - s.vy[j], s.vz[i] - s.vz[j]];
};

describe('inspectBody', () => {
  it('gives the Moon its orbit around Earth', () => {
    const { s, ids, parents } = solarSystem();
    const moon = ids.get('Moon')!, earth = ids.get('Earth')!;
    const d = inspectBody(s, parents, moon)!;
    expect(d.id).toBe(moon);
    expect(d.parentId).toBe(earth);
    expect(d.mass).toBe(s.mass[s.indexOf(moon)]);
    expect(d.radius).toBe(s.radius[s.indexOf(moon)]);
    const el = d.elements!;
    // Measured: a is 0.10% from 3.84e8 m and the period 0.056% from 27.3 d (the scenario uses the mean
    // lunar a = 384,400 km; the two-body period is 27.28 d). Tolerances are ≥ 10× those.
    expect(Math.abs(el.a / 3.84e8 - 1)).toBeLessThan(0.015);
    expect(Math.abs(el.period / (27.3 * DAY) - 1)).toBeLessThan(0.006);
    // μ must include both masses: with G·M_Earth alone the period would be 0.61% longer.
    const mu = G * (s.mass[s.indexOf(moon)] + s.mass[s.indexOf(earth)]);
    expect(el.period / (2 * Math.PI * Math.sqrt(el.a ** 3 / mu)) - 1).toBeCloseTo(0, 12);
    expect(el.e).toBeGreaterThan(0.05);
    expect(el.e).toBeLessThan(0.06);
    expect(Math.abs(d.distanceToParent / 3.844e8 - 1)).toBeLessThan(0.1);
    expect(d.speedRelParent).toBeGreaterThan(900);
    expect(d.speedRelParent).toBeLessThan(1100);
  });

  it('gives the root no parent and no elements', () => {
    const { s, ids, parents } = solarSystem();
    const d = inspectBody(s, parents, ids.get('Sun')!)!;
    expect(d.parentId).toBeNull();
    expect(d.elements).toBeNull();
    expect(d.distanceToParent).toBeNaN();
    expect(d.speedRelParent).toBeNaN();
  });

  it('computes density', () => {
    const { s, ids, parents } = solarSystem();
    // Measured 5513.4 kg/m³ from the scenario's GM and mean radius: 0.011% from 5514. Tolerance 0.2%.
    expect(Math.abs(inspectBody(s, parents, ids.get('Earth')!)!.density / 5514 - 1)).toBeLessThan(0.002);
    const z = new BodyState();
    const point = z.add(body({ radius: 0 }));
    expect(inspectBody(z, computeParents(z), point)!.density).toBeNaN();
  });

  it('returns null for an unknown or removed id', () => {
    const { s, ids, parents } = solarSystem();
    expect(inspectBody(s, parents, 9999)).toBeNull();
    const moon = ids.get('Moon')!;
    s.removeById(moon);
    expect(inspectBody(s, parents, moon)).toBeNull();
  });

  it('treats a parent that no longer exists as no parent', () => {
    const { s, ids, parents } = solarSystem();
    s.removeById(ids.get('Earth')!);
    const d = inspectBody(s, parents, ids.get('Moon')!)!;
    expect(d.parentId).toBeNull();
    expect(d.elements).toBeNull();
  });

  it('gives a test particle (not in the hierarchy) no parent', () => {
    const s = new BodyState();
    s.add(body({ mass: M_SUN }));
    const dust = s.add(body({ x: AU, vy: 3e4, mass: 0, kind: Kind.Test }));
    const d = inspectBody(s, computeParents(s), dust)!;
    expect(d.parentId).toBeNull();
    expect(d.elements).toBeNull();
  });

  it('shows a hyperbolic true anomaly in (−π, π]', () => {
    const s = new BodyState();
    const sun = s.add(body({ mass: M_SUN }));
    const vEsc = Math.sqrt((2 * G * M_SUN) / AU);
    // Outbound (r·v > 0), past periapsis: raw true anomaly in (0, π), shown unchanged.
    const out = s.add(body({ x: AU * 0.6, y: -AU * 0.8, vx: 2 * vEsc, mass: 1 }));
    // Inbound (r·v < 0), before periapsis: raw true anomaly in (π, 2π), shown as negative.
    const inbound = s.add(body({ x: -AU * 3, y: AU * 3, vx: 2 * vEsc, mass: 1 }));
    const parents = computeParents(s);
    expect(parents.get(out)).toBe(sun);
    for (const id of [out, inbound]) {
      const el = inspectBody(s, parents, id)!.elements!;
      expect(el.e).toBeGreaterThan(1);
      expect(el.period).toBe(Infinity);
      expect(el.trueAnomaly).toBeGreaterThan(-Math.PI);
      expect(el.trueAnomaly).toBeLessThanOrEqual(Math.PI);
    }
    expect(inspectBody(s, parents, out)!.elements!.trueAnomaly).toBeGreaterThan(0);
    expect(inspectBody(s, parents, inbound)!.elements!.trueAnomaly).toBeLessThan(0);
  });

  it('keeps an elliptic true anomaly in [0, 2π)', () => {
    const { s, ids, parents } = solarSystem();
    for (const name of ['Mercury', 'Mars', 'Moon']) {
      const ta = inspectBody(s, parents, ids.get(name)!)!.elements!.trueAnomaly;
      expect(ta).toBeGreaterThanOrEqual(0);
      expect(ta).toBeLessThan(2 * Math.PI);
    }
  });

  it('shows no argument of periapsis for a circular orbit, and measures the anomaly from the node', () => {
    const s = new BodyState();
    s.add(body({ mass: M_SUN }));
    const v = Math.sqrt((G * (M_SUN + M_EARTH)) / AU);
    // A circular orbit in the xy-plane, 30° from +x.
    const c = Math.cos(Math.PI / 6), n = Math.sin(Math.PI / 6);
    const id = s.add(body({ x: AU * c, y: AU * n, vx: -v * n, vy: v * c, mass: M_EARTH }));
    const el = inspectBody(s, computeParents(s), id)!.elements!;
    expect(el.e).toBeLessThan(1e-6);
    expect(el.argPeri).toBeNaN();
    expect(el.trueAnomaly).toBeCloseTo(Math.PI / 6, 9);
  });
});

describe('hierarchyOf', () => {
  it('lists every [id, parentId] pair', () => {
    const { s, ids, parents } = solarSystem();
    const entries = hierarchyOf(s, parents);
    expect(entries).toHaveLength(10);
    expect(entries).toContainEqual([ids.get('Sun'), null]);
    expect(entries).toContainEqual([ids.get('Moon'), ids.get('Earth')]);
    expect(new Map(entries)).toEqual(parents);
  });

  it('orders the entries by distance to the parent, so siblings come nearest first', () => {
    const s = new BodyState();
    const star = s.add(body({ mass: 2e30 }));
    // Added out of order: far planet, near planet, the far planet's moon, middle planet.
    const far = s.add(body({ x: 5e11, mass: 1e27 }));
    const near = s.add(body({ x: -6e10, mass: 3e23 }));
    const moon = s.add(body({ x: 5e11 + 4e8, mass: 1e22 }));
    const mid = s.add(body({ y: 1.5e11, mass: 6e24 }));
    const parents = computeParents(s);
    expect(parents.get(moon)).toBe(far);
    const entries = hierarchyOf(s, parents);
    expect(entries[0]).toEqual([star, null]);
    expect(entries.filter(([, p]) => p === star).map(([id]) => id)).toEqual([near, mid, far]);
    expect(new Map(entries)).toEqual(parents);
  });

  it('puts entries whose body or parent is missing from the state last, in map order', () => {
    const s = new BodyState();
    const a = s.add(body({ mass: 10 }));
    const b = s.add(body({ x: 2, mass: 1 }));
    const parents = new Map<number, number | null>([[99, a], [a, null], [b, a], [98, 97]]);
    expect(hierarchyOf(s, parents)).toEqual([[a, null], [b, a], [99, a], [98, 97]]);
  });

  it('sameHierarchy compares entries in order', () => {
    expect(sameHierarchy([[1, null], [2, 1]], [[1, null], [2, 1]])).toBe(true);
    expect(sameHierarchy([[1, null], [2, 1]], [[1, null], [2, null]])).toBe(false);
    expect(sameHierarchy([[1, null], [2, 1]], [[1, null]])).toBe(false);
    expect(sameHierarchy([], [])).toBe(true);
  });
});

describe('velocityForSpeed', () => {
  it('rescales the velocity relative to the parent and keeps its direction', () => {
    const { s, ids, parents } = solarSystem();
    const moon = ids.get('Moon')!, earth = ids.get('Earth')!;
    const before = rel(s, moon, earth);
    const v = velocityForSpeed(s, parents, moon, 2000);
    const j = s.indexOf(earth);
    const after = [v.vx - s.vx[j], v.vy - s.vy[j], v.vz - s.vz[j]];
    expect(Math.hypot(...after)).toBeCloseTo(2000, 9);
    const k = 2000 / Math.hypot(...before);
    for (let c = 0; c < 3; c++) expect(after[c]).toBeCloseTo(before[c] * k, 9);
  });

  it('speed 0 leaves the body at rest relative to its parent', () => {
    const { s, ids, parents } = solarSystem();
    const earth = s.indexOf(ids.get('Earth')!);
    expect(velocityForSpeed(s, parents, ids.get('Moon')!, 0)).toEqual({ vx: s.vx[earth], vy: s.vy[earth], vz: s.vz[earth] });
  });

  it('from rest, moves prograde in the parent\'s orbital plane', () => {
    const s = new BodyState();
    s.add(body({ mass: M_SUN }));
    // Earth on an orbit inclined 30° about +x: its plane normal is (0, −sin30°, cos30°).
    const v = 3e4, c = Math.cos(Math.PI / 6), n = Math.sin(Math.PI / 6);
    const earth = s.add(body({ x: AU, vy: v * c, vz: v * n, mass: M_EARTH }));
    const moon = s.add(body({ x: AU + 3.844e8, vy: v * c, vz: v * n, mass: 7.342e22 }));
    const parents = computeParents(s);
    expect(parents.get(moon)).toBe(earth);
    const out = velocityForSpeed(s, parents, moon, 1000);
    // ĥ × r̂ = (0, −sin30°, cos30°) × x̂ = (0, cos30°, sin30°).
    expect(out.vx).toBeCloseTo(0, 9);
    expect(out.vy - v * c).toBeCloseTo(1000 * c, 9);
    expect(out.vz - v * n).toBeCloseTo(1000 * n, 9);
  });

  it('from rest around the root, falls back to ẑ × r, then to x̂ × r when r is along z', () => {
    const s = new BodyState();
    s.add(body({ mass: M_SUN, vx: 5 }));
    const a = s.add(body({ x: AU, vx: 5, mass: M_EARTH }));
    const b = s.add(body({ z: AU, vx: 5, mass: M_EARTH }));
    const parents = computeParents(s);
    expect(velocityForSpeed(s, parents, a, 100)).toEqual({ vx: 5, vy: 100, vz: 0 });
    const vb = velocityForSpeed(s, parents, b, 100);
    expect([vb.vx, vb.vy, vb.vz]).toEqual([5, -100, 0]);
  });

  it('from rest, a circular speed gives a circular orbit', () => {
    const s = new BodyState();
    s.add(body({ mass: M_SUN }));
    const id = s.add(body({ x: 0.6 * AU, y: -0.8 * AU, mass: M_EARTH }));
    const parents = computeParents(s);
    const v = velocityForSpeed(s, parents, id, Math.sqrt((G * (M_SUN + M_EARTH)) / AU));
    s.setVelocity(id, v.vx, v.vy, v.vz);
    const el = inspectBody(s, parents, id)!.elements!;
    expect(el.e).toBeLessThan(1e-9);
    expect(el.i).toBeLessThan(1e-12);
  });

  it('rescales the frame velocity of a body with no parent', () => {
    const s = new BodyState();
    const id = s.add(body({ vx: 3, vy: 4, mass: M_SUN }));
    expect(velocityForSpeed(s, computeParents(s), id, 10)).toEqual({ vx: 6, vy: 8, vz: 0 });
  });

  it('rejects an invalid speed or unknown id', () => {
    const { s, ids, parents } = solarSystem();
    for (const bad of [-1, NaN, Infinity]) {
      expect(() => velocityForSpeed(s, parents, ids.get('Moon')!, bad)).toThrow(RangeError);
    }
    expect(() => velocityForSpeed(s, parents, 9999, 1)).toThrow(RangeError);
  });
});

describe('dominantBodyAt', () => {
  const pos = (s: BodyState, id: number): [number, number, number] => {
    const i = s.indexOf(id);
    return [s.x[i], s.y[i], s.z[i]];
  };

  it('picks the body with the smallest Hill sphere that contains the point, else the root', () => {
    const { s, ids, parents } = solarSystem();
    const [ex, ey, ez] = pos(s, ids.get('Earth')!);
    const [mx, my, mz] = pos(s, ids.get('Moon')!);
    const [jx, jy, jz] = pos(s, ids.get('Jupiter')!);
    // Earth's Hill sphere is ~1.5e9 m, the Moon's ~6e7 m.
    expect(dominantBodyAt(s, parents, ex + 1e8, ey, ez)).toBe(ids.get('Earth'));
    expect(dominantBodyAt(s, parents, mx + 1e7, my, mz)).toBe(ids.get('Moon'));
    expect(dominantBodyAt(s, parents, jx, jy + 1e10, jz)).toBe(ids.get('Jupiter'));
    expect(dominantBodyAt(s, parents, 40 * AU, 0, 0)).toBe(ids.get('Sun'));
    // Just outside Earth's sphere: the Sun.
    const ie = s.indexOf(ids.get('Earth')!), is = s.indexOf(ids.get('Sun')!);
    const d = Math.hypot(s.x[ie] - s.x[is], s.y[ie] - s.y[is], s.z[ie] - s.z[is]);
    const rH = hillRadius(d, s.mass[ie], s.mass[is]);
    expect(dominantBodyAt(s, parents, ex, ey, ez + 0.99 * rH)).toBe(ids.get('Earth'));
    expect(dominantBodyAt(s, parents, ex, ey, ez + 1.01 * rH)).toBe(ids.get('Sun'));
  });

  it('skips bodies the (stale) parents map lists but the state no longer has', () => {
    const { s, ids, parents } = solarSystem();
    const [mx, my, mz] = pos(s, ids.get('Moon')!);
    s.removeById(ids.get('Moon')!);
    expect(dominantBodyAt(s, parents, mx + 1e7, my, mz)).toBe(ids.get('Earth'));
  });

  it('falls back to the heaviest massive body when the root is gone, and null when there is none', () => {
    const { s, ids, parents } = solarSystem();
    s.removeById(ids.get('Sun')!);
    expect(dominantBodyAt(s, parents, 40 * AU, 0, 0)).toBe(ids.get('Jupiter'));
    const empty = new BodyState();
    empty.add(body({ mass: 0, kind: Kind.Test }));
    expect(dominantBodyAt(empty, new Map(), 0, 0, 0)).toBeNull();
  });
});

describe('hillRadius', () => {
  it('is the Hill radius capped at half the distance, as computeParents uses', () => {
    expect(hillRadius(AU, M_EARTH, M_SUN) / (AU * Math.cbrt(M_EARTH / (3 * M_SUN)))).toBeCloseTo(1, 14);
    expect(hillRadius(10, 1, 1)).toBe(5);
  });
});

describe('circularVelocity', () => {
  it('gives a circular orbit in the ecliptic around the root', () => {
    const s = new BodyState();
    const sun = s.add(body({ mass: M_SUN, vx: 7, vy: -3 }));
    const parents = computeParents(s);
    const v = circularVelocity(s, parents, sun, 0.6 * AU, -0.8 * AU, 0, M_EARTH);
    const id = s.add(body({ x: 0.6 * AU, y: -0.8 * AU, ...v, mass: M_EARTH }));
    const el = inspectBody(s, computeParents(s), id)!.elements!;
    // μ includes the new body's mass, so even a heavy body gets a circular relative orbit.
    expect(el.e).toBeLessThan(1e-9);
    expect(el.i).toBeLessThan(1e-12);
    expect(Math.abs(el.a / AU - 1)).toBeLessThan(1e-9);
  });

  it('uses μ = G(M + m), so an equal-mass companion also goes on a circular orbit', () => {
    const s = new BodyState();
    const a = s.add(body({ mass: M_SUN }));
    const parents = computeParents(s);
    const v = circularVelocity(s, parents, a, AU, 0, 0, M_SUN);
    expect(Math.hypot(v.vx, v.vy, v.vz)).toBeCloseTo(Math.sqrt((G * 2 * M_SUN) / AU), 6);
    const id = s.add(body({ x: AU, ...v, mass: M_SUN }));
    expect(inspectBody(s, computeParents(s), id)!.elements!.e).toBeLessThan(1e-9);
  });

  it('orbits a moon-hosting planet in the plane of the planet’s own orbit', () => {
    const s = new BodyState();
    s.add(body({ mass: M_SUN }));
    // Earth on an orbit inclined 30° about +x: its plane normal is (0, −sin30°, cos30°).
    const v = 3e4, c = Math.cos(Math.PI / 6), n = Math.sin(Math.PI / 6);
    const earth = s.add(body({ x: AU, vy: v * c, vz: v * n, mass: M_EARTH }));
    const parents = computeParents(s);
    const out = circularVelocity(s, parents, earth, AU + 1e8, 0, 0, 1e3);
    const speed = Math.sqrt((G * (M_EARTH + 1e3)) / 1e8);
    // ĥ × r̂ = (0, −sin30°, cos30°) × x̂ = (0, cos30°, sin30°).
    expect(out.vx).toBeCloseTo(0, 9);
    expect((out.vy - v * c) / (speed * c)).toBeCloseTo(1, 12);
    expect((out.vz - v * n) / (speed * n)).toBeCloseTo(1, 12);
  });

  it('falls back to x̂ × r on the pole, to the centre’s velocity at its centre, and to rest without a centre', () => {
    const s = new BodyState();
    const sun = s.add(body({ mass: M_SUN, vx: 5 }));
    const parents = computeParents(s);
    const pole = circularVelocity(s, parents, sun, 0, 0, AU, 0);
    const speed = Math.sqrt((G * M_SUN) / AU);
    expect(pole.vx).toBe(5);
    expect(pole.vy / -speed).toBeCloseTo(1, 12);
    expect(pole.vz).toBeCloseTo(0, 12);
    expect(circularVelocity(s, parents, sun, 0, 0, 0, 0)).toEqual({ vx: 5, vy: 0, vz: 0 });
    expect(circularVelocity(s, parents, null, AU, 0, 0, 0)).toEqual({ vx: 0, vy: 0, vz: 0 });
    expect(circularVelocity(s, parents, 9999, AU, 0, 0, 0)).toEqual({ vx: 0, vy: 0, vz: 0 });
  });
});
