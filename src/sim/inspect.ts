import { G } from '../physics/constants';
import { stateToElements } from '../physics/kepler';
import type { BodyState } from '../physics/state';

/** id → parent id (null for the root), as computed by `computeParents`. */
export type Parents = ReadonlyMap<number, number | null>;

/** One body of the hierarchy, as posted: [id, parentId]. */
export type HierarchyEntry = [id: number, parentId: number | null];

/** Orbital elements relative to the parent, with the display rules applied. Lengths in m, angles in rad. */
export interface InspectElements {
  /** Semi-major axis; negative for a hyperbolic orbit. */
  a: number;
  e: number;
  i: number;
  /** Infinity for an unbound orbit. */
  period: number;
  /** NaN when the orbit is circular (e < 1e-6), where periapsis is undefined. */
  argPeri: number;
  node: number;
  /**
   * Elliptic: in [0, 2π). Hyperbolic or parabolic (e ≥ 1): in (−π, π], negative before periapsis.
   * Circular (e < 1e-6): the argument of latitude, measured from the node (or +x for an equatorial orbit).
   */
  trueAnomaly: number;
}

/** Derived data for the inspector. */
export interface InspectData {
  id: number;
  parentId: number | null;
  mass: number;
  radius: number;
  /** kg/m³; NaN when the radius is 0. */
  density: number;
  /** NaN without a parent. */
  distanceToParent: number;
  /** NaN without a parent. */
  speedRelParent: number;
  /** null without a parent (the root, or a test particle, which has no Hill parent). */
  elements: InspectElements | null;
}

/** Below this eccentricity the periapsis direction is numerical noise. */
const CIRCULAR_E = 1e-6;
const TAU = 2 * Math.PI;

/** Index of the parent of body `id` in `s`, or -1 if it has none or the parent no longer exists. */
function parentIndex(s: BodyState, parents: Parents, id: number): number {
  const pid = parents.get(id);
  return pid == null ? -1 : s.indexOf(pid);
}

/**
 * Inspection data for body `id`, or null if there is no such body. Elements come from `stateToElements`
 * relative to the parent with μ = G(m + M_parent). `parents` may be slightly stale: a parent that no
 * longer exists counts as none.
 */
export function inspectBody(s: BodyState, parents: Parents, id: number): InspectData | null {
  const i = s.indexOf(id);
  if (i < 0) return null;
  const mass = s.mass[i], radius = s.radius[i];
  const density = radius > 0 ? mass / ((4 / 3) * Math.PI * radius ** 3) : NaN;
  const p = parentIndex(s, parents, id);
  if (p < 0) {
    return { id, parentId: null, mass, radius, density, distanceToParent: NaN, speedRelParent: NaN, elements: null };
  }
  const rx = s.x[i] - s.x[p], ry = s.y[i] - s.y[p], rz = s.z[i] - s.z[p];
  const vx = s.vx[i] - s.vx[p], vy = s.vy[i] - s.vy[p], vz = s.vz[i] - s.vz[p];
  const el = stateToElements(rx, ry, rz, vx, vy, vz, G * (mass + s.mass[p]));
  let { argPeri, trueAnomaly } = el;
  if (el.e < CIRCULAR_E) {
    trueAnomaly = (argPeri + trueAnomaly) % TAU;
    argPeri = NaN;
  } else if (el.e >= 1 && trueAnomaly > Math.PI) {
    trueAnomaly -= TAU;
  }
  return {
    id,
    parentId: s.id[p],
    mass,
    radius,
    density,
    distanceToParent: Math.hypot(rx, ry, rz),
    speedRelParent: Math.hypot(vx, vy, vz),
    elements: { a: el.a, e: el.e, i: el.i, period: el.period, argPeri, node: el.node, trueAnomaly },
  };
}

/** The parents map as a list of [id, parentId] for posting, in the map's order. */
export function hierarchyOf(parents: Parents): HierarchyEntry[] {
  return Array.from(parents, ([id, parentId]) => [id, parentId]);
}
