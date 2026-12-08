import { describe, expect, it } from 'vitest';
import { shouldSample, TrailBuffer } from './trails';

describe('TrailBuffer', () => {
  it('keeps the newest `capacity` points in order', () => {
    const t = new TrailBuffer(3);
    for (let i = 1; i <= 5; i++) t.push(i, 0, 0);
    expect(t.length).toBe(3);
    expect([...t.toArray()]).toEqual([3, 0, 0, 4, 0, 0, 5, 0, 0]);
  });

  it('clear() empties it', () => {
    const t = new TrailBuffer(3);
    t.push(1, 2, 3);
    t.clear();
    expect(t.length).toBe(0);
    expect(t.last()).toBeNull();
  });

  it('lastInto() writes the newest point into `out` without allocating, false when empty', () => {
    const t = new TrailBuffer(2);
    const out: [number, number, number] = [9, 9, 9];
    expect(t.lastInto(out)).toBe(false);
    expect(out).toEqual([9, 9, 9]);
    for (let i = 1; i <= 3; i++) t.push(i, 10 * i, 100 * i);
    expect(t.lastInto(out)).toBe(true);
    expect(out).toEqual([3, 30, 300]);
  });
});

describe('shouldSample', () => {
  it('samples the first point and then every ~minAngle of motion around the reference', () => {
    expect(shouldSample(null, [1, 0, 0], 0.01)).toBe(true);
    expect(shouldSample([1, 0, 0], [Math.cos(0.005), Math.sin(0.005), 0], 0.01)).toBe(false);
    expect(shouldSample([1, 0, 0], [Math.cos(0.02), Math.sin(0.02), 0], 0.01)).toBe(true);
  });

  it('also samples on large radial change (plunging or escaping orbits)', () => {
    expect(shouldSample([1, 0, 0], [1.05, 0, 0], 0.01)).toBe(true);
  });
});
