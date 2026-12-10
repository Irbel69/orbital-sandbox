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

/** A new Hill parent must win this many orbits updates in a row before the orbit display follows it. */
export const PARENT_CONFIRM = 3;

/** True if body index `i` is bound to body index `p` (two-body energy below zero). */
export function isBound(s: BodyState, i: number, p: number): boolean {
  const r = Math.hypot(s.x[i] - s.x[p], s.y[i] - s.y[p], s.z[i] - s.z[p]);
  if (!(r > 0)) return false;
  const v2 = (s.vx[i] - s.vx[p]) ** 2 + (s.vy[i] - s.vy[p]) ** 2 + (s.vz[i] - s.vz[p]) ** 2;
  return v2 / 2 - (G * (s.mass[i] + s.mass[p])) / r < 0;
}

/**
 * Hysteresis on the parents the orbit lines are drawn around. In a chaotic system the Hill parent can flip
 * between two attractors every update, and each flip redraws the orbit around the other one. The parent
 * shown changes only when a new one has been the Hill parent for PARENT_CONFIRM updates in a row, or at once
 * when the old one is gone, or when the body is no longer bound to the old one but is to the new one (it is
 * clearly the new one's). A body seen for the first time takes its parent at once.
 */
export class ParentHysteresis {
  private readonly shown = new Map<number, number | null>();
  private readonly pending = new Map<number, { parent: number | null; count: number }>();

  /**
   * The parents to draw for the Hill parents `raw` of this update. `exists(id)` says whether a body still
   * exists; `bound(id, parentId)` whether body `id` is bound to `parentId` (both exist).
   */
  update(
    raw: Parents, exists: (id: number) => boolean, bound: (id: number, parentId: number) => boolean,
  ): Map<number, number | null> {
    const out = new Map<number, number | null>();
    for (const [id, parent] of raw) {
      const cur = this.shown.get(id);
      let next: number | null = cur === undefined ? parent : cur;
      if (cur === undefined || cur === parent) {
        next = parent;
        this.pending.delete(id);
      } else if (cur !== null && !exists(cur)) {
        next = parent;
      } else if (cur !== null && parent !== null && !bound(id, cur) && bound(id, parent)) {
        next = parent;
      } else {
        const p = this.pending.get(id);
        const count = p && p.parent === parent ? p.count + 1 : 1;
        if (count >= PARENT_CONFIRM) next = parent;
        else this.pending.set(id, { parent, count });
      }
      if (next === parent) this.pending.delete(id);
      this.shown.set(id, next);
      out.set(id, next);
    }
    for (const id of this.shown.keys()) {
      if (!raw.has(id)) {
        this.shown.delete(id);
        this.pending.delete(id);
      }
    }
    return out;
  }

  reset(): void {
    this.shown.clear();
    this.pending.clear();
  }
}
