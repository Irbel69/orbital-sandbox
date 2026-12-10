/**
 * The "sink-in" look of a merge (pure math, no Three.js). The physics merges two bodies the instant their
 * radii touch; the view keeps the absorbed body's visual as a ghost that moves from where it was last drawn
 * (relative to the survivor) into the survivor's centre, while the survivor's drawn radius grows from its old
 * radius to the merged one. Purely decorative: positions and radii in the simulation are untouched.
 */

/** Shortest and longest sink-in (ms of the merge clock, see `MergeClock`). */
export const MERGE_MIN_MS = 800;
export const MERGE_MAX_MS = 1500;
/** The Bezier control point lies this many start distances ahead along the approach direction. */
const APPROACH_REACH = 0.5;
/** The ghost shrinks over the last part of the animation, from this progress on. */
const SHRINK_FROM = 0.5;
/** At the end the ghost's radius is at most this fraction of the survivor's (pre-merge) radius: inside it. */
export const GHOST_END_FRACTION = 0.5;

type Vec3 = [number, number, number];

/**
 * Duration (ms) of a sink-in: longer when the absorbed body is large next to the survivor (a planet into a
 * planet), short for a pebble into a planet. Clamped to [MERGE_MIN_MS, MERGE_MAX_MS].
 */
export function mergeDurationMs(absorbedRadius: number, survivorRadius: number): number {
  const ratio = survivorRadius > 0 ? absorbedRadius / survivorRadius : 1;
  const r = Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : 1;
  return MERGE_MIN_MS + (MERGE_MAX_MS - MERGE_MIN_MS) * r;
}

/** Progress in [0, 1] after `elapsedMs` of a `durationMs` animation. */
export function mergeProgress(elapsedMs: number, durationMs: number): number {
  if (!(durationMs > 0)) return 1;
  return Math.min(1, Math.max(0, elapsedMs / durationMs));
}

/** Ease-out cubic: starts at full speed (the body keeps moving), slows into the centre. */
export function mergeEase(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return 1 - (1 - c) ** 3;
}

/**
 * The ghost's offset from the survivor's centre at progress `t`, written into `out`: a quadratic Bezier from
 * `start` (the last drawn offset) to the centre, its control point `APPROACH_REACH`·|start| ahead along `dir`
 * (the unit approach direction), so the motion leaves along the approach instead of turning at once.
 */
export function mergeOffset(out: Vec3, start: readonly number[], dir: readonly number[], t: number): Vec3 {
  const u = mergeEase(t);
  const reach = APPROACH_REACH * Math.hypot(start[0], start[1], start[2]);
  // B(u) = (1-u)² P0 + 2u(1-u) C + u² · 0
  const a = (1 - u) * (1 - u);
  const b = 2 * u * (1 - u);
  for (let k = 0; k < 3; k++) out[k] = a * start[k] + b * (start[k] + reach * dir[k]);
  return out;
}

/**
 * Unit approach direction from the absorbed body's last two drawn offsets (`prev` → `curr`); when it did not
 * move (paused, or only one frame), straight in towards the centre. Written into `out`.
 */
export function approachDirection(out: Vec3, curr: readonly number[], prev: readonly number[] | null): Vec3 {
  if (prev) {
    const dx = curr[0] - prev[0];
    const dy = curr[1] - prev[1];
    const dz = curr[2] - prev[2];
    const d = Math.hypot(dx, dy, dz);
    if (d > 0 && Number.isFinite(d)) {
      out[0] = dx / d;
      out[1] = dy / d;
      out[2] = dz / d;
      return out;
    }
  }
  const r = Math.hypot(curr[0], curr[1], curr[2]);
  if (r > 0) {
    out[0] = -curr[0] / r;
    out[1] = -curr[1] / r;
    out[2] = -curr[2] / r;
  } else {
    out[0] = out[1] = out[2] = 0;
  }
  return out;
}

/** The ghost's radius at end of the sink-in: its own, or `GHOST_END_FRACTION` of the survivor's if smaller. */
export function ghostEndRadius(absorbedRadius: number, survivorRadius: number): number {
  return Math.min(absorbedRadius, GHOST_END_FRACTION * survivorRadius);
}

/** The ghost's radius at progress `t`: its own until SHRINK_FROM, then a smoothstep to `endRadius`. */
export function ghostRadius(absorbedRadius: number, endRadius: number, t: number): number {
  const c = Math.min(1, Math.max(0, (t - SHRINK_FROM) / (1 - SHRINK_FROM)));
  const s = c * c * (3 - 2 * c);
  return absorbedRadius + (endRadius - absorbedRadius) * s;
}

/** The survivor's drawn radius at progress `t`, from its pre-merge radius `from` to the merged one `to`. */
export function tweenRadius(from: number, to: number, t: number): number {
  return from + (to - from) * mergeEase(t);
}

/**
 * Wall-clock milliseconds that run only while the simulated time moves: paused (the same frame time), the
 * sink-in freezes with the bodies. Large gaps (a hidden tab) count at most `maxStepMs`.
 */
export class MergeClock {
  ms = 0;
  private lastNow: number | null = null;
  private lastTime: number | null = null;

  constructor(private readonly maxStepMs = 100) {}

  /** Called once per rendered frame with the wall time `now` (ms) and the frame's simulated time. */
  advance(now: number, simTime: number): number {
    if (this.lastNow !== null && this.lastTime !== null && simTime !== this.lastTime) {
      this.ms += Math.min(this.maxStepMs, Math.max(0, now - this.lastNow));
    }
    this.lastNow = now;
    this.lastTime = simTime;
    return this.ms;
  }
}
