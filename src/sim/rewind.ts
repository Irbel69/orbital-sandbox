import type { SimClock, Simulation } from '../physics/simulation';
import { BodyState, Kind } from '../physics/state';

/** Float64 values stored per body: x, y, z, vx, vy, vz, mass, radius. */
const F64_PER_BODY = 8;
/** Rough cost of an entry's object, clock fields and array headers (bytes), counted against the budget. */
const ENTRY_OVERHEAD = 256;

/** The massive bodies, the next id and the clock of a simulation, packed (see `packState`). */
export interface PackedState extends SimClock {
  nextId: number;
  /** F64_PER_BODY values per massive body, body after body. */
  data: Float64Array;
  ids: Uint32Array;
  /** Position lock per body (1 locked), in the order of `ids`. */
  locked: Uint8Array;
}

interface Entry extends PackedState {
  index: number;
  bytes: number;
}

/** Number of massive bodies in `sim`. */
function massiveCount(sim: Simulation): number {
  const s = sim.state;
  let n = 0;
  for (let i = 0; i < s.count; i++) if (s.kind[i] === Kind.Massive) n++;
  return n;
}

/**
 * Packs the massive bodies (positions, velocities, masses, radii, ids, position locks), the next id, the clock, the
 * unstepped remainder and the RNG state. No accelerations (recomputed on the first step, from the same
 * bodies in the same order, so bit-identical) and no debris.
 */
export function packState(sim: Simulation): PackedState {
  const s = sim.state;
  const massive = massiveCount(sim);
  const data = new Float64Array(massive * F64_PER_BODY);
  const ids = new Uint32Array(massive);
  const locked = new Uint8Array(massive);
  for (let i = 0, k = 0; i < s.count; i++) {
    if (s.kind[i] !== Kind.Massive) continue;
    const o = k * F64_PER_BODY;
    data[o] = s.x[i];
    data[o + 1] = s.y[i];
    data[o + 2] = s.z[i];
    data[o + 3] = s.vx[i];
    data[o + 4] = s.vy[i];
    data[o + 5] = s.vz[i];
    data[o + 6] = s.mass[i];
    data[o + 7] = s.radius[i];
    locked[k] = s.locked[i];
    ids[k++] = s.id[i];
  }
  return { ...sim.clock(), nextId: s.nextFreeId, data, ids, locked };
}

/**
 * Restores a packed state into `sim`: a new `sim.state` (re-read it) with the saved ids, and the saved
 * clock, remainder and RNG. The next id is the higher of the saved and the current one, so no id handed
 * out since is ever reused.
 */
export function restoreState(sim: Simulation, e: PackedState): void {
  const n = e.ids.length;
  const state = new BodyState(n);
  for (let k = 0; k < n; k++) {
    const o = k * F64_PER_BODY;
    state.addWithId({
      x: e.data[o], y: e.data[o + 1], z: e.data[o + 2],
      vx: e.data[o + 3], vy: e.data[o + 4], vz: e.data[o + 5],
      mass: e.data[o + 6], radius: e.data[o + 7], locked: e.locked[k] === 1,
    }, e.ids[k]);
  }
  state.reserveIds(Math.max(e.nextId, sim.state.nextFreeId));
  const { time, steps, epochTime, epochSteps, epochDt, pending, rngState } = e;
  sim.restore({ time, steps, epochTime, epochSteps, epochDt, pending, rngState, state });
}

export interface RewindEntryInfo {
  /** Stable for the entry's lifetime (not its position in the list), so a request cannot hit a neighbour. */
  index: number;
  /** Simulated time (s since J2000). */
  time: number;
}

/**
 * A ring of packed snapshots for rewinding, oldest first, under a byte budget and an entry cap.
 * An entry holds the massive bodies (positions, velocities, masses, radii, ids), the next id, the clock,
 * the unstepped remainder and the RNG state; it holds no accelerations (recomputed on the first step,
 * from the same bodies in the same order, so bit-identical) and **no debris**: rewinding drops the debris
 * of that moment, a cosmetic loss. With no debris, a restored run replays the original bit for bit.
 */
export class RewindBuffer {
  private entries: Entry[] = [];
  private total = 0;
  private nextIndex = 1;

  constructor(readonly byteBudget = 64 * 2 ** 20, readonly maxEntries = 600) {}

  /** Bytes counted for an entry of `bodies` massive bodies. */
  static entryBytes(bodies: number): number {
    return ENTRY_OVERHEAD + bodies * (F64_PER_BODY * 8 + 4 + 1);
  }

  /** Bytes held now. */
  get bytes(): number {
    return this.total;
  }

  /**
   * Stores the current state and returns true, or returns false and changes nothing when the last entry
   * has the same time and step count (for example a push right after restoring it: replacing it would
   * give it a new index, and a `restore` from a list read before would miss). Otherwise entries at or
   * after its time are dropped first (time went back), so the list stays strictly increasing; then the
   * oldest entries go until both limits hold. An entry larger than the whole budget is not kept (false).
   */
  push(sim: Simulation): boolean {
    const last = this.entries[this.entries.length - 1];
    if (last && last.time === sim.time && last.steps === sim.clock().steps) return false;
    const massive = massiveCount(sim);
    // Too big to keep: leave the history alone rather than evicting all of it first.
    if (RewindBuffer.entryBytes(massive) > this.byteBudget) return false;
    const packed = packState(sim);
    while (this.entries.length > 0 && this.entries[this.entries.length - 1].time >= packed.time) this.dropLast();
    const entry: Entry = { ...packed, index: this.nextIndex++, bytes: RewindBuffer.entryBytes(massive) };
    this.entries.push(entry);
    this.total += entry.bytes;
    while (this.entries.length > 0 && (this.total > this.byteBudget || this.entries.length > this.maxEntries)) {
      this.total -= this.entries.shift()!.bytes;
    }
    return true;
  }

  /** Whether entry `index` is still held. */
  has(index: number): boolean {
    return this.entries.some((e) => e.index === index);
  }

  /**
   * The entries, oldest first (strictly increasing time); with `upTo`, only those at or before that time
   * (after an undo to an earlier moment, the later ones stay held for a redo).
   */
  list(upTo = Infinity): RewindEntryInfo[] {
    return this.entries.filter((e) => e.time <= upTo).map((e) => ({ index: e.index, time: e.time }));
  }

  /**
   * Restores entry `index` into `sim`: a new `sim.state` (re-read it) with the saved ids, and the saved
   * clock, remainder and RNG. The next id is the higher of the saved and the current one, so no id handed
   * out since is ever reused. Entries newer than it are discarded; it stays. Returns false (changing
   * nothing) if there is no such entry.
   */
  restore(sim: Simulation, index: number): boolean {
    const at = this.entries.findIndex((e) => e.index === index);
    if (at < 0) return false;
    restoreState(sim, this.entries[at]);
    while (this.entries.length > at + 1) this.dropLast();
    return true;
  }

  clear(): void {
    this.entries = [];
    this.total = 0;
  }

  private dropLast(): void {
    this.total -= this.entries.pop()!.bytes;
  }
}
