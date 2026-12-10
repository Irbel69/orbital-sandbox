import type { Simulation } from '../physics/simulation';

export interface RunnerOptions {
  /**
   * Wall-clock milliseconds per tick after which stepping stops. Soft: the clock is checked after each
   * step, so a tick may overshoot by up to one step's cost (and always takes at least one step).
   */
  budgetMs: number;
  /** Clock in milliseconds; performance.now in the worker, a fake in tests. */
  now: () => number;
  /** The scenario's step (s): the largest dt the runner uses. */
  baseDt: number;
  /** The tick interval the runner is driven at (s); dt is sized so one tick takes one step. Default 1/60. */
  nominalTickS?: number;
  /** The smallest dt (s) the runner uses. Default 1e-3. */
  minDt?: number;
}

const STEP_SLACK = 1e-9;
const CARRY_CAP_SLACK = 1e-9;

function checkPositive(name: string, v: number): void {
  if (!(Number.isFinite(v) && v > 0)) throw new RangeError(`${name} must be finite and > 0, got ${v}`);
}

/**
 * Drives a Simulation at `warp` simulated seconds per real second without exceeding a per-tick time budget.
 *
 * The step is adapted to the warp: dt = clamp(warp · nominalTickS, minDt, baseDt), so at low warp every
 * tick still takes a step instead of one step per many ticks (judder) or per hour (frozen). dt depends on
 * the warp only, not on the jittery real tick length, so it changes only when the warp does; Simulation
 * keeps time continuous across dt changes.
 *
 * When the budget runs out, the backlog is dropped rather than accumulated, so the simulation never spirals,
 * and `achievedWarp` reports the real rate.
 */
export class SimRunner {
  /** Simulated seconds per real second. A non-finite or negative value is treated as 0. */
  warp = 1;
  paused = false;
  achievedWarp = 0;
  /** Called after every step `tick` takes (the worker samples the trails there). */
  afterStep: (() => void) | null = null;
  private carry = 0;
  private readonly baseDt: number;
  private readonly nominalTickS: number;
  private readonly minDt: number;

  /** Throws RangeError unless baseDt, nominalTickS and minDt are finite and positive, with minDt ≤ baseDt. */
  constructor(
    readonly sim: Simulation,
    private readonly opts: RunnerOptions,
  ) {
    this.baseDt = opts.baseDt;
    this.nominalTickS = opts.nominalTickS ?? 1 / 60;
    this.minDt = opts.minDt ?? 1e-3;
    checkPositive('baseDt', this.baseDt);
    checkPositive('nominalTickS', this.nominalTickS);
    checkPositive('minDt', this.minDt);
    if (this.minDt > this.baseDt) throw new RangeError(`minDt (${this.minDt}) must be <= baseDt (${this.baseDt})`);
  }

  /**
   * Advances for `realDt` seconds of wall time. Returns the simulated seconds actually advanced.
   * Paused: resets the carried fraction and reports 0. A realDt that is not positive is a no-op.
   */
  tick(realDt: number): number {
    if (this.paused) {
      this.carry = 0;
      this.achievedWarp = 0;
      return 0;
    }
    if (!(realDt > 0)) return 0;
    const warp = this.warp;
    if (!(Number.isFinite(warp) && warp > 0)) {
      this.achievedWarp = 0;
      return 0;
    }
    const dt = Math.min(this.baseDt, Math.max(this.minDt, warp * this.nominalTickS));
    if (dt !== this.sim.dt) {
      // The carried fraction was measured against the old dt. Replaying all of it with a smaller dt would be
      // a burst of steps, and dropping it would stall a warp that changes every tick (a dragged slider), so
      // keep at most just under one new step.
      this.sim.dt = dt;
      this.carry = Math.min(this.carry, dt * (1 - CARRY_CAP_SLACK));
    }
    this.carry += warp * realDt;
    const wanted = Math.floor(this.carry / dt + STEP_SLACK);
    const start = this.opts.now();
    let done = 0;
    while (done < wanted) {
      this.sim.step();
      this.afterStep?.();
      done++;
      if (this.opts.now() - start >= this.opts.budgetMs) break;
    }
    const limited = done < wanted;
    this.carry = limited ? 0 : Math.max(0, this.carry - done * dt);
    this.achievedWarp = limited ? (done * dt) / realDt : warp;
    return done * dt;
  }
}
