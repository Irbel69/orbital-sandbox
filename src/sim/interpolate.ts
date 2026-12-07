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

/**
 * Linear blend of positions between two frames, matched by id. Bodies absent from `curr` are dropped;
 * bodies new in `curr` use their latest position. Only `positions` is a new array: `ids`, `kinds` and
 * `radii` are the same arrays as in `curr`. The inputs are not modified.
 */
export function interpolateFrames(prev: FrameSnapshot | null, curr: FrameSnapshot, alpha: number): RenderFrame {
  const positions = new Float64Array(curr.positions);
  let time = curr.time;
  if (prev) {
    const a = Math.min(1, Math.max(0, alpha));
    time = prev.time + (curr.time - prev.time) * a;
    const prevIndex = new Map<number, number>();
    for (let i = 0; i < prev.count; i++) prevIndex.set(prev.ids[i], i);
    for (let i = 0; i < curr.count; i++) {
      const j = prevIndex.get(curr.ids[i]);
      if (j === undefined) continue;
      for (let k = 0; k < 3; k++) {
        const p0 = prev.positions[3 * j + k];
        positions[3 * i + k] = p0 + (curr.positions[3 * i + k] - p0) * a;
      }
    }
  }
  return { time, achievedWarp: curr.achievedWarp, count: curr.count, ids: curr.ids, kinds: curr.kinds, radii: curr.radii, positions };
}
