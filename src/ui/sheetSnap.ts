/**
 * Bottom sheets (the phone layout): the snap heights and where a drag settles. Pure; `Sheet.tsx` is the component.
 * Heights are px of sheet above its bottom edge; velocities are px/ms, positive when the sheet grows (the finger
 * moves up).
 */

export type SheetSnap = 'peek' | 'half' | 'full';

/** 'half' is this fraction of the room the sheet has. */
export const HALF_FRACTION = 0.55;
/** A release at least this fast (px/ms) is a flick: it moves one snap in its direction, however short. */
export const FLICK_PX_PER_MS = 0.5;
/** A slower release settles where it would be this much later (ms) at its speed, at the nearest snap. */
export const PROJECT_MS = 120;
/** Pulled past the top, the sheet follows the finger at this fraction (a rubber band). */
export const OVERDRAG = 0.25;

export interface SnapHeight {
  snap: SheetSnap;
  px: number;
}

const ORDER: readonly SheetSnap[] = ['peek', 'half', 'full'];

/**
 * The allowed snaps' heights, lowest first: 'full' is all the room (`availablePx`), 'half' a fraction of it,
 * 'peek' the measured `peekPx` (header and first actions). None exceeds the room; a snap that would not be
 * above the one below it is dropped (on a short landscape screen 'half' can be no taller than 'peek').
 */
export function snapHeights(snaps: readonly SheetSnap[], availablePx: number, peekPx: number): SnapHeight[] {
  const room = Math.max(0, availablePx);
  const px: Record<SheetSnap, number> = {
    peek: Math.min(room, Math.max(0, Math.round(peekPx))),
    half: Math.round(room * HALF_FRACTION),
    full: Math.round(room),
  };
  const out: SnapHeight[] = [];
  for (const snap of ORDER) {
    if (!snaps.includes(snap)) continue;
    const last = out[out.length - 1];
    if (last && px[snap] <= last.px) continue;
    out.push({ snap, px: px[snap] });
  }
  // A snap that was asked for but dropped resolves to the nearest kept one (see `heightOf`).
  return out;
}

/** The height of `snap`, or of the highest kept snap below it (dropped as too short), or the lowest. */
export function heightOf(heights: readonly SnapHeight[], snap: SheetSnap): number {
  const want = ORDER.indexOf(snap);
  let best = heights[0]?.px ?? 0;
  for (const h of heights) if (ORDER.indexOf(h.snap) <= want) best = h.px;
  return best;
}

/** The kept snap a requested one resolves to (see `heightOf`). */
export function resolveSnap(heights: readonly SnapHeight[], snap: SheetSnap): SheetSnap {
  const want = ORDER.indexOf(snap);
  let best = heights[0]?.snap ?? snap;
  for (const h of heights) if (ORDER.indexOf(h.snap) <= want) best = h.snap;
  return best;
}

/**
 * The height while dragging: the start height minus the finger's move down (`dy`, px), never below 0, and
 * past `maxPx` only by a rubber band.
 */
export function dragHeight(startPx: number, dy: number, maxPx: number): number {
  const h = startPx - dy;
  if (h > maxPx) return maxPx + (h - maxPx) * OVERDRAG;
  return Math.max(0, h);
}

/**
 * Where a released drag settles: a snap, or null to close (only if `closable`). A flick moves to the next
 * snap in its direction (down from the lowest: closes, or stays); a slow release goes to the snap nearest
 * the height projected PROJECT_MS ahead, and closes when that is below half the lowest snap.
 */
export function settleSnap(
  heights: readonly SnapHeight[], heightPx: number, velocity: number, closable: boolean,
): SheetSnap | null {
  if (heights.length === 0) return null;
  const lowest = heights[0];
  if (Math.abs(velocity) >= FLICK_PX_PER_MS) {
    if (velocity > 0) return (heights.find((h) => h.px > heightPx + 1) ?? heights[heights.length - 1]).snap;
    const below = [...heights].reverse().find((h) => h.px < heightPx - 1);
    if (below) return below.snap;
    return closable ? null : lowest.snap;
  }
  const projected = heightPx + velocity * PROJECT_MS;
  if (closable && projected < lowest.px / 2) return null;
  let best = lowest;
  for (const h of heights) if (Math.abs(h.px - projected) < Math.abs(best.px - projected)) best = h;
  return best.snap;
}

/** A tap on the handle: the next snap up, or back to the lowest from the top. */
export function nextSnap(heights: readonly SnapHeight[], current: SheetSnap): SheetSnap {
  const at = heights.findIndex((h) => h.snap === current);
  if (heights.length === 0) return current;
  return heights[(at + 1) % heights.length].snap;
}

/**
 * The release velocity (px/ms, positive = growing) from recent samples of the sheet's height: over the
 * last `windowMs` (a finger that stopped before lifting has no velocity).
 */
export function releaseVelocity(samples: readonly { t: number; px: number }[], windowMs = 80): number {
  if (samples.length < 2) return 0;
  const last = samples[samples.length - 1];
  let first = last;
  for (let i = samples.length - 2; i >= 0; i--) {
    if (last.t - samples[i].t > windowMs) break;
    first = samples[i];
  }
  const dt = last.t - first.t;
  return dt > 0 ? (last.px - first.px) / dt : 0;
}
