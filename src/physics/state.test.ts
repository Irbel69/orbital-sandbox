import { describe, expect, it } from 'vitest';
import { mulberry32 } from './rng';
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

  describe('setters', () => {
    /** Every per-body field of the body, to check that a rejected write changed nothing. */
    const fields = (s: BodyState, id: number) => {
      const i = s.indexOf(id);
      return [s.x[i], s.y[i], s.z[i], s.vx[i], s.vy[i], s.vz[i], s.mass[i], s.radius[i], s.kind[i], s.count];
    };
    const setup = () => {
      const s = new BodyState();
      s.add(body(0, 10));
      const id = s.add({ x: 1, y: 2, z: 3, vx: 4, vy: 5, vz: 6, mass: 7, radius: 8 });
      const dust = s.add({ ...body(9, 0), kind: Kind.Test });
      s.accValid = true;
      return { s, id, dust };
    };

    it('setMass changes the mass and invalidates', () => {
      const { s, id, dust } = setup();
      s.setMass(id, 42);
      expect(s.mass[s.indexOf(id)]).toBe(42);
      expect(s.accValid).toBe(false);
      s.accValid = true;
      s.setMass(dust, 0);
      expect(s.mass[s.indexOf(dust)]).toBe(0);
      expect(s.accValid).toBe(false);
    });

    it('setRadius changes the radius and invalidates', () => {
      const { s, id } = setup();
      s.setRadius(id, 0);
      expect(s.radius[s.indexOf(id)]).toBe(0);
      expect(s.accValid).toBe(false);
      s.setRadius(id, 6.371e6);
      expect(s.radius[s.indexOf(id)]).toBe(6.371e6);
    });

    it('setVelocity changes the velocity and invalidates', () => {
      const { s, id } = setup();
      s.setVelocity(id, -1, -2, -3);
      const i = s.indexOf(id);
      expect([s.vx[i], s.vy[i], s.vz[i]]).toEqual([-1, -2, -3]);
      expect(s.accValid).toBe(false);
    });

    it('reject invalid values and leave the state unchanged', () => {
      const { s, id, dust } = setup();
      const before = fields(s, id);
      const beforeDust = fields(s, dust);
      for (const kg of [0, -1, NaN, Infinity]) expect(() => s.setMass(id, kg), `mass ${kg}`).toThrow(RangeError);
      // A test particle exerts no gravity, so its mass must stay 0.
      for (const kg of [1, -1, NaN]) expect(() => s.setMass(dust, kg), `test mass ${kg}`).toThrow(RangeError);
      for (const m of [-1, NaN, Infinity]) expect(() => s.setRadius(id, m), `radius ${m}`).toThrow(RangeError);
      for (const bad of [NaN, Infinity, -Infinity]) {
        expect(() => s.setVelocity(id, bad, 0, 0)).toThrow(RangeError);
        expect(() => s.setVelocity(id, 0, bad, 0)).toThrow(RangeError);
        expect(() => s.setVelocity(id, 0, 0, bad)).toThrow(RangeError);
      }
      expect(fields(s, id)).toEqual(before);
      expect(fields(s, dust)).toEqual(beforeDust);
      expect(s.accValid).toBe(true);
    });

    it('reject unknown and removed ids', () => {
      const { s, id } = setup();
      s.removeById(id);
      s.accValid = true;
      for (const bad of [id, 999, -1, 0.5]) {
        expect(() => s.setMass(bad, 1)).toThrow(RangeError);
        expect(() => s.setRadius(bad, 1)).toThrow(RangeError);
        expect(() => s.setVelocity(bad, 0, 0, 0)).toThrow(RangeError);
      }
      expect(s.accValid).toBe(true);
    });
  });

  it('indexOf matches a linear scan through random adds, removals, swaps and clones', () => {
    const rng = mulberry32(12345);
    const scan = (s: BodyState, id: number) => {
      for (let i = 0; i < s.count; i++) if (s.id[i] === id) return i;
      return -1;
    };
    let s = new BodyState(2);
    const everAdded: number[] = [];
    const mismatches: string[] = [];
    for (let op = 0; op < 1500; op++) {
      const r = rng.next();
      if (r < 0.5 || s.count === 0) {
        everAdded.push(s.add(body(op)));
      } else if (r < 0.7) {
        s.removeAt(Math.floor(rng.next() * s.count));
      } else if (r < 0.9) {
        s.removeById(everAdded[Math.floor(rng.next() * everAdded.length)]);
      } else if (r < 0.95) {
        // Removing the last body takes the no-swap branch.
        s.removeAt(s.count - 1);
      } else {
        s = s.clone();
      }
      // Collected rather than asserted per id: millions of expect() calls would take a minute.
      for (const id of everAdded) if (s.indexOf(id) !== scan(s, id)) mismatches.push(`op ${op}: id ${id}`);
      for (let i = 0; i < s.count; i++) if (s.indexOf(s.id[i]) !== i) mismatches.push(`op ${op}: index ${i}`);
    }
    expect(mismatches.slice(0, 5)).toEqual([]);
    expect(everAdded.length).toBeGreaterThan(500);
    expect(s.indexOf(0)).toBe(-1);
    expect(s.indexOf(everAdded[everAdded.length - 1] + 1)).toBe(-1);
  });

  it('count is read-only outside the class (the id map depends on it)', () => {
    const s = new BodyState();
    s.add(body(1));
    // @ts-expect-error count may only change through add and removeAt.
    expect(() => (s.count = 5)).toThrow(TypeError);
    expect(s.count).toBe(1);
  });

  it('clone keeps the id map, and the copies stay independent', () => {
    const s = new BodyState();
    const a = s.add(body(1));
    const b = s.add(body(2));
    const c = s.add(body(3));
    s.removeById(a);
    const k = s.clone();
    expect(k.indexOf(a)).toBe(-1);
    expect(k.indexOf(b)).toBe(s.indexOf(b));
    expect(k.indexOf(c)).toBe(s.indexOf(c));
    k.removeById(c);
    expect(k.indexOf(c)).toBe(-1);
    expect(s.indexOf(c)).toBe(0);
    k.setMass(b, 5);
    expect(s.mass[s.indexOf(b)]).toBe(1);
  });

  it('addWithId adds under a given id, keeps the id map, and raises the next id past it', () => {
    const s = new BodyState(1);
    expect(s.nextFreeId).toBe(1);
    s.addWithId(body(1), 7);
    s.addWithId(body(2), 3);
    expect(s.count).toBe(2);
    expect(s.indexOf(7)).toBe(0);
    expect(s.indexOf(3)).toBe(1);
    expect(Array.from(s.id.subarray(0, 2))).toEqual([7, 3]);
    expect(s.nextFreeId).toBe(8);
    expect(s.add(body(3))).toBe(8);
    expect(s.accValid).toBe(false);
  });

  it('addWithId rejects an id in use or not a positive uint32, and invalid bodies, changing nothing', () => {
    const s = new BodyState();
    s.addWithId(body(1), 5);
    for (const id of [5, 0, -1, 1.5, NaN, 2 ** 32]) expect(() => s.addWithId(body(1), id)).toThrow(RangeError);
    expect(() => s.addWithId({ ...body(1), mass: 0 }, 9)).toThrow(RangeError);
    expect(s.count).toBe(1);
    expect(s.nextFreeId).toBe(6);
  });

  it('reserveIds raises the next id, never lowers it, and clone keeps it', () => {
    const s = new BodyState();
    s.add(body(1));
    s.reserveIds(10);
    expect(s.nextFreeId).toBe(10);
    s.reserveIds(4);
    expect(s.nextFreeId).toBe(10);
    expect(s.clone().nextFreeId).toBe(10);
    expect(s.add(body(2))).toBe(10);
    for (const n of [NaN, 1.5, 2 ** 32 + 1]) expect(() => s.reserveIds(n)).toThrow(RangeError);
  });
});
