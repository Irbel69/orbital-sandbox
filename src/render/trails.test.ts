import { describe, expect, it } from 'vitest';
import { FEED_MAX_PENDING, TrailBuffer, TrailFeed } from './trails';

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

describe('TrailFeed', () => {
  const rec = (id: number, time: number, x = 0): number[] => [id, time, 0, x, 0, 0];
  const drainAll = (f: TrailFeed, time: number): number[][] => {
    const out: number[][] = [];
    f.drain(time, (id, ref, x) => out.push([id, ref, x]));
    return out;
  };

  it('hands out records up to the displayed time, across chunks, and keeps the rest', () => {
    const f = new TrailFeed();
    f.push(new Float64Array([...rec(1, 10, 1), ...rec(2, 20, 2)]), 0);
    f.push(new Float64Array([...rec(1, 30, 3)]), 0);
    expect(drainAll(f, 5)).toEqual([]);
    expect(drainAll(f, 20)).toEqual([[1, 0, 1], [2, 0, 2]]);
    expect(f.pending).toBe(1);
    expect(drainAll(f, 100)).toEqual([[1, 0, 3]]);
    expect(f.pending).toBe(0);
  });

  it('drops records of another epoch', () => {
    const f = new TrailFeed();
    f.epoch = 2;
    f.push(new Float64Array(rec(1, 1)), 1);
    expect(f.pending).toBe(0);
    f.push(new Float64Array(rec(1, 1)), 2);
    expect(f.pending).toBe(1);
  });

  it('drops the oldest chunks beyond FEED_MAX_PENDING records, and clear() empties it', () => {
    const f = new TrailFeed();
    const half = new Float64Array(6 * (FEED_MAX_PENDING / 2 + 1));
    f.push(half, 0);
    f.push(half.slice(), 0);
    f.push(new Float64Array(rec(7, 0)), 0);
    expect(f.pending).toBe(FEED_MAX_PENDING / 2 + 2);
    f.clear();
    expect(f.pending).toBe(0);
    expect(drainAll(f, 1)).toEqual([]);
  });
});
