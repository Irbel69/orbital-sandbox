/**
 * The "sink-in" look of a merge (pure math, no Three.js). The physics merges two bodies the instant their
 * radii touch; the view keeps the absorbed body's visual as a ghost that sinks from contact into the
 * survivor's centre, while the survivor's drawn radius grows from its old radius to the merged one. Purely
 * decorative: positions and radii in the simulation are untouched.
 */

/** Shortest and longest sink-in (ms of the merge clock, see `MergeClock`). */
export const MERGE_MIN_MS = 1200;
export const MERGE_MAX_MS = 3500;
/** The sink speeds up from rest over this first part of the animation, then moves inward at a steady speed. */
const RAMP = 0.3;
/** The ghost keeps its full size until this progress (it is already well inside by then), then shrinks. */
const SHRINK_FROM = 0.85;
/** At the end the ghost's radius is at most this fraction of the survivor's (pre-merge) radius: inside it. */
export const GHOST_END_FRACTION = 0.5;
/** While a survivor's sink-in plays, its impact flashes are this much smaller and dimmer, at the contact rim. */
export const SINK_FLASH_SIZE = 0.4;
export const SINK_FLASH_ALPHA = 0.45;

type Vec3 = [number, number, number];

/**
 * Duration (ms) of a sink-in: longer when the absorbed body is large next to the survivor (Mars into Earth,
 * ratio 0.53: about 2.4 s), short for a pebble into a planet. Clamped to [MERGE_MIN_MS, MERGE_MAX_MS].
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

/**
 * Fraction of the way in at progress `t`: starts at rest (the on-screen approach speed, huge at high warp, is
 * not carried over), accelerates evenly over the first RAMP, then sinks at a steady speed to the centre. Most
 * of the time is spent with the ghost part in, part out.
 */
export function mergeEase(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  const v = 1 / (1 - RAMP / 2); // the steady speed, so that the curve ends at exactly 1
  return c < RAMP ? (v * c * c) / (2 * RAMP) : v * (RAMP / 2 + (c - RAMP));
}

/**
 * Where the sink starts, written into `out`: the last drawn offset from the survivor's centre, brought in to
 * the contact distance `contact` (sum of the radii) if it is farther. The display runs a frame behind the
 * simulation, so at high warp the body was last drawn well short of the contact the physics merged at.
 */
export function sinkStart(out: Vec3, drawn: readonly number[], contact: number): Vec3 {
  const d = Math.hypot(drawn[0], drawn[1], drawn[2]);
  const k = d > contact && d > 0 ? contact / d : 1;
  out[0] = drawn[0] * k;
  out[1] = drawn[1] * k;
  out[2] = drawn[2] * k;
  return out;
}

/** The ghost's offset from the survivor's centre at progress `t`, written into `out`: straight in from `start`. */
export function mergeOffset(out: Vec3, start: readonly number[], t: number): Vec3 {
  const k = 1 - mergeEase(t);
  out[0] = start[0] * k;
  out[1] = start[1] * k;
  out[2] = start[2] * k;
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
