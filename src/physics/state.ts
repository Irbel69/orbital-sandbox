export const Kind = {
  /** Attracts and is attracted. */
  Massive: 0,
  /** Feels gravity from massive bodies but exerts none (debris, tracers). */
  Test: 1,
} as const;
export type Kind = (typeof Kind)[keyof typeof Kind];

export interface BodyInit {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  mass: number;
  radius: number;
  kind?: Kind;
  /** Simulation time (s) when the body was created; used to expire debris. */
  born?: number;
}

const F64_FIELDS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'ax', 'ay', 'az', 'mass', 'radius', 'born'] as const;

/**
 * Structure-of-arrays storage for all bodies, in SI units.
 * Indices are dense (0..count-1) and change when bodies are removed; ids are stable and never reused.
 */
export class BodyState {
  count = 0;
  /** False whenever ax/ay/az no longer match the positions and masses. */
  accValid = false;
  /** Softening (m) that the cached ax/ay/az were computed with. */
  accSoftening = 0;
  x!: Float64Array;
  y!: Float64Array;
  z!: Float64Array;
  vx!: Float64Array;
  vy!: Float64Array;
  vz!: Float64Array;
  ax!: Float64Array;
  ay!: Float64Array;
  az!: Float64Array;
  mass!: Float64Array;
  radius!: Float64Array;
  born!: Float64Array;
  kind!: Uint8Array;
  id!: Uint32Array;
  private capacity = 0;
  private nextId = 1;

  constructor(initialCapacity = 16) {
    this.grow(Math.max(1, initialCapacity));
  }

  /**
   * Appends a body and returns its id.
   * Throws RangeError for non-finite position or velocity, a negative or non-finite radius or mass,
   * or a massive body whose mass is not positive (it would make merges and Hill radii divide by zero).
   */
  add(b: BodyInit): number {
    for (const f of ['x', 'y', 'z', 'vx', 'vy', 'vz'] as const) {
      if (!Number.isFinite(b[f])) throw new RangeError(`${f} must be finite, got ${b[f]}`);
    }
    if (!(Number.isFinite(b.radius) && b.radius >= 0)) {
      throw new RangeError(`radius must be finite and >= 0, got ${b.radius}`);
    }
    const kind = b.kind ?? Kind.Massive;
    if (!(Number.isFinite(b.mass) && b.mass >= 0)) throw new RangeError(`mass must be finite and >= 0, got ${b.mass}`);
    if (kind === Kind.Massive && b.mass === 0) throw new RangeError('a massive body needs mass > 0');
    if (this.count === this.capacity) this.grow(this.capacity * 2);
    const i = this.count++;
    this.x[i] = b.x;
    this.y[i] = b.y;
    this.z[i] = b.z;
    this.vx[i] = b.vx;
    this.vy[i] = b.vy;
    this.vz[i] = b.vz;
    this.ax[i] = 0;
    this.ay[i] = 0;
    this.az[i] = 0;
    this.mass[i] = b.mass;
    this.radius[i] = b.radius;
    this.born[i] = b.born ?? 0;
    this.kind[i] = kind;
    const id = this.nextId++;
    this.id[i] = id;
    this.accValid = false;
    return id;
  }

  indexOf(id: number): number {
    for (let i = 0; i < this.count; i++) if (this.id[i] === id) return i;
    return -1;
  }

  /** Marks the cached accelerations stale. Call after writing positions, masses or kinds directly. */
  invalidate(): void {
    this.accValid = false;
  }

  /**
   * Removes body `i` by moving the last body into its slot.
   * Callers removing several bodies must iterate from high index to low.
   */
  removeAt(i: number): void {
    if (i < 0 || i >= this.count) throw new RangeError(`index ${i} out of range [0, ${this.count})`);
    const last = --this.count;
    if (i !== last) {
      for (const f of F64_FIELDS) this[f][i] = this[f][last];
      this.kind[i] = this.kind[last];
      this.id[i] = this.id[last];
    }
    this.accValid = false;
  }

  removeById(id: number): boolean {
    const i = this.indexOf(id);
    if (i < 0) return false;
    this.removeAt(i);
    return true;
  }

  clone(): BodyState {
    const c = new BodyState(this.count);
    for (const f of F64_FIELDS) c[f].set(this[f].subarray(0, this.count));
    c.kind.set(this.kind.subarray(0, this.count));
    c.id.set(this.id.subarray(0, this.count));
    c.count = this.count;
    c.nextId = this.nextId;
    c.accValid = this.accValid;
    c.accSoftening = this.accSoftening;
    return c;
  }

  private grow(capacity: number): void {
    for (const f of F64_FIELDS) {
      const next = new Float64Array(capacity);
      const prev = this[f] as Float64Array | undefined;
      if (prev) next.set(prev.subarray(0, this.count));
      this[f] = next;
    }
    const kind = new Uint8Array(capacity);
    const id = new Uint32Array(capacity);
    if (this.kind) kind.set(this.kind.subarray(0, this.count));
    if (this.id) id.set(this.id.subarray(0, this.count));
    this.kind = kind;
    this.id = id;
    this.capacity = capacity;
  }
}
