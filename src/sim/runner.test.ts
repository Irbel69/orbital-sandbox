import { describe, expect, it } from 'vitest';
import { Simulation } from '../physics/simulation';
import { SimRunner } from './runner';

function makeSim(dt: number) {
  const sim = new Simulation({ dt });
  sim.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
  return sim;
}

describe('SimRunner', () => {
  it('steps the requested amount when within budget and reports the requested warp', () => {
    const runner = new SimRunner(makeSim(60), { budgetMs: 8, now: () => 0 });
    runner.warp = 3600;
    for (let k = 0; k < 60; k++) runner.tick(1 / 60);
    expect(runner.sim.steps).toBe(60);
    expect(runner.sim.time).toBeCloseTo(3600, 6);
    expect(runner.achievedWarp).toBe(3600);
  });

  it('carries fractions of a step between ticks', () => {
    const runner = new SimRunner(makeSim(60), { budgetMs: 8, now: () => 0 });
    runner.warp = 600; // 10 sim seconds per tick at 60 fps, so one step every 6 ticks
    for (let k = 0; k < 60; k++) runner.tick(1 / 60);
    expect(runner.sim.steps).toBe(10);
  });

  it('stops at the wall-clock budget, reports the achieved warp and drops the backlog', () => {
    let clock = 0;
    const runner = new SimRunner(makeSim(1), { budgetMs: 8, now: () => (clock += 1) }); // each step "costs" 1 ms
    runner.warp = 1e6;
    const advanced = runner.tick(0.1);
    expect(runner.sim.steps).toBeLessThan(10);
    expect(advanced).toBe(runner.sim.steps);
    expect(runner.achievedWarp).toBeCloseTo(advanced / 0.1, 9);
    runner.warp = 1;
    const before = runner.sim.steps;
    runner.tick(0.5); // with the backlog dropped this is half a step: no step yet
    expect(runner.sim.steps).toBe(before);
  });

  it('does nothing while paused', () => {
    const runner = new SimRunner(makeSim(1), { budgetMs: 8, now: () => 0 });
    runner.warp = 100;
    runner.paused = true;
    expect(runner.tick(1)).toBe(0);
    expect(runner.sim.steps).toBe(0);
    expect(runner.achievedWarp).toBe(0);
  });
});
