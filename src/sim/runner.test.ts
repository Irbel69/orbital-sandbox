import { describe, expect, it } from 'vitest';
import { DAY } from '../physics/constants';
import { Simulation } from '../physics/simulation';
import { SimRunner } from './runner';

function makeSim(dt: number) {
  const sim = new Simulation({ dt });
  sim.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
  return sim;
}

function makeRunner(baseDt: number, now: () => number = () => 0) {
  return new SimRunner(makeSim(baseDt), { budgetMs: 8, now, baseDt });
}

describe('SimRunner', () => {
  it('steps the requested amount when within budget and reports the requested warp', () => {
    const runner = makeRunner(60);
    runner.warp = 3600;
    for (let k = 0; k < 60; k++) runner.tick(1 / 60);
    expect(runner.sim.steps).toBe(60);
    expect(runner.sim.time).toBeCloseTo(3600, 6);
    expect(runner.achievedWarp).toBe(3600);
  });

  it('carries fractions of a step between ticks', () => {
    const runner = makeRunner(60);
    runner.warp = 600; // dt = 600 / 60 = 10 s; half-length ticks advance 5 s, so one step every 2 ticks
    for (let k = 0; k < 60; k++) runner.tick(1 / 120);
    expect(runner.sim.dt).toBeCloseTo(10, 12);
    expect(runner.sim.steps).toBe(30);
    expect(runner.sim.time).toBeCloseTo(300, 9);
  });

  it('shrinks dt at low warp so every tick steps once', () => {
    const runner = makeRunner(3600);
    runner.warp = 60;
    for (let k = 0; k < 60; k++) runner.tick(1 / 60);
    expect(runner.sim.dt).toBeCloseTo(1, 12);
    expect(runner.sim.steps).toBe(60);
    expect(runner.sim.time).toBeCloseTo(60, 9);

    runner.warp = DAY;
    for (let k = 0; k < 60; k++) runner.tick(1 / 60);
    expect(runner.sim.dt).toBeCloseTo(1440, 9);
    expect(runner.sim.steps).toBe(120);
    expect(runner.sim.time).toBeCloseTo(60 + DAY, 6);
  });

  it('clamps dt to [minDt, baseDt]', () => {
    const runner = makeRunner(3600);
    runner.warp = 1e6;
    runner.tick(1 / 60);
    expect(runner.sim.dt).toBe(3600);
    runner.warp = 1e-3;
    runner.tick(1 / 60);
    expect(runner.sim.dt).toBe(1e-3);
  });

  it('caps the leftover fraction at one new step when dt changes, so a smaller dt does not replay it as a burst', () => {
    const runner = makeRunner(3600);
    runner.warp = 60; // dt = 1
    runner.tick(0.9 / 60); // carry 0.9 s, no step yet
    expect(runner.sim.steps).toBe(0);
    runner.warp = 6; // dt = 0.1: the 0.9 s carried would be a burst of 9 steps
    runner.tick(1e-4); // 0.0006 s on top of a carry capped just below 0.1 s: one step
    expect(runner.sim.dt).toBeCloseTo(0.1, 12);
    expect(runner.sim.steps).toBe(1);
    expect(runner.achievedWarp).toBe(6);
  });

  it('keeps time moving when the warp changes every tick', () => {
    const runner = makeRunner(3600);
    // A slider sending a new warp every tick: dt alternates between 1 and 1.1 s and each half-length tick
    // carries half a step. Dropping the carry on every dt change would never take a step.
    let expected = 0;
    for (let k = 0; k < 120; k++) {
      runner.warp = k % 2 === 0 ? 60 : 66;
      runner.tick(1 / 120);
      expected += runner.warp / 120;
    }
    expect(expected).toBeCloseTo(63, 9);
    // Each 1.1 s -> 1 s change caps a 1.05 s carry to 1 s, losing 0.05 s per two ticks (3 s in all), and the
    // final carry is under one step: 59 s of 63 s. Dropping the carry instead would give 0.
    expect(runner.sim.time).toBeGreaterThan(0.9 * expected);
    expect(runner.sim.time).toBeLessThanOrEqual(expected + 1e-6);
    expect(runner.achievedWarp).toBe(66);
  });

  it('stops at the wall-clock budget, reports the achieved warp and drops the backlog', () => {
    let clock = 0;
    const runner = makeRunner(1, () => (clock += 1)); // each step "costs" 1 ms
    runner.warp = 1e6;
    const advanced = runner.tick(0.1);
    expect(runner.sim.steps).toBeLessThan(10);
    expect(advanced).toBe(runner.sim.steps);
    expect(runner.achievedWarp).toBeCloseTo(advanced / 0.1, 9);
    runner.warp = 60; // dt stays at baseDt = 1
    const before = runner.sim.steps;
    runner.tick(1 / 120); // with the backlog dropped this is half a step: no step yet
    expect(runner.sim.steps).toBe(before);
  });

  it('does nothing while paused', () => {
    const runner = makeRunner(1);
    runner.warp = 100;
    runner.paused = true;
    expect(runner.tick(1)).toBe(0);
    expect(runner.sim.steps).toBe(0);
    expect(runner.achievedWarp).toBe(0);
  });

  it('ignores a non-finite or negative warp without losing the carried fraction', () => {
    const runner = makeRunner(3600);
    runner.warp = 60;
    runner.tick(1 / 120); // carry 0.5 s at dt = 1
    for (const bad of [NaN, Infinity, -5]) {
      runner.warp = bad;
      expect(runner.tick(1 / 60)).toBe(0);
      expect(runner.achievedWarp).toBe(0);
    }
    expect(runner.sim.dt).toBe(1);
    expect(runner.sim.steps).toBe(0);
    runner.warp = 60;
    runner.tick(1 / 120); // 0.5 + 0.5: one step
    expect(runner.sim.steps).toBe(1);
    expect(Number.isFinite(runner.sim.time)).toBe(true);
    expect(runner.achievedWarp).toBe(60);
  });

  it('treats a zero, negative or NaN realDt as a no-op while running', () => {
    const runner = makeRunner(3600);
    runner.warp = 60;
    runner.tick(1 / 120); // carry 0.5 s
    for (const bad of [0, -1, NaN]) {
      expect(runner.tick(bad)).toBe(0);
      expect(runner.achievedWarp).toBe(60);
    }
    runner.tick(1 / 120);
    expect(runner.sim.steps).toBe(1);
  });

  it('rejects a baseDt or minDt that is not finite and positive', () => {
    const sim = makeSim(1);
    expect(() => new SimRunner(sim, { budgetMs: 8, now: () => 0, baseDt: 0 })).toThrow(RangeError);
    expect(() => new SimRunner(sim, { budgetMs: 8, now: () => 0, baseDt: 1, minDt: NaN })).toThrow(RangeError);
    expect(() => new SimRunner(sim, { budgetMs: 8, now: () => 0, baseDt: 1, minDt: 2 })).toThrow(RangeError);
  });
});
