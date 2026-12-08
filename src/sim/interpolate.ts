import type { FrameSnapshot } from './protocol';

export interface RenderFrame {
  time: number;
  achievedWarp: number;
  count: number;
  ids: Uint32Array;
  kinds: Uint8Array;
  radii: Float64Array;
  positions: Float64Array;
}

/**
 * How far to blend from the previous frame to the latest one at wall time `now`. Display runs one frame
 * interval behind the worker, so the blend fraction goes from 0 to 1 over one interval after the latest
 * frame arrives.
 */
export function alphaFor(now: number, prevAt: number, currAt: number): number {
  if (currAt <= prevAt) return 1;
  return Math.min(1, Math.max(0, (now - currAt) / (currAt - prevAt)));
}

/** Below this sine of the angle the offsets are (anti)parallel and the arc is not defined: blend linearly. */
const MIN_SIN = 1e-6;
/**
 * Beyond this angle between the offsets (a frame spans more than a third of an orbit) the shorter arc may be
 * the wrong way round (backwards past 180°), so the offset is blended linearly.
 */
const MAX_ARC = (2 * Math.PI) / 3;

/**
 * Blends two offsets from a parent along the arc between them: the direction rotates uniformly through the
 * angle between them, the length blends linearly. A circular orbit stays on its circle, where a linear
 * blend cuts the chord. Writes into `out` at `o`.
 */
function arcBlend(
  x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, a: number, out: Float64Array, o: number,
): boolean {
  const r0 = Math.hypot(x0, y0, z0);
  const r1 = Math.hypot(x1, y1, z1);
  if (r0 === 0 || r1 === 0) return false;
  // atan2(|a × b|, a · b): accurate at every angle, where acos loses precision near 0 and π.
  const cx = y0 * z1 - z0 * y1;
  const cy = z0 * x1 - x0 * z1;
  const cz = x0 * y1 - y0 * x1;
  const theta = Math.atan2(Math.hypot(cx, cy, cz), x0 * x1 + y0 * y1 + z0 * z1);
  const sin = Math.sin(theta);
  if (sin < MIN_SIN || theta > MAX_ARC) return false;
  const r = r0 + (r1 - r0) * a;
  const w0 = (Math.sin((1 - a) * theta) / sin) * (r / r0);
  const w1 = (Math.sin(a * theta) / sin) * (r / r1);
  out[o] += w0 * x0 + w1 * x1;
  out[o + 1] += w0 * y0 + w1 * y1;
  out[o + 2] += w0 * z0 + w1 * z1;
  return true;
}

/**
 * Blend of positions between two frames, matched by id. Bodies absent from `curr` are dropped; bodies new
 * in `curr` use their latest position. Only `positions` is a new array: `ids`, `kinds` and `radii` are the
 * same arrays as in `curr`. The inputs are not modified.
 *
 * With `parents` (body id → parent id, from the hierarchy), a body whose parent is in both frames is
 * blended relative to it: the parent's blended position plus the offset blended along the arc
 * (`arcBlend`), recursively up the hierarchy. At high warp a frame can span a large part of a moon's orbit,
 * and a linear blend would pull it inside the orbit, towards its parent. Everything else, and an offset of
 * zero length, a near-zero angle or an angle above 120° (a frame spanning more than a third of an orbit, where
 * the shorter arc could run backwards), is blended linearly. Both ends are exact for any parent map, so a
 * stale hierarchy (it is sent at most every 500 ms) only changes the path between frames.
 */
export function interpolateFrames(
  prev: FrameSnapshot | null, curr: FrameSnapshot, alpha: number, parents?: ReadonlyMap<number, number | null>,
): RenderFrame {
  const positions = new Float64Array(curr.positions);
  let time = curr.time;
  if (prev) {
    const a = Math.min(1, Math.max(0, alpha));
    time = prev.time + (curr.time - prev.time) * a;
    const prevIndex = new Map<number, number>();
    for (let i = 0; i < prev.count; i++) prevIndex.set(prev.ids[i], i);
    let currIndex: Map<number, number> | null = null;
    // 0: not blended yet, 1: in progress (a cycle in a stale hierarchy ends there), 2: done.
    let state: Uint8Array | null = null;
    if (parents && parents.size > 0) {
      currIndex = new Map();
      for (let i = 0; i < curr.count; i++) currIndex.set(curr.ids[i], i);
      state = new Uint8Array(curr.count);
    }
    const p0 = prev.positions;
    const p1 = curr.positions;
    const blend = (i: number): void => {
      if (state) {
        if (state[i] !== 0) return;
        state[i] = 1;
      }
      const j = prevIndex.get(curr.ids[i]);
      if (j !== undefined) {
        const pid = parents?.get(curr.ids[i]);
        const pi = pid == null || !currIndex ? undefined : currIndex.get(pid);
        const pj = pid == null ? undefined : prevIndex.get(pid);
        let done = false;
        if (pi !== undefined && pj !== undefined && state && state[pi] !== 1) {
          blend(pi);
          positions[3 * i] = positions[3 * pi];
          positions[3 * i + 1] = positions[3 * pi + 1];
          positions[3 * i + 2] = positions[3 * pi + 2];
          done = arcBlend(
            p0[3 * j] - p0[3 * pj], p0[3 * j + 1] - p0[3 * pj + 1], p0[3 * j + 2] - p0[3 * pj + 2],
            p1[3 * i] - p1[3 * pi], p1[3 * i + 1] - p1[3 * pi + 1], p1[3 * i + 2] - p1[3 * pi + 2],
            a, positions, 3 * i,
          );
        }
        if (!done) {
          for (let k = 0; k < 3; k++) {
            const x0 = p0[3 * j + k];
            positions[3 * i + k] = x0 + (p1[3 * i + k] - x0) * a;
          }
        }
      }
      if (state) state[i] = 2;
    };
    for (let i = 0; i < curr.count; i++) blend(i);
  }
  return { time, achievedWarp: curr.achievedWarp, count: curr.count, ids: curr.ids, kinds: curr.kinds, radii: curr.radii, positions };
}
