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

/**
 * Whether to append `curr` (a position relative to the trail's reference body), given the last sample:
 * when it has swept more than `minAngle` radians around the reference, or its distance changed by more
 * than 2%.
 */
export function shouldSample(
  last: readonly [number, number, number] | null,
  curr: readonly [number, number, number],
  minAngle: number,
): boolean {
  if (!last) return true;
  const rl = Math.hypot(last[0], last[1], last[2]);
  const rc = Math.hypot(curr[0], curr[1], curr[2]);
  if (rl === 0 || rc === 0) return rl !== rc;
  if (Math.abs(rc - rl) / rl > 0.02) return true;
  const cos = (last[0] * curr[0] + last[1] * curr[1] + last[2] * curr[2]) / (rl * rc);
  return Math.acos(Math.min(1, Math.max(-1, cos))) > minAngle;
}
