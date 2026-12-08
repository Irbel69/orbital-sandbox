import type { RenderFrame } from '../sim/interpolate';

/**
 * The body to focus when the focused one has vanished (merged or removed). Frames carry no masses, so the
 * largest radius present stands in for "most massive"; the first wins a tie. Null if no body is eligible.
 */
export function fallbackFocus(
  frame: Pick<RenderFrame, 'count' | 'ids' | 'radii'>, eligible: (id: number) => boolean = () => true,
): number | null {
  let best: number | null = null;
  let bestRadius = -Infinity;
  for (let i = 0; i < frame.count; i++) {
    const id = frame.ids[i];
    if (frame.radii[i] > bestRadius && eligible(id)) {
      best = id;
      bestRadius = frame.radii[i];
    }
  }
  return best;
}
