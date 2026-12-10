import { Kind, type BodyState } from '../physics/state';
import type { Parents } from './inspect';

/**
 * The frame of the orbit trails: 'origin' (the simulation's world frame, so a star that moves shows it),
 * 'parent' (each body relative to its Hill parent), 'focus' (relative to the locked body) or 'off'.
 */
export type TrailMode = 'off' | 'origin' | 'parent' | 'focus';

/** Values per record: id, time (s), reference id (0: the world origin), x, y, z (m, relative to the reference). */
export const TRAIL_RECORD = 6;
/** The smallest turn of the velocity between two points (rad): about 720 points per circular orbit. */
export const TRAIL_MIN_TURN = (0.5 * Math.PI) / 180;
/** The largest turn the threshold widens to (rad), however fast the body goes round. */
export const TRAIL_MAX_TURN = (8 * Math.PI) / 180;
/** Points the main thread keeps per trail (`TrailLine`'s ring): about one orbit at 0.5° per point. */
export const TRAIL_CAPACITY = 720;
/**
 * At most this many points per body per tick (a tick is one frame of the worker, 60 Hz): a quarter of the
 * ring, so one frame never pushes out more than a quarter of a trail, and a trail always spans at least the
 * last four frames (more points per frame would only be drawn once and dropped).
 */
export const TRAIL_TICK_CAP = TRAIL_CAPACITY / 4;
/** A body that does not turn (a straight path, or at rest) still records a point this many steps apart. */
export const TRAIL_MAX_GAP_STEPS = 64;
/** The threshold for the next tick spreads the turn of the last one over this share of the cap. */
const TARGET_SHARE = 0.8;

interface Track {
  ref: number;
  /** The velocity (in the trail's frame) at the last point. */
  vx: number;
  vy: number;
  vz: number;
  /** Steps since the last point. */
  gap: number;
  /** Points this tick. */
  count: number;
  /** The turn (rad) between the points recorded this tick, summed. */
  turned: number;
  /** The current threshold (rad) and its cosine. */
  turn: number;
  cosTurn: number;
  /** Sampled during the current tick. */
  seen: boolean;
}

export interface TrailSamplerOptions {
  /** Bodies that never get a trail (point bodies). */
  exclude?: (id: number) => boolean;
}

/**
 * Samples orbit trails in the worker, after every physics step, so they stay smooth at any warp (one
 * point per rendered frame made a triangle of Mercury's orbit at high warp).
 *
 * A trailed body (massive, not excluded, not the reference itself) records a point when its velocity in the
 * trail's frame has turned by the threshold since its last point: dense where the path bends, sparse where
 * it is straight. A body that does not turn records one every TRAIL_MAX_GAP_STEPS steps. Each body records at
 * most TRAIL_TICK_CAP points per tick (the points due beyond it still count their turn, but are not kept).
 * After each tick (`endTick`) the threshold is set so that the turn of that tick would take TARGET_SHARE of
 * the cap (at least TRAIL_MIN_TURN, at most TRAIL_MAX_TURN), which keeps the transfer bounded at any warp.
 */
export class TrailSampler {
  private mode: TrailMode = 'off';
  private focusId: number | null = null;
  private epochValue = 0;
  private readonly tracks = new Map<number, Track>();
  private buf = new Float64Array(TRAIL_RECORD * 256);
  private n = 0;
  /** A sample ran during the current tick (so tracks not seen in it belong to bodies that are gone). */
  private sampled = false;
  private readonly exclude: (id: number) => boolean;

  constructor(opts: TrailSamplerOptions = {}) {
    this.exclude = opts.exclude ?? (() => false);
  }

  /** The epoch of the current configuration (sent with the records, so stale ones can be dropped). */
  get epoch(): number {
    return this.epochValue;
  }

  /** A new mode or focus: every trail starts over. */
  configure(mode: TrailMode, focusId: number | null, epoch: number): void {
    this.mode = mode;
    this.focusId = focusId;
    this.epochValue = epoch;
    this.reset();
  }

  /** The state jumped (load, undo, rewind): forget the tracks and the records not taken yet. */
  reset(): void {
    this.tracks.clear();
    this.n = 0;
    this.sampled = false;
  }

  /** The bodies tracked (for tests). */
  get trackCount(): number {
    return this.tracks.size;
  }

  /** Called after every step: records the points that are due. `parents` may be slightly stale. */
  sample(s: BodyState, time: number, parents: Parents): void {
    const mode = this.mode;
    if (mode === 'off') return;
    this.sampled = true;
    let fi = -1;
    if (mode === 'focus') {
      fi = this.focusId === null ? -1 : s.indexOf(this.focusId);
      if (fi < 0) return;
    }
    for (let i = 0; i < s.count; i++) {
      if (s.kind[i] !== Kind.Massive) continue;
      const id = s.id[i];
      if (this.exclude(id)) continue;
      let r = -1;
      if (mode === 'focus') r = fi;
      else if (mode === 'parent') {
        const pid = parents.get(id);
        r = pid == null ? -1 : s.indexOf(pid);
        if (r < 0) continue;
      }
      if (r === i) continue;
      const ref = r < 0 ? 0 : s.id[r];
      const vx = r < 0 ? s.vx[i] : s.vx[i] - s.vx[r];
      const vy = r < 0 ? s.vy[i] : s.vy[i] - s.vy[r];
      const vz = r < 0 ? s.vz[i] : s.vz[i] - s.vz[r];
      let t = this.tracks.get(id);
      let due = false;
      let turned = 0;
      if (!t || t.ref !== ref) {
        const turn = t?.turn ?? TRAIL_MIN_TURN;
        t = { ref, vx, vy, vz, gap: 0, count: t?.count ?? 0, turned: 0, turn, cosTurn: Math.cos(turn), seen: true };
        this.tracks.set(id, t);
        due = true;
      } else {
        t.seen = true;
        t.gap++;
        const a = Math.hypot(t.vx, t.vy, t.vz);
        const b = Math.hypot(vx, vy, vz);
        if (a > 0 && b > 0) {
          const cos = (t.vx * vx + t.vy * vy + t.vz * vz) / (a * b);
          if (cos < t.cosTurn) {
            due = true;
            turned = Math.acos(Math.max(-1, cos));
          }
        }
        if (t.gap >= TRAIL_MAX_GAP_STEPS && (b > 0 || a > 0)) due = true;
      }
      if (!due) continue;
      t.vx = vx;
      t.vy = vy;
      t.vz = vz;
      t.gap = 0;
      t.count++;
      t.turned += turned;
      // Over the cap: counted (so the next threshold knows the whole turn of this tick), but not recorded.
      if (t.count > TRAIL_TICK_CAP) continue;
      const x = r < 0 ? s.x[i] : s.x[i] - s.x[r];
      const y = r < 0 ? s.y[i] : s.y[i] - s.y[r];
      const z = r < 0 ? s.z[i] : s.z[i] - s.z[r];
      this.push(id, time, ref, x, y, z);
    }
  }

  /**
   * The end of a tick: adapts each body's threshold to the turn of this tick, and forgets the bodies not seen
   * in it (merged, deleted, no longer trailed) if it sampled at all (a paused tick keeps every track).
   */
  endTick(): void {
    for (const [id, t] of this.tracks) {
      if (this.sampled && !t.seen) {
        this.tracks.delete(id);
        continue;
      }
      t.seen = false;
      t.turn = Math.min(TRAIL_MAX_TURN, Math.max(TRAIL_MIN_TURN, t.turned / (TARGET_SHARE * TRAIL_TICK_CAP)));
      t.cosTurn = Math.cos(t.turn);
      t.count = 0;
      t.turned = 0;
    }
    this.sampled = false;
  }

  /** The records since the last call (a new array, which can be transferred). */
  take(): Float64Array {
    const out = this.buf.slice(0, this.n);
    this.n = 0;
    return out;
  }

  private push(id: number, time: number, ref: number, x: number, y: number, z: number): void {
    if (this.n + TRAIL_RECORD > this.buf.length) {
      const next = new Float64Array(this.buf.length * 2);
      next.set(this.buf.subarray(0, this.n));
      this.buf = next;
    }
    const b = this.buf;
    const o = this.n;
    b[o] = id;
    b[o + 1] = time;
    b[o + 2] = ref;
    b[o + 3] = x;
    b[o + 4] = y;
    b[o + 5] = z;
    this.n += TRAIL_RECORD;
  }
}

/** One decoded record (for tests and debugging). */
export interface TrailRecord {
  id: number;
  time: number;
  refId: number;
  x: number;
  y: number;
  z: number;
}

export function readTrailRecords(a: Float64Array): TrailRecord[] {
  const out: TrailRecord[] = [];
  for (let o = 0; o + TRAIL_RECORD <= a.length; o += TRAIL_RECORD) {
    out.push({ id: a[o], time: a[o + 1], refId: a[o + 2], x: a[o + 3], y: a[o + 4], z: a[o + 5] });
  }
  return out;
}
