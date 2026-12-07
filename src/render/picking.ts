/** A body projected to the screen, in CSS pixels relative to the canvas. */
export interface PickCandidate {
  id: number;
  sx: number;
  sy: number;
  /** Displayed radius on screen (px). */
  radiusPx: number;
  /** Normalized device depth (smaller is nearer); breaks ties between overlapping bodies. */
  depth: number;
}

/** Bodies drawn smaller than this still catch a click within this many pixels of their centre. */
export const MIN_PICK_RADIUS_PX = 12;

/**
 * The body whose centre is nearest to (x, y) in pixels, among those within max(radiusPx, minRadiusPx);
 * on a tie the one nearer the camera. Null when none is in reach.
 */
export function pickBody(
  candidates: readonly PickCandidate[], x: number, y: number, minRadiusPx = MIN_PICK_RADIUS_PX,
): number | null {
  let best: PickCandidate | null = null;
  let bestDist = Infinity;
  for (const cand of candidates) {
    const d = Math.hypot(cand.sx - x, cand.sy - y);
    if (d > Math.max(cand.radiusPx, minRadiusPx)) continue;
    if (d < bestDist || (d === bestDist && best !== null && cand.depth < best.depth)) {
      best = cand;
      bestDist = d;
    }
  }
  return best === null ? null : best.id;
}
