import type { Simulation } from '../physics/simulation';

export interface RunnerOptions {
  /** Maximum wall-clock milliseconds spent stepping per tick. */
  budgetMs: number;
  /** Clock in milliseconds; performance.now in the worker, a fake in tests. */
  now: () => number;
}

const STEP_SLACK = 1e-9;

/**
 * Drives a Simulation at `warp` simulated seconds per real second without exceeding a per-tick time budget.
 * When the budget runs out, the backlog is dropped rather than accumulated, so the simulation never spirals,
 * and `achievedWarp` reports the real rate.
 */
export class SimRunner {
  warp = 1;
  paused = false;
  achievedWarp = 0;
  private carry = 0;

  constructor(
    readonly sim: Simulation,
    private readonly opts: RunnerOptions,
  ) {}

  /** Advances for `realDt` seconds of wall time. Returns the simulated seconds actually advanced. */
  tick(realDt: number): number {
    if (this.paused || !(realDt > 0)) {
      this.carry = 0;
      this.achievedWarp = 0;
      return 0;
    }
    const dt = this.sim.dt;
    this.carry += this.warp * realDt;
    const wanted = Math.floor(this.carry / dt + STEP_SLACK);
    const start = this.opts.now();
    let done = 0;
    while (done < wanted) {
      this.sim.step();
      done++;
      if (this.opts.now() - start >= this.opts.budgetMs) break;
    }
    const limited = done < wanted;
    this.carry = limited ? 0 : Math.max(0, this.carry - done * dt);
    this.achievedWarp = limited ? (done * dt) / realDt : this.warp;
    return done * dt;
  }
}
