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
  /** Position lock: the body stays where it is (velocity 0) but still attracts the others. */
  locked?: boolean;
}

const F64_FIELDS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'ax', 'ay', 'az', 'mass', 'radius', 'born'] as const;

/**
 * Structure-of-arrays storage for all bodies, in SI units.
 * Indices are dense (0..count-1) and change when bodies are removed; ids are stable and never reused.
 */
export class BodyState {
  private n = 0;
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
  /**
   * 1 for a body with a position lock: the integrator leaves its position alone and keeps its velocity at 0,
   * while it still attracts the others. Momentum is then not conserved (the lock is an external force).
   */
  locked!: Uint8Array;
  /**
   * Stable id of the body at each index. Do not write it: only add, addWithId, removeAt and clone may change ids
   * or move bodies between slots, because the id → index map depends on it.
   */
  id!: Uint32Array;
  private capacity = 0;
  private nextId = 1;
  /** id → index of every live body; kept in step with `id` by add, removeAt and clone. */
  private readonly index = new Map<number, number>();

  /** Number of bodies. Read-only: it changes only through add and removeAt (the id map depends on it). */
  get count(): number {
    return this.n;
  }

  constructor(initialCapacity = 16) {
    this.grow(Math.max(1, initialCapacity));
  }

  /**
   * Appends a body and returns its id.
   * Throws RangeError for non-finite position or velocity, a negative or non-finite radius or mass,
   * or a massive body whose mass is not positive (it would make merges and Hill radii divide by zero).
   */
  add(b: BodyInit): number {
    const id = this.nextId;
    this.insert(b, id);
    return id;
  }

  /**
   * Appends a body under a given id, for restoring saved state; the next id rises past it. Throws
   * RangeError (changing nothing) for an id in use or not in 1..2³²−1, or for an invalid body (as add).
   */
  addWithId(b: BodyInit, id: number): void {
    if (!(Number.isInteger(id) && id >= 1 && id <= 0xffffffff)) throw new RangeError(`id must be in 1..2^32-1, got ${id}`);
    if (this.index.has(id)) throw new RangeError(`id ${id} is in use`);
    this.insert(b, id);
  }

  /** The id the next add() returns. */
  get nextFreeId(): number {
    return this.nextId;
  }

  /** Raises the next id to at least `n` (never lowers it), so restored ids are not handed out again. */
  reserveIds(n: number): void {
    if (!(Number.isInteger(n) && n <= 2 ** 32)) throw new RangeError(`next id must be an integer <= 2^32, got ${n}`);
    this.nextId = Math.max(this.nextId, n);
  }

  /** Validates `b` and appends it under `id` (unchecked here: add and addWithId pick it). */
  private insert(b: BodyInit, id: number): void {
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
    const i = this.n++;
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
    this.locked[i] = b.locked ? 1 : 0;
    if (b.locked) {
      this.vx[i] = 0;
      this.vy[i] = 0;
      this.vz[i] = 0;
    }
    this.id[i] = id;
    this.index.set(id, i);
    this.nextId = Math.max(this.nextId, id + 1);
    this.accValid = false;
  }

  /** Index of body `id`, or -1 if there is none. O(1). */
  indexOf(id: number): number {
    return this.index.get(id) ?? -1;
  }

  /**
   * Sets the mass of body `id`: finite and > 0 for a massive body, exactly 0 for a test particle.
   * Throws RangeError (changing nothing) for an invalid value or an unknown id.
   */
  setMass(id: number, kg: number): void {
    const i = this.require(id);
    if (this.kind[i] === Kind.Test) {
      if (kg !== 0) throw new RangeError(`a test particle must have mass 0, got ${kg}`);
    } else if (!(Number.isFinite(kg) && kg > 0)) {
      throw new RangeError(`mass must be finite and > 0, got ${kg}`);
    }
    this.mass[i] = kg;
    this.invalidate();
  }

  /** Sets the radius of body `id` (finite, >= 0). Throws RangeError (changing nothing) otherwise. */
  setRadius(id: number, m: number): void {
    const i = this.require(id);
    if (!(Number.isFinite(m) && m >= 0)) throw new RangeError(`radius must be finite and >= 0, got ${m}`);
    this.radius[i] = m;
    this.invalidate();
  }

  /** Sets the velocity of body `id` (finite components). Throws RangeError (changing nothing) otherwise. */
  setVelocity(id: number, vx: number, vy: number, vz: number): void {
    const i = this.require(id);
    if (!(Number.isFinite(vx) && Number.isFinite(vy) && Number.isFinite(vz))) {
      throw new RangeError(`velocity must be finite, got (${vx}, ${vy}, ${vz})`);
    }
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.invalidate();
  }

  /**
   * Sets or clears the position lock of body `id`; locking also zeroes its velocity. Throws RangeError
   * for an unknown id.
   */
  setLocked(id: number, on: boolean): void {
    const i = this.require(id);
    this.locked[i] = on ? 1 : 0;
    if (on) {
      this.vx[i] = 0;
      this.vy[i] = 0;
      this.vz[i] = 0;
    }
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
    const last = --this.n;
    this.index.delete(this.id[i]);
    if (i !== last) {
      for (const f of F64_FIELDS) this[f][i] = this[f][last];
      this.kind[i] = this.kind[last];
      this.locked[i] = this.locked[last];
      this.id[i] = this.id[last];
      this.index.set(this.id[i], i);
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
    c.locked.set(this.locked.subarray(0, this.count));
    c.id.set(this.id.subarray(0, this.count));
    c.n = this.n;
    for (const [id, i] of this.index) c.index.set(id, i);
    c.nextId = this.nextId;
    c.accValid = this.accValid;
    c.accSoftening = this.accSoftening;
    return c;
  }

  private require(id: number): number {
    const i = this.indexOf(id);
    if (i < 0) throw new RangeError(`no body with id ${id}`);
    return i;
  }

  private grow(capacity: number): void {
    for (const f of F64_FIELDS) {
      const next = new Float64Array(capacity);
      const prev = this[f] as Float64Array | undefined;
      if (prev) next.set(prev.subarray(0, this.count));
      this[f] = next;
    }
    const kind = new Uint8Array(capacity);
    const locked = new Uint8Array(capacity);
    const id = new Uint32Array(capacity);
    if (this.kind) kind.set(this.kind.subarray(0, this.count));
    if (this.locked) locked.set(this.locked.subarray(0, this.count));
    if (this.id) id.set(this.id.subarray(0, this.count));
    this.kind = kind;
    this.locked = locked;
    this.id = id;
    this.capacity = capacity;
  }
}
