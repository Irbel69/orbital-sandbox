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
 * The body to pick at (x, y), among those within max(radiusPx, minRadiusPx) of their centre:
 * - When the click falls on drawn discs (within radiusPx), the front-most of them, F, hides everything
 *   behind it: only F and bodies in front of F (within reach) compete.
 * - Among the competitors, the centre nearest in pixels wins; on a tie, the one nearer the camera.
 * So a large planet in front beats a moon behind it whose centre is nearer the click, while a small moon
 * drawn in front of the planet can still be picked within the pick radius. Null when none is in reach.
 */
export function pickBody(
  candidates: readonly PickCandidate[], x: number, y: number, minRadiusPx = MIN_PICK_RADIUS_PX,
): number | null {
  let front: PickCandidate | null = null;
  for (const cand of candidates) {
    if (Math.hypot(cand.sx - x, cand.sy - y) <= cand.radiusPx && (front === null || cand.depth < front.depth)) {
      front = cand;
    }
  }
  let best: PickCandidate | null = null;
  let bestDist = Infinity;
  for (const cand of candidates) {
    if (front !== null && cand !== front && cand.depth >= front.depth) continue;
    const d = Math.hypot(cand.sx - x, cand.sy - y);
    if (d > Math.max(cand.radiusPx, minRadiusPx)) continue;
    if (d < bestDist || (d === bestDist && best !== null && cand.depth < best.depth)) {
      best = cand;
      bestDist = d;
    }
  }
  return best === null ? null : best.id;
}
