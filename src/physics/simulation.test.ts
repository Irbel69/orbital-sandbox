import { describe, expect, it } from 'vitest';
import { AU } from './constants';
import { Simulation } from './simulation';
import { Kind } from './state';
import { M_EARTH, M_SUN, twoBody } from './testUtils';

describe('Simulation', () => {
  it('advances in whole steps and carries the remainder', () => {
    const sim = new Simulation({ dt: 10 });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
    expect(sim.advance(25)).toBe(2);
    expect(sim.time).toBe(20);
    expect(sim.advance(5)).toBe(1);
    expect(sim.time).toBe(30);
  });

  it('rejects a step that is not positive and finite', () => {
    for (const dt of [0, -1, NaN, Infinity]) expect(() => new Simulation({ dt })).toThrow(RangeError);
    const sim = new Simulation({ dt: 10 });
    sim.dt = 0;
    expect(() => sim.advance(1)).toThrow(RangeError);
  });

  it('rejects advancing by a negative or non-finite amount, leaving the remainder intact', () => {
    const sim = new Simulation({ dt: 10 });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
    sim.advance(5);
    for (const t of [-1, NaN, Infinity]) expect(() => sim.advance(t)).toThrow(RangeError);
    expect(sim.advance(5)).toBe(1);
    expect(sim.time).toBe(10);
  });

  it('restoring a snapshot replays bit-for-bit', () => {
    const { state, period } = twoBody(M_SUN, M_EARTH, AU, 0.2);
    const sim = new Simulation({ dt: period / 200 });
    sim.state = state;
    sim.advance(period / 10);
    const snap = sim.snapshot();
    const x0 = snap.state.x[1];
    sim.advance(period / 2);
    const first = [sim.state.x[1], sim.state.y[1], sim.time];
    expect(snap.state.x[1]).toBe(x0);
    sim.restore(snap);
    sim.advance(period / 2);
    expect([sim.state.x[1], sim.state.y[1], sim.time]).toEqual(first);
  });

  it('merges a head-on impact, records the event and spawns debris', () => {
    const sim = new Simulation({ dt: 60, seed: 7 });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 6e24, radius: 6.4e6 });
    sim.state.add({ x: 2e7, y: 0, z: 0, vx: -2e4, vy: 0, vz: 0, mass: 7e22, radius: 1.7e6 });
    sim.advance(3600);
    const events = sim.drainEvents();
    expect(events).toHaveLength(1);
    expect(sim.drainEvents()).toHaveLength(0);
    let massive = 0, debris = 0;
    for (let i = 0; i < sim.state.count; i++) {
      if (sim.state.kind[i] === Kind.Massive) massive++;
      else debris++;
    }
    expect(massive).toBe(1);
    expect(debris).toBeGreaterThan(0);
  });

  it('can run with collisions disabled', () => {
    const sim = new Simulation({ dt: 60, collisions: false });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 6e24, radius: 6.4e6 });
    sim.state.add({ x: 1e6, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1, radius: 1 });
    sim.step();
    expect(sim.state.count).toBe(2);
  });
});
