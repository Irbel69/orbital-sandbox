import { G } from '../physics/constants';
import { hillRadius } from '../physics/hill';
import { stateToElements } from '../physics/kepler';
import { Kind, type BodyState } from '../physics/state';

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
  /** Position lock (the body stays in place). */
  locked: boolean;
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
  const mass = s.mass[i], radius = s.radius[i], locked = s.locked[i] === 1;
  const density = radius > 0 ? mass / ((4 / 3) * Math.PI * radius ** 3) : NaN;
  const p = parentIndex(s, parents, id);
  if (p < 0) {
    return {
      id, parentId: null, mass, radius, locked, density, distanceToParent: NaN, speedRelParent: NaN, elements: null,
    };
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
    locked,
    density,
    distanceToParent: Math.hypot(rx, ry, rz),
    speedRelParent: Math.hypot(vx, vy, vz),
    elements: { a: el.a, e: el.e, i: el.i, period: el.period, argPeri, node: el.node, trueAnomaly },
  };
}

/**
 * The parents map as a list of [id, parentId] for posting, ordered by distance to the parent (the root
 * first), so the children of every body come nearest first. Entries whose body or parent is missing from
 * `s` (the map may be stale) come last, in the map's order (the sort is stable).
 */
export function hierarchyOf(s: BodyState, parents: Parents): HierarchyEntry[] {
  const keyed = Array.from(parents, ([id, parentId]) => {
    const i = s.indexOf(id);
    let key = Infinity;
    if (i >= 0 && parentId === null) key = -Infinity;
    else if (i >= 0 && parentId !== null) {
      const p = s.indexOf(parentId);
      if (p >= 0) key = Math.hypot(s.x[i] - s.x[p], s.y[i] - s.y[p], s.z[i] - s.z[p]);
    }
    return { entry: [id, parentId] as HierarchyEntry, key };
  });
  // Infinity - Infinity is NaN: compare instead of subtracting.
  keyed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return keyed.map((k) => k.entry);
}

/** True if both hierarchies list the same [id, parentId] pairs in the same order. */
export function sameHierarchy(a: readonly HierarchyEntry[], b: readonly HierarchyEntry[]): boolean {
  if (a.length !== b.length) return false;
  for (let k = 0; k < a.length; k++) if (a[k][0] !== b[k][0] || a[k][1] !== b[k][1]) return false;
  return true;
}

type Vec = [number, number, number];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec) => Math.hypot(a[0], a[1], a[2]);
/** Below this |â × b̂| two directions count as parallel. */
const PARALLEL = 1e-9;

/** Unit normal of the orbit of body index `p` around its own parent, or null if it has none or is radial. */
function orbitNormal(s: BodyState, parents: Parents, p: number): Vec | null {
  const g = parentIndex(s, parents, s.id[p]);
  if (g < 0) return null;
  const h = cross(
    [s.x[p] - s.x[g], s.y[p] - s.y[g], s.z[p] - s.z[g]],
    [s.vx[p] - s.vx[g], s.vy[p] - s.vy[g], s.vz[p] - s.vz[g]],
  );
  const n = norm(h);
  return n > 0 ? [h[0] / n, h[1] / n, h[2] / n] : null;
}

/**
 * A prograde direction (not normalized) for a body at offset `r` from body index `p` (or from the origin
 * when p < 0): ĥ × r with ĥ the normal of p's own orbit around its parent (so a moon joins its planet's
 * plane); if p has no orbit (it is the root) or ĥ ∥ r, ẑ × r (the ecliptic); if r ∥ ẑ, x̂ × r. Null if r is 0.
 */
function progradeDirection(s: BodyState, parents: Parents, p: number, r: Vec): Vec | null {
  const rLen = norm(r);
  if (!(rLen > 0)) return null;
  const h = p < 0 ? null : orbitNormal(s, parents, p);
  const candidates = [...(h ? [h] : []), [0, 0, 1] as Vec, [1, 0, 0] as Vec];
  for (const axis of candidates) {
    const c = cross(axis, r);
    if (norm(c) > PARALLEL * rLen) return c;
  }
  return null;
}

/**
 * The velocity body `id` should get so that its speed relative to its parent is `speed` (m/s).
 * The relative velocity keeps its direction. If it is zero, the body is sent prograde on a circular
 * course (see `progradeDirection`); if r is 0, along +x.
 * Without a parent the velocity in the simulation frame is rescaled.
 * Throws RangeError for an unknown id or a speed that is not finite and ≥ 0.
 */
export function velocityForSpeed(
  s: BodyState, parents: Parents, id: number, speed: number,
): { vx: number; vy: number; vz: number } {
  if (!(Number.isFinite(speed) && speed >= 0)) throw new RangeError(`speed must be finite and >= 0, got ${speed}`);
  const i = s.indexOf(id);
  if (i < 0) throw new RangeError(`no body with id ${id}`);
  const p = parentIndex(s, parents, id);
  const base: Vec = p < 0 ? [0, 0, 0] : [s.vx[p], s.vy[p], s.vz[p]];
  let dir: Vec = [s.vx[i] - base[0], s.vy[i] - base[1], s.vz[i] - base[2]];
  if (norm(dir) === 0) {
    const r: Vec = p < 0 ? [s.x[i], s.y[i], s.z[i]] : [s.x[i] - s.x[p], s.y[i] - s.y[p], s.z[i] - s.z[p]];
    dir = progradeDirection(s, parents, p, r) ?? [1, 0, 0];
  }
  const k = speed / norm(dir);
  return { vx: base[0] + dir[0] * k, vy: base[1] + dir[1] * k, vz: base[2] + dir[2] * k };
}

/**
 * The body that dominates the point (x, y, z): of the massive bodies in `parents` that still exist, the
 * one with the smallest Hill sphere containing the point (the same rule as `computeParents`, with the
 * Hill radii recomputed from the current positions); else the root. `parents` may be stale: bodies it lists
 * that are gone are skipped, and if the root is gone the heaviest massive body is the fallback.
 * Returns its id, or null if there is no massive body.
 */
export function dominantBodyAt(s: BodyState, parents: Parents, x: number, y: number, z: number): number | null {
  let best: number | null = null;
  let bestHill = Infinity;
  let root: number | null = null;
  for (const [id, parentId] of parents) {
    const i = s.indexOf(id);
    if (i < 0) continue;
    if (parentId === null) {
      root = id;
      continue;
    }
    const p = s.indexOf(parentId);
    if (p < 0) continue;
    const d = Math.hypot(s.x[i] - s.x[p], s.y[i] - s.y[p], s.z[i] - s.z[p]);
    const hill = hillRadius(d, s.mass[i], s.mass[p]);
    if (hill < bestHill && Math.hypot(x - s.x[i], y - s.y[i], z - s.z[i]) < hill) {
      best = id;
      bestHill = hill;
    }
  }
  if (best !== null) return best;
  if (root !== null) return root;
  let heaviest = -1;
  for (let i = 0; i < s.count; i++) {
    if (s.kind[i] === Kind.Massive && (heaviest < 0 || s.mass[i] > s.mass[heaviest])) heaviest = i;
  }
  return heaviest < 0 ? null : s.id[heaviest];
}

/**
 * The velocity for a new body of mass `mass` at (x, y, z) to orbit body `centerId` on a circular orbit:
 * the centre's velocity plus √(G(M + m)/r) along the prograde direction (see `progradeDirection`: the
 * centre's own orbit plane, else the ecliptic). G(M + m), not GM, so the relative orbit is circular even
 * for a heavy body. Without a centre (null or gone) the body is at rest; at the centre itself it moves
 * with the centre.
 */
export function circularVelocity(
  s: BodyState, parents: Parents, centerId: number | null, x: number, y: number, z: number, mass: number,
): { vx: number; vy: number; vz: number } {
  const c = centerId === null ? -1 : s.indexOf(centerId);
  if (c < 0) return { vx: 0, vy: 0, vz: 0 };
  const r: Vec = [x - s.x[c], y - s.y[c], z - s.z[c]];
  const dir = progradeDirection(s, parents, c, r);
  if (!dir) return { vx: s.vx[c], vy: s.vy[c], vz: s.vz[c] };
  const k = Math.sqrt((G * (s.mass[c] + mass)) / norm(r)) / norm(dir);
  return { vx: s.vx[c] + dir[0] * k, vy: s.vy[c] + dir[1] * k, vz: s.vz[c] + dir[2] * k };
}
