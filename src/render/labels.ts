/** Space between a body's drawn disc and its label, along each axis (px). */
export const LABEL_GAP_PX = 4;

/**
 * How far (px, both right and up) a label's bottom-left corner sits from the body's centre: just outside
 * the drawn disc of radius `radiusPx`, on its upper-right diagonal, but at most `maxPx`.
 */
export function labelOffsetPx(radiusPx: number, maxPx: number): number {
  const d = Math.SQRT1_2 * radiusPx + LABEL_GAP_PX;
  return Number.isFinite(d) ? Math.min(d, maxPx) : maxPx;
}
