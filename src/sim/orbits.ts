import { G } from '../physics/constants';
import { stateToElements } from '../physics/kepler';
import { Kind, type BodyState } from '../physics/state';
import type { Parents } from './inspect';

/** The shape and orientation of an osculating orbit. Lengths in m, angles in rad. */
export interface OrbitShape {
  /** Semi-latus rectum h²/μ: well defined for every conic, parabolas included (0 for a radial orbit). */
  p: number;
  e: number;
  i: number;
  node: number;
  argPeri: number;
}

/** One massive body for the orbit and habitable-zone overlays. */
export interface OrbitInfo {
  id: number;
  parentId: number | null;
  mass: number;
  /** Relative to the parent, with μ = G(m + M_parent); null without a parent. */
  orbit: OrbitShape | null;
}

/**
 * The osculating orbit of every massive body around its Hill parent (`parents` may be slightly stale: a
 * parent that no longer exists counts as none).
 */
export function computeOrbits(s: BodyState, parents: Parents): OrbitInfo[] {
  const out: OrbitInfo[] = [];
  for (let i = 0; i < s.count; i++) {
    if (s.kind[i] !== Kind.Massive) continue;
    const id = s.id[i];
    const pid = parents.get(id) ?? null;
    const p = pid === null ? -1 : s.indexOf(pid);
    if (p < 0) {
      out.push({ id, parentId: null, mass: s.mass[i], orbit: null });
      continue;
    }
    const rx = s.x[i] - s.x[p], ry = s.y[i] - s.y[p], rz = s.z[i] - s.z[p];
    const vx = s.vx[i] - s.vx[p], vy = s.vy[i] - s.vy[p], vz = s.vz[i] - s.vz[p];
    const mu = G * (s.mass[i] + s.mass[p]);
    const el = stateToElements(rx, ry, rz, vx, vy, vz, mu);
    const h2 = (ry * vz - rz * vy) ** 2 + (rz * vx - rx * vz) ** 2 + (rx * vy - ry * vx) ** 2;
    out.push({
      id, parentId: pid, mass: s.mass[i],
      orbit: { p: h2 / mu, e: el.e, i: el.i, node: el.node, argPeri: el.argPeri },
    });
  }
  return out;
}
