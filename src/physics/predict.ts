import { contactTime } from './collisions';
import { yoshida4 } from './integrator';
import { BodyState, Kind, type BodyInit } from './state';

export interface PredictOptions {
  /** Step (s), normally the scenario's dt. */
  dt: number;
  /** Maximum number of steps. */
  steps: number;
  /** Record the position every this many steps. */
  sampleEvery: number;
  /** Gravitational softening (m), as in the simulation. */
  softening?: number;
  /**
   * Id (in the input state) of a massive body whose position is recorded at the same samples (`tracked`),
   * so the path can be drawn in its co-moving frame.
   */
  trackId?: number;
}

export interface Prediction {
  /** Positions of the new body (x, y, z per point, world frame, m): the start, every `sampleEvery` steps, and the end. */
  points: Float64Array;
  /** Id (in the input state) of the massive body the new body hits, or null. */
  impactId: number | null;
  /** Point index of the impact (the last point, at first contact), or -1 without an impact. */
  impactIndex: number;
  /** Positions of the `trackId` body at the same samples (same layout as `points`), or null if none was tracked. */
  tracked: Float64Array | null;
}

/**
 * Predicts the path of `body` if it were added to `state`, without modifying `state`.
 * Works on a clone with the test particles (debris) removed, so debris neither pulls the body nor stops
 * it; ids of the remaining bodies are kept. Integrates with Yoshida-4 at `dt`. Before each step (the
 * order `Simulation.step` uses) the swept contact test runs between the new body and every massive body;
 * on a hit the prediction stops and the last point is the body's position at first contact.
 * Other massive bodies do not merge with each other during the prediction.
 * Throws RangeError for a non-positive or non-finite dt, a negative or non-integer `steps`, or a
 * `sampleEvery` that is not a positive integer, and (from BodyState.add) for an invalid body.
 */
export function predictTrajectory(state: BodyState, body: BodyInit, opts: PredictOptions): Prediction {
  const stepper = new TrajectoryStepper(state, body, opts);
  stepper.advance(opts.steps);
  return stepper.result();
}

/**
 * `predictTrajectory` in slices: `advance(n)` integrates up to n more steps, so a long prediction can be
 * spread over several ticks of a worker. The result is the same as `predictTrajectory`'s with the same
 * input, however the steps are sliced. The input state is cloned at construction.
 */
export class TrajectoryStepper {
  private readonly s: BodyState;
  private readonly k: number;
  private readonly dt: number;
  private readonly steps: number;
  private readonly sampleEvery: number;
  private readonly softening: number;
  private readonly points: Float64Array;
  /** Index of the tracked body in `s`, or -1. */
  private readonly t: number;
  private readonly tracked: Float64Array | null;
  private n = 0;
  private step = 0;
  private impactId: number | null = null;
  private impactIndex = -1;
  private finished = false;

  constructor(state: BodyState, body: BodyInit, opts: PredictOptions) {
    const { dt, steps, sampleEvery, softening = 0, trackId } = opts;
    if (!(Number.isFinite(dt) && dt > 0)) throw new RangeError(`dt must be finite and > 0, got ${dt}`);
    if (!(Number.isInteger(steps) && steps >= 0)) throw new RangeError(`steps must be an integer >= 0, got ${steps}`);
    if (!(Number.isInteger(sampleEvery) && sampleEvery >= 1)) {
      throw new RangeError(`sampleEvery must be an integer >= 1, got ${sampleEvery}`);
    }
    this.dt = dt;
    this.steps = steps;
    this.sampleEvery = sampleEvery;
    this.softening = softening;
    const s = state.clone();
    for (let i = s.count - 1; i >= 0; i--) if (s.kind[i] === Kind.Test) s.removeAt(i);
    s.add(body);
    this.s = s;
    // Nothing is removed from here on, so the new body keeps the last index.
    this.k = s.count - 1;
    this.points = new Float64Array(3 * (2 + Math.floor(steps / sampleEvery)));
    this.t = trackId === undefined ? -1 : s.indexOf(trackId);
    if (this.t >= 0 && s.kind[this.t] !== Kind.Massive) this.t = -1;
    this.tracked = this.t >= 0 ? new Float64Array(this.points.length) : null;
    this.push();
  }

  /** All steps are done, or the body hit another. */
  get done(): boolean {
    return this.finished;
  }

  /** Steps integrated so far. */
  get stepsDone(): number {
    return this.step;
  }

  /** Integrates up to `maxSteps` more steps; returns `done`. */
  advance(maxSteps: number): boolean {
    const { s, k, dt } = this;
    const end = Math.min(this.steps, this.step + Math.max(0, Math.floor(maxSteps)));
    while (!this.finished && this.step < end) {
      let hit = -1, first = Infinity;
      for (let j = 0; j < k; j++) {
        if (s.kind[j] !== Kind.Massive) continue;
        const tc = contactTime(s, j, k, dt);
        if (tc >= 0 && tc < first) {
          first = tc;
          hit = j;
        }
      }
      if (hit >= 0) {
        this.push(first);
        this.impactId = s.id[hit];
        this.impactIndex = this.n - 1;
        this.finished = true;
        return true;
      }
      yoshida4(s, dt, this.softening);
      this.step++;
      if (this.step % this.sampleEvery === 0) this.push();
    }
    if (!this.finished && this.step >= this.steps) {
      if (this.steps % this.sampleEvery !== 0) this.push();
      this.finished = true;
    }
    return this.finished;
  }

  /** The prediction so far (complete once `done`). */
  result(): Prediction {
    return {
      points: this.points.slice(0, 3 * this.n), impactId: this.impactId, impactIndex: this.impactIndex,
      tracked: this.tracked ? this.tracked.slice(0, 3 * this.n) : null,
    };
  }

  /**
   * Records the body's position (and the tracked body's), `ahead` seconds along its current velocity (the
   * contact point).
   */
  private push(ahead = 0): void {
    const { s, k, t, points, tracked, n } = this;
    points[3 * n] = s.x[k] + s.vx[k] * ahead;
    points[3 * n + 1] = s.y[k] + s.vy[k] * ahead;
    points[3 * n + 2] = s.z[k] + s.vz[k] * ahead;
    if (tracked) {
      tracked[3 * n] = s.x[t] + s.vx[t] * ahead;
      tracked[3 * n + 1] = s.y[t] + s.vy[t] * ahead;
      tracked[3 * n + 2] = s.z[t] + s.vz[t] * ahead;
    }
    this.n++;
  }
}
