/** A source of uniform numbers in [0, 1). */
export interface Rng {
  next(): number;
}

/**
 * Mulberry32: a small, fast, seedable PRNG returning [0, 1). Deterministic, so tests are
 * reproducible. Its whole state is one uint32 in `state`: save it and assign it back to replay.
 */
export class Mulberry32 implements Rng {
  state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}

export function mulberry32(seed: number): Mulberry32 {
  return new Mulberry32(seed);
}
