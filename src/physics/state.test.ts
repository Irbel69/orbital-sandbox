import { describe, expect, it } from 'vitest';
import { BodyState, Kind } from './state';

const body = (x: number, mass = 1) => ({ x, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass, radius: 1 });

describe('BodyState', () => {
  it('assigns unique ids and stores fields', () => {
    const s = new BodyState(2);
    const a = s.add(body(1));
    const b = s.add(body(2, 5));
    expect(a).not.toBe(b);
    expect(s.count).toBe(2);
    expect(s.x[s.indexOf(b)]).toBe(2);
    expect(s.mass[s.indexOf(b)]).toBe(5);
    expect(s.kind[s.indexOf(a)]).toBe(Kind.Massive);
  });

  it('grows past its initial capacity without losing data', () => {
    const s = new BodyState(1);
    for (let i = 0; i < 100; i++) s.add(body(i));
    expect(s.count).toBe(100);
    for (let i = 0; i < 100; i++) expect(s.x[i]).toBe(i);
  });

  it('removeAt moves the last body into the freed slot', () => {
    const s = new BodyState();
    const a = s.add(body(1));
    s.add(body(2));
    const c = s.add(body(3));
    s.removeAt(s.indexOf(a));
    expect(s.count).toBe(2);
    expect(s.indexOf(a)).toBe(-1);
    expect(s.indexOf(c)).toBe(0);
    expect(s.x[0]).toBe(3);
  });

  it('never reuses ids', () => {
    const s = new BodyState();
    const a = s.add(body(1));
    s.removeById(a);
    expect(s.add(body(2))).toBeGreaterThan(a);
  });

  it('marks accelerations stale when membership changes', () => {
    const s = new BodyState();
    s.add(body(1));
    s.accValid = true;
    s.add(body(2));
    expect(s.accValid).toBe(false);
  });

  it('clone is a deep, independent copy that keeps the id counter', () => {
    const s = new BodyState();
    const a = s.add(body(1));
    const c = s.clone();
    c.x[0] = 99;
    const b = c.add(body(2));
    expect(s.x[0]).toBe(1);
    expect(s.count).toBe(1);
    expect(c.count).toBe(2);
    expect(b).toBeGreaterThan(a);
  });

  it('removeAt rejects out-of-range indices', () => {
    const s = new BodyState();
    s.add(body(1));
    expect(() => s.removeAt(-1)).toThrow(RangeError);
    expect(() => s.removeAt(1)).toThrow(RangeError);
    expect(s.count).toBe(1);
  });

  it('invalidate marks accelerations stale', () => {
    const s = new BodyState();
    s.add(body(1));
    s.accValid = true;
    s.invalidate();
    expect(s.accValid).toBe(false);
  });

  it('clone keeps the softening of the cached accelerations', () => {
    const s = new BodyState();
    s.add(body(1));
    s.accSoftening = 7;
    expect(s.clone().accSoftening).toBe(7);
  });

  it('add rejects a massive body without positive finite mass', () => {
    const s = new BodyState();
    for (const mass of [0, -1, NaN, Infinity]) expect(() => s.add(body(0, mass))).toThrow(RangeError);
    expect(s.count).toBe(0);
  });

  it('add accepts a massless test particle but rejects negative or non-finite test mass', () => {
    const s = new BodyState();
    s.add({ ...body(0, 0), kind: Kind.Test });
    expect(s.count).toBe(1);
    for (const mass of [-1, NaN]) expect(() => s.add({ ...body(0, mass), kind: Kind.Test })).toThrow(RangeError);
    expect(s.count).toBe(1);
  });

  it('add rejects negative or non-finite radius and non-finite position or velocity', () => {
    const s = new BodyState();
    expect(() => s.add({ ...body(0), radius: -1 })).toThrow(RangeError);
    expect(() => s.add({ ...body(0), radius: NaN })).toThrow(RangeError);
    for (const f of ['x', 'y', 'z', 'vx', 'vy', 'vz'] as const) {
      expect(() => s.add({ ...body(0), [f]: NaN })).toThrow(RangeError);
      expect(() => s.add({ ...body(0), [f]: Infinity })).toThrow(RangeError);
    }
    expect(s.count).toBe(0);
    s.add({ ...body(0), radius: 0 });
    expect(s.count).toBe(1);
  });
});
