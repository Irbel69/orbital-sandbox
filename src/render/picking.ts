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

/** The hover ring stands this far outside the body's drawn disc, and is never smaller than the minimum. */
export const HOVER_RING_GAP_PX = 4;
export const HOVER_RING_MIN_PX = 10;
/** The ring fades out while the disc's radius grows from FADE_START to FADE_END of the smaller viewport side. */
export const HOVER_RING_FADE_START = 0.25;
export const HOVER_RING_FADE_END = 0.4;

/**
 * The hover ring around a body drawn `radiusPx` in radius, on a viewport whose smaller side is `viewMinPx`:
 * its radius (px) and opacity. With the camera very close the body fills the view, and a ring around it
 * would only frame the screen: it fades out.
 */
export function hoverRing(radiusPx: number, viewMinPx: number): { radius: number; opacity: number } {
  const radius = Math.max(radiusPx + HOVER_RING_GAP_PX, HOVER_RING_MIN_PX);
  const f = radiusPx / Math.max(1, viewMinPx);
  const t = (f - HOVER_RING_FADE_START) / (HOVER_RING_FADE_END - HOVER_RING_FADE_START);
  return { radius, opacity: Math.min(1, Math.max(0, 1 - t)) };
}
