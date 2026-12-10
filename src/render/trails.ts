/** Fixed-capacity FIFO of 3D points in float64, oldest first in toArray(). */
export class TrailBuffer {
  private readonly data: Float64Array;
  private start = 0;
  length = 0;

  constructor(readonly capacity: number) {
    this.data = new Float64Array(capacity * 3);
  }

  push(x: number, y: number, z: number): void {
    const slot = (this.start + this.length) % this.capacity;
    this.data[3 * slot] = x;
    this.data[3 * slot + 1] = y;
    this.data[3 * slot + 2] = z;
    if (this.length < this.capacity) this.length++;
    else this.start = (this.start + 1) % this.capacity;
  }

  last(): [number, number, number] | null {
    if (this.length === 0) return null;
    const i = (this.start + this.length - 1) % this.capacity;
    return [this.data[3 * i], this.data[3 * i + 1], this.data[3 * i + 2]];
  }

  /** Writes the newest point into `out` (no allocation); false, leaving `out` alone, when empty. */
  lastInto(out: [number, number, number]): boolean {
    if (this.length === 0) return false;
    const i = (this.start + this.length - 1) % this.capacity;
    out[0] = this.data[3 * i];
    out[1] = this.data[3 * i + 1];
    out[2] = this.data[3 * i + 2];
    return true;
  }

  clear(): void {
    this.start = 0;
    this.length = 0;
  }

  /** Points oldest → newest, packed xyz. Writes into `out` when given (length ≥ 3·length). */
  toArray(out: Float64Array | Float32Array = new Float64Array(this.length * 3)): Float64Array | Float32Array {
    for (let k = 0; k < this.length; k++) {
      const i = (this.start + k) % this.capacity;
      out[3 * k] = this.data[3 * i];
      out[3 * k + 1] = this.data[3 * i + 1];
      out[3 * k + 2] = this.data[3 * i + 2];
    }
    return out;
  }
}

/** Values per trail record (see `TRAIL_RECORD` in sim/trailSampler.ts): id, time, refId, x, y, z. */
export const FEED_RECORD = 6;
/** Pending records kept at most (about 10 s of the heaviest stream); the oldest are dropped beyond it. */
export const FEED_MAX_PENDING = 200_000;

/**
 * Trail records from the worker, held until the displayed time reaches them: frames are drawn one interval
 * behind the worker (interpolation), and a point appended early would put the trail ahead of its body.
 * Records arrive in time order. Records of another epoch (an older trail mode or focus) are dropped.
 */
export class TrailFeed {
  private chunks: Float64Array[] = [];
  /** Read position (values) in the first chunk. */
  private at = 0;
  private pendingValues = 0;
  epoch = 0;

  get pending(): number {
    return this.pendingValues / FEED_RECORD;
  }

  push(records: Float64Array, epoch: number): void {
    if (epoch !== this.epoch || records.length < FEED_RECORD) return;
    this.chunks.push(records);
    this.pendingValues += records.length;
    while (this.pendingValues > FEED_MAX_PENDING * FEED_RECORD && this.chunks.length > 1) {
      const first = this.chunks.shift() as Float64Array;
      this.pendingValues -= first.length - this.at;
      this.at = 0;
    }
  }

  /** Hands every record up to `time` (inclusive) to `sink`, oldest first, and forgets it. */
  drain(time: number, sink: (id: number, refId: number, x: number, y: number, z: number) => void): void {
    while (this.chunks.length > 0) {
      const c = this.chunks[0];
      while (this.at < c.length) {
        if (c[this.at + 1] > time) return;
        sink(c[this.at], c[this.at + 2], c[this.at + 3], c[this.at + 4], c[this.at + 5]);
        this.at += FEED_RECORD;
        this.pendingValues -= FEED_RECORD;
      }
      this.chunks.shift();
      this.at = 0;
    }
  }

  clear(): void {
    this.chunks = [];
    this.at = 0;
    this.pendingValues = 0;
  }
}
