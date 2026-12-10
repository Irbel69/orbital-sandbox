/** Pure math of the display overlays: grid spacing, orbit paths and habitable zones. */
import { AU } from '../physics/constants';
import { GM_SUN } from '../physics/ephemeris';
import { G } from '../physics/constants';
import type { OrbitShape } from '../sim/orbits';

export const M_SUN = GM_SUN / G;

/** Points of an orbit path (both conics). */
export const ORBIT_POINTS = 256;
/** A hyperbolic or parabolic path is drawn out to this many periapsis distances. */
export const HYPERBOLA_EXTENT = 3;

/**
 * Ring spacing of the grid for a camera `distance` (m) from its centre: a 1-2-5 × 10ⁿ step, the smallest
 * one of at least a quarter of the distance, so about four rings lie within the camera distance.
 */
export function gridStep(distance: number): number {
  const target = Math.max(distance, 1e-9) / 4;
  const decade = 10 ** Math.floor(Math.log10(target));
  for (const m of [1, 2, 5, 10]) if (m * decade >= target * (1 - 1e-12)) return m * decade;
  return 10 * decade;
}

/** Main-sequence luminosity in solar units, L/L☉ = (M/M☉)^3.5. */
export function luminosity(mass: number): number {
  return (Math.max(0, mass) / M_SUN) ** 3.5;
}

/** Heaviest main-sequence star (M☉ units × M_SUN); above it the mass-luminosity law means nothing. */
const MAX_STAR_MASS = 150 * M_SUN;

/** Whether a star of `mass` (kg) gets a habitable zone: main-sequence masses only (not a galaxy's core). */
export function hasHabitableZone(mass: number): boolean {
  return mass > 0 && mass <= MAX_STAR_MASS;
}

/** Habitable zone (m) for a star of luminosity `lSun` (solar units): 0.95 to 1.67 AU × √L. */
export function habitableZone(lSun: number): { inner: number; outer: number } {
  const k = Math.sqrt(Math.max(0, lSun));
  return { inner: 0.95 * AU * k, outer: 1.67 * AU * k };
}

/** True anomaly (rad) of the point `rel` (relative to the focus) on the orbit `o` (projected on its plane). */
export function trueAnomalyOf(o: OrbitShape, rel: readonly [number, number, number]): number {
  const cO = Math.cos(o.node), sO = Math.sin(o.node), ci = Math.cos(o.i), si = Math.sin(o.i);
  const x = rel[0] * cO + rel[1] * sO;
  const y = -rel[0] * sO * ci + rel[1] * cO * ci + rel[2] * si;
  return Math.atan2(y, x) - o.argPeri;
}

/**
 * Points (x, y, z per point, m, relative to the focus) of the conic `o`. An ellipse is closed: ORBIT_POINTS
 * points plus the first one again. A parabola or hyperbola is its near branch, the true anomaly running
 * between the two points at HYPERBOLA_EXTENT periapsis distances (always inside the asymptotes),
 * ORBIT_POINTS points. Writes into `out` (length ≥ 3·(ORBIT_POINTS + 1)) and returns the point count.
 * An ellipse starts at true anomaly `phase` (rad): put a point on the body, and the straight segments
 * between points (which cut inside a large orbit by up to a(1 − cos(π/ORBIT_POINTS))) do not miss it.
 */
export function orbitPoints(o: OrbitShape, out: Float32Array | Float64Array, phase = 0): number {
  const closed = o.e < 1;
  let from = closed ? phase : 0, span = 2 * Math.PI;
  if (!closed) {
    // r(ν) = p / (1 + e cos ν) = HYPERBOLA_EXTENT · q, with q = p / (1 + e).
    const c = (1 + o.e - HYPERBOLA_EXTENT) / (HYPERBOLA_EXTENT * o.e);
    const nuMax = Math.acos(Math.max(-1, Math.min(1, c)));
    from = -nuMax;
    span = 2 * nuMax;
  }
  const n = closed ? ORBIT_POINTS + 1 : ORBIT_POINTS;
  const steps = closed ? ORBIT_POINTS : ORBIT_POINTS - 1;
  const cO = Math.cos(o.node), sO = Math.sin(o.node), ci = Math.cos(o.i), si = Math.sin(o.i);
  for (let k = 0; k < n; k++) {
    const nu = from + (span * (k % (closed ? ORBIT_POINTS : n))) / steps;
    const r = o.p / (1 + o.e * Math.cos(nu));
    const u = o.argPeri + nu;
    const cu = Math.cos(u), su = Math.sin(u);
    out[3 * k] = r * (cO * cu - sO * su * ci);
    out[3 * k + 1] = r * (sO * cu + cO * su * ci);
    out[3 * k + 2] = r * su * si;
  }
  return n;
}

/** Opacity of a stable orbit line. */
export const ORBIT_ALPHA = 0.4;
/** The faintest an unstable orbit gets (still there, so the user sees that it exists). */
export const ORBIT_MIN_ALPHA = 0.04;
/**
 * The smoothed change per update at which an orbit line is drawn at half its opacity. The Moon, whose
 * geocentric elements the Sun perturbs by ~0.025 per update at 0.5 yr/s, keeps 80% of it.
 */
export const ORBIT_CHANGE_HALF = 0.05;
/** EMA weight of the newest change. */
export const ORBIT_CHANGE_EMA = 0.3;

/**
 * How much an orbit changed between two `orbits` updates: the relative change of the semi-latus rectum
 * plus the change of the eccentricity. A secularly perturbed planet changes by ~1e-5 per update; an orbit
 * in a chaotic system by 0.1 or more.
 */
export function orbitChange(a: OrbitShape, b: OrbitShape): number {
  const scale = Math.max(Math.abs(a.p), Math.abs(b.p));
  const dp = scale > 0 ? Math.abs(b.p - a.p) / scale : 0;
  return dp + Math.abs(b.e - a.e);
}

/** The smoothed change after one more update of `change` (`prev` null: the first one). */
export function smoothChange(prev: number | null, change: number): number {
  return prev === null ? change : prev + ORBIT_CHANGE_EMA * (change - prev);
}

/**
 * Opacity of an orbit line whose smoothed change per update is `s`: ORBIT_ALPHA when stable, fading
 * as 1 / (1 + (s / ORBIT_CHANGE_HALF)²), never below ORBIT_MIN_ALPHA. An orbit that changes every update
 * gets faint instead of flickering.
 */
export function orbitAlpha(s: number): number {
  const k = s / ORBIT_CHANGE_HALF;
  return Math.max(ORBIT_MIN_ALPHA, ORBIT_ALPHA / (1 + k * k));
}
