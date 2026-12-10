import { describe, expect, it } from 'vitest';
import { Simulation } from '../physics/simulation';
import { Kind } from '../physics/state';
import { loadScenario } from '../scenarios';
import { RewindBuffer } from './rewind';

const HOUR = 3600;

/** Every live value, for bit-for-bit comparisons (Object.is per number via toEqual). */
function dump(sim: Simulation) {
  const s = sim.state, n = s.count;
  const f = (a: Float64Array | Uint8Array | Uint32Array) => Array.from(a.subarray(0, n));
  return {
    ...sim.clock(), count: n, nextId: s.nextFreeId, id: f(s.id), kind: f(s.kind),
    x: f(s.x), y: f(s.y), z: f(s.z), vx: f(s.vx), vy: f(s.vy), vz: f(s.vz), mass: f(s.mass), radius: f(s.radius),
  };
}

function solar() {
  const sc = loadScenario('solar-system');
  const sim = new Simulation({ dt: sc.dt, softening: sc.softening, seed: 5 });
  for (const b of sc.bodies) sim.state.add(b);
  return sim;
}

/** Earth-sized and Moon-sized bodies on a head-on course; they merge and spawn debris after ~500 s. */
function impact() {
  const sim = new Simulation({ dt: 60, seed: 7 });
  sim.state.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 6e24, radius: 6.4e6 });
  sim.state.add({ x: 2e7, y: 0, z: 0, vx: -2e4, vy: 0, vz: 0, mass: 7e22, radius: 1.7e6 });
  sim.state.add({ x: 4e8, y: 0, z: 0, vx: 0, vy: 1e3, vz: 0, mass: 7e22, radius: 1.7e6 });
  return sim;
}

describe('RewindBuffer', () => {
  it('restoring an entry and stepping replays the original run bit for bit (no debris)', () => {
    const sim = solar();
    // Remove a body first, so the next id is above every live id + 1.
    sim.state.removeById(sim.state.id[4]);
    sim.advance(10.5 * HOUR); // leaves a remainder
    const buf = new RewindBuffer();
    buf.push(sim);
    const at = dump(sim);
    sim.advance(500 * HOUR + 1234);
    const after = dump(sim);

    const [entry] = buf.list();
    expect(buf.restore(sim, entry.index)).toBe(true);
    expect(dump(sim)).toEqual(at);
    sim.advance(500 * HOUR + 1234);
    expect(dump(sim)).toEqual(after);
  });

  it('keeps ids and the next id, so a body added after a restore gets a fresh id', () => {
    const sim = solar();
    const gone = sim.state.add({ x: 1e13, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1, radius: 1 });
    sim.state.removeById(gone);
    const buf = new RewindBuffer();
    buf.push(sim);
    const ids = Array.from(sim.state.id.subarray(0, sim.state.count));
    const added = sim.state.add({ x: 2e13, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1, radius: 1 });
    expect(added).toBe(gone + 1);
    buf.restore(sim, buf.list()[0].index);
    expect(Array.from(sim.state.id.subarray(0, sim.state.count))).toEqual(ids);
    for (const id of ids) expect(sim.state.id[sim.state.indexOf(id)]).toBe(id);
    expect(sim.state.indexOf(added)).toBe(-1);
    // Neither the removed id nor the one handed out after the snapshot (and rewound away) is reused, so
    // a stale reference on the main thread can never name a different body.
    expect(sim.state.add({ x: 3e13, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1, radius: 1 })).toBe(gone + 2);
  });

  it('stores no debris and no accelerations; the RNG is restored', () => {
    const sim = impact();
    sim.advance(1200);
    const testCount = () => Array.from(sim.state.kind.subarray(0, sim.state.count)).filter((k) => k === Kind.Test).length;
    expect(testCount()).toBeGreaterThan(0);
    const massive = sim.state.count - testCount();
    const buf = new RewindBuffer();
    buf.push(sim);
    expect(buf.bytes).toBe(RewindBuffer.entryBytes(massive));
    const rng = sim.clock().rngState;
    sim.advance(600);
    buf.restore(sim, buf.list()[0].index);
    expect(sim.state.count).toBe(massive);
    expect(testCount()).toBe(0);
    expect(sim.clock().rngState).toBe(rng);
  });

  it('lists entries in time order, with stable indices', () => {
    const sim = solar();
    const buf = new RewindBuffer();
    for (let k = 0; k < 5; k++) {
      buf.push(sim);
      sim.advance(HOUR);
    }
    const list = buf.list();
    expect(list.map((e) => e.time)).toEqual([0, 1, 2, 3, 4].map((h) => h * HOUR));
    expect(new Set(list.map((e) => e.index)).size).toBe(5);
    for (let k = 1; k < 5; k++) expect(list[k].index).toBeGreaterThan(list[k - 1].index);
  });

  it('lists only the entries up to a time when given one, keeping the rest', () => {
    const sim = solar();
    const buf = new RewindBuffer();
    for (let k = 0; k < 4; k++) {
      buf.push(sim);
      sim.advance(HOUR);
    }
    expect(buf.list(2 * HOUR).map((e) => e.time)).toEqual([0, HOUR, 2 * HOUR]);
    expect(buf.list(1.5 * HOUR).map((e) => e.time)).toEqual([0, HOUR]);
    expect(buf.list(-1)).toEqual([]);
    expect(buf.list()).toHaveLength(4);
  });

  it('pushing at the same or an earlier time replaces the entries at or after it', () => {
    const sim = solar();
    const buf = new RewindBuffer();
    buf.push(sim);
    sim.advance(HOUR);
    buf.push(sim);
    buf.push(sim);
    expect(buf.list().map((e) => e.time)).toEqual([0, HOUR]);
    sim.setTime(0.5 * HOUR);
    buf.push(sim);
    expect(buf.list().map((e) => e.time)).toEqual([0, 0.5 * HOUR]);
  });

  it('a push at the time and step of the last entry keeps it (and its index), so a list stays valid', () => {
    const sim = solar();
    const buf = new RewindBuffer();
    buf.push(sim);
    sim.advance(HOUR);
    expect(buf.push(sim)).toBe(true);
    const before = buf.list();
    expect(buf.restore(sim, before[0].index)).toBe(true);
    // Paused right after a rewind: the next push is at the restored time and step.
    expect(buf.push(sim)).toBe(false);
    expect(buf.list()).toEqual(before.slice(0, 1));
    sim.advance(HOUR);
    expect(buf.push(sim)).toBe(true);
    expect(buf.restore(sim, before[0].index)).toBe(true);
  });

  it('restoring discards the newer entries and keeps the restored one', () => {
    const sim = solar();
    const buf = new RewindBuffer();
    for (let k = 0; k < 4; k++) {
      buf.push(sim);
      sim.advance(HOUR);
    }
    const before = buf.list();
    expect(buf.restore(sim, before[1].index)).toBe(true);
    expect(sim.time).toBe(HOUR);
    expect(buf.list()).toEqual(before.slice(0, 2));
    sim.advance(HOUR);
    buf.push(sim);
    expect(buf.list().map((e) => e.time)).toEqual([0, HOUR, 2 * HOUR]);
  });

  it('ignores an index that is gone', () => {
    const sim = solar();
    const buf = new RewindBuffer();
    buf.push(sim);
    const t = sim.time;
    sim.advance(HOUR);
    expect(buf.has(12345)).toBe(false);
    expect(buf.has(buf.list()[0].index)).toBe(true);
    expect(buf.restore(sim, 12345)).toBe(false);
    expect(sim.time).toBe(t + HOUR);
  });

  it('drops the oldest entries over the byte budget', () => {
    const sim = solar();
    const per = RewindBuffer.entryBytes(sim.state.count);
    const buf = new RewindBuffer(3 * per + per / 2, 600);
    for (let k = 0; k < 5; k++) {
      buf.push(sim);
      sim.advance(HOUR);
    }
    expect(buf.list().map((e) => e.time)).toEqual([2, 3, 4].map((h) => h * HOUR));
    expect(buf.bytes).toBe(3 * per);
  });

  it('drops the oldest entries over maxEntries', () => {
    const sim = solar();
    const buf = new RewindBuffer(64 * 2 ** 20, 2);
    for (let k = 0; k < 4; k++) {
      buf.push(sim);
      sim.advance(HOUR);
    }
    expect(buf.list().map((e) => e.time)).toEqual([2 * HOUR, 3 * HOUR]);
  });

  it('does not keep an entry larger than the whole budget', () => {
    const sim = solar();
    const buf = new RewindBuffer(RewindBuffer.entryBytes(sim.state.count) - 1);
    buf.push(sim);
    expect(buf.list()).toEqual([]);
    expect(buf.bytes).toBe(0);
  });

  it('an oversized entry leaves the existing history alone', () => {
    const small = impact(); // 3 massive bodies
    const big = solar();
    const buf = new RewindBuffer(RewindBuffer.entryBytes(small.state.count));
    buf.push(small);
    const before = buf.list();
    big.advance(HOUR); // later than the kept entry, so no same-time drop applies
    buf.push(big);
    expect(buf.list()).toEqual(before);
    expect(buf.bytes).toBe(RewindBuffer.entryBytes(small.state.count));
  });

  it('has the documented defaults, and clear empties it', () => {
    const buf = new RewindBuffer();
    expect(buf.byteBudget).toBe(64 * 2 ** 20);
    expect(buf.maxEntries).toBe(600);
    buf.push(solar());
    buf.clear();
    expect(buf.list()).toEqual([]);
    expect(buf.bytes).toBe(0);
  });

  it('entryBytes counts 8 float64, one uint32 and one lock byte per body, plus a fixed overhead', () => {
    expect(RewindBuffer.entryBytes(10) - RewindBuffer.entryBytes(0)).toBe(10 * (8 * 8 + 4 + 1));
    expect(RewindBuffer.entryBytes(0)).toBeGreaterThan(0);
  });
});

describe('packState', () => {
  it('keeps the position lock', async () => {
    const { packState, restoreState } = await import('./rewind');
    const sim = new Simulation({ dt: 1 });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1, radius: 1 });
    const b = sim.state.add({ x: 1, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1, radius: 1, locked: true });
    const packed = packState(sim);
    sim.state.setLocked(b, false);
    restoreState(sim, packed);
    expect(sim.state.locked[sim.state.indexOf(b)]).toBe(1);
    expect(sim.state.locked[0]).toBe(0);
  });
});
