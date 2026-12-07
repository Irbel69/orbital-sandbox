import { describe, expect, it } from 'vitest';
import { AU, DAY, G } from '../physics/constants';
import { computeParents } from '../physics/hill';
import { BodyState, Kind, type BodyInit } from '../physics/state';
import { solarSystemScenario } from '../scenarios/solarSystem';
import { hierarchyOf, inspectBody } from './inspect';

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
    const { ids, parents } = solarSystem();
    const entries = hierarchyOf(parents);
    expect(entries).toHaveLength(10);
    expect(entries).toContainEqual([ids.get('Sun'), null]);
    expect(entries).toContainEqual([ids.get('Moon'), ids.get('Earth')]);
    expect(new Map(entries)).toEqual(parents);
  });
});
