import { BodyState, Kind } from './state';

/**
 * Gravitational parent of every massive body (id → parent id, or null for the root).
 * Bodies are processed from heaviest to lightest. A body's parent is the heavier body with the
 * smallest Hill sphere that contains it, r_H = d(parent) · ∛(m / 3M_parent). The root's sphere is
 * infinite, so the root is the fallback.
 */
export function computeParents(s: BodyState): Map<number, number | null> {
  const order: number[] = [];
  for (let i = 0; i < s.count; i++) if (s.kind[i] === Kind.Massive) order.push(i);
  order.sort((a, b) => s.mass[b] - s.mass[a]);

  const parents = new Map<number, number | null>();
  const hill = new Float64Array(s.count);
  const dist = (i: number, j: number) => Math.hypot(s.x[i] - s.x[j], s.y[i] - s.y[j], s.z[i] - s.z[j]);

  order.forEach((i, rank) => {
    if (rank === 0) {
      parents.set(s.id[i], null);
      hill[i] = Infinity;
      return;
    }
    let best = order[0];
    for (let r = 1; r < rank; r++) {
      const j = order[r];
      if (dist(i, j) < hill[j] && hill[j] < hill[best]) best = j;
    }
    parents.set(s.id[i], s.id[best]);
    hill[i] = dist(i, best) * Math.cbrt(s.mass[i] / (3 * s.mass[best]));
  });
  return parents;
}
