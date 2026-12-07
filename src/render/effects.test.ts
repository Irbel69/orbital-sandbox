import { describe, expect, it } from 'vitest';
import { Kind } from '../physics/state';
import {
  FLASH_MAX, FLASH_MS, addCapped, dashLength, flashAlpha, flashGrowth, flashSizePx, packDebris,
} from './effects';

describe('flashSizePx', () => {
  it('grows with log(energy) and stays within its bounds', () => {
    expect(flashSizePx(1e28)).toBeLessThan(flashSizePx(1e30));
    expect(flashSizePx(1e30)).toBeLessThan(flashSizePx(1e33));
    // One decade adds a fixed amount (log scale).
    expect(flashSizePx(1e31) - flashSizePx(1e30)).toBeCloseTo(flashSizePx(1e30) - flashSizePx(1e29), 9);
    expect(flashSizePx(1)).toBe(16);
    expect(flashSizePx(1e60)).toBe(200);
  });

  it('is the minimum for zero, negative or non-finite energy', () => {
    for (const e of [0, -5, NaN, Infinity]) expect(flashSizePx(e)).toBe(16);
  });
});

describe('flashAlpha and flashGrowth', () => {
  it('fades from 1 to 0 over FLASH_MS, monotonically', () => {
    expect(FLASH_MS).toBe(1500);
    expect(flashAlpha(0)).toBe(1);
    expect(flashAlpha(-10)).toBe(1);
    expect(flashAlpha(FLASH_MS)).toBe(0);
    expect(flashAlpha(FLASH_MS + 1)).toBe(0);
    let last = 1;
    for (let t = 0; t <= FLASH_MS; t += 50) {
      const a = flashAlpha(t);
      expect(a).toBeLessThanOrEqual(last);
      last = a;
    }
  });

  it('grows from half to full size', () => {
    expect(flashGrowth(0)).toBe(0.5);
    expect(flashGrowth(FLASH_MS)).toBe(1);
    expect(flashGrowth(2 * FLASH_MS)).toBe(1);
    expect(flashGrowth(FLASH_MS / 2)).toBeGreaterThan(0.5);
  });
});

describe('addCapped', () => {
  it('drops the oldest beyond the cap and returns what it dropped', () => {
    const list: number[] = [];
    const dropped: number[] = [];
    for (let i = 0; i < FLASH_MAX + 3; i++) dropped.push(...addCapped(list, i, FLASH_MAX));
    expect(FLASH_MAX).toBe(16);
    expect(list).toHaveLength(16);
    expect(list[0]).toBe(3);
    expect(list[15]).toBe(18);
    expect(dropped).toEqual([0, 1, 2]);
  });
});

describe('packDebris', () => {
  const frame = {
    count: 4,
    kinds: Uint8Array.from([Kind.Massive, Kind.Test, Kind.Massive, Kind.Test]),
    positions: Float64Array.from([1e11, 0, 0, 1e11 + 5, 6, 7, 3e11, 0, 0, 1e11 - 1, -2, 0.5]),
  };

  it('writes only test particles, relative to the origin, in float32', () => {
    const { buffer, count } = packDebris(frame, [1e11, 0, 0], new Float32Array(0));
    expect(count).toBe(2);
    expect(Array.from(buffer.subarray(0, 6))).toEqual([5, 6, 7, -1, -2, 0.5]);
  });

  it('keeps a buffer that is large enough and grows one that is not', () => {
    const big = new Float32Array(30);
    expect(packDebris(frame, [0, 0, 0], big).buffer).toBe(big);
    const small = new Float32Array(3);
    const grown = packDebris(frame, [0, 0, 0], small).buffer;
    expect(grown).not.toBe(small);
    expect(grown.length).toBeGreaterThanOrEqual(6);
  });

  it('returns zero for a frame without debris', () => {
    const none = { count: 1, kinds: Uint8Array.from([Kind.Massive]), positions: Float64Array.from([1, 2, 3]) };
    expect(packDebris(none, [0, 0, 0], new Float32Array(0)).count).toBe(0);
  });
});

describe('dashLength', () => {
  it('splits the line into about a hundred dashes, never zero', () => {
    expect(dashLength(1e12)).toBeCloseTo(1e10, 0);
    expect(dashLength(0)).toBeGreaterThan(0);
  });
});
