import { resolveCollisions, type CollisionEvent } from './collisions';
import { DEFAULT_DEBRIS, expireDebris, spawnDebris, type DebrisOptions } from './debris';
import { yoshida4 } from './integrator';
import { mulberry32, type Mulberry32 } from './rng';
import { BodyState } from './state';

function checkDt(dt: number): void {
  if (!(Number.isFinite(dt) && dt > 0)) throw new RangeError(`dt must be finite and > 0, got ${dt}`);
}

export interface SimulationOptions {
  /** Fixed step (s). */
  dt: number;
  /** Gravitational softening length (m). */
  softening?: number;
  collisions?: boolean;
  /** null disables debris. */
  debris?: DebrisOptions | null;
  seed?: number;
}

/** Everything in a Snapshot but the bodies. */
export type SimClock = Omit<Snapshot, 'state'>;

export interface Snapshot {
  /** Simulated time (s) at the snapshot. */
  time: number;
  /** Total steps taken. */
  steps: number;
  /** The clock: time = epochTime + epochSteps · epochDt (see Simulation.time). */
  epochTime: number;
  epochSteps: number;
  epochDt: number;
  /** Unstepped remainder from advance(), so a restore replays exactly. */
  pending: number;
  /** RNG state, so debris after a restore replays exactly. */
  rngState: number;
  state: BodyState;
}

/** Fraction of a step forgiven when counting whole steps, so 0.3 / 0.1 = 2.9999999999999996 counts as 3. */
const STEP_SLACK = 1e-9;

export class Simulation {
  state = new BodyState();
  /** Fixed step (s). May be changed between steps; time stays continuous. */
  dt: number;
  softening: number;
  collisions: boolean;
  debris: DebrisOptions | null;
  private rng: Mulberry32;
  private pending = 0;
  private events: CollisionEvent[] = [];
  private totalSteps = 0;
  // Time is epochTime + epochSteps · epochDt, an integer count of steps rather than a running sum,
  // so it does not drift. The epoch moves to the current time whenever dt changes.
  private epochTime = 0;
  private epochSteps = 0;
  private epochDt: number;

  /** Throws RangeError unless `opts.dt` is finite and positive. */
  constructor(opts: SimulationOptions) {
    checkDt(opts.dt);
    this.dt = opts.dt;
    this.epochDt = opts.dt;
    this.softening = opts.softening ?? 0;
    this.collisions = opts.collisions ?? true;
    this.debris = opts.debris === undefined ? DEFAULT_DEBRIS : opts.debris;
    this.rng = mulberry32(opts.seed ?? 1);
  }

  /** Simulated seconds since the scenario epoch. */
  get time(): number {
    return this.epochTime + this.epochSteps * this.epochDt;
  }

  /**
   * Sets the clock to `t` (s since J2000) by starting a new step epoch there, so time stays exact
   * (t + steps · dt) afterwards. Discards the unstepped remainder of advance(); bodies, step count
   * and RNG are untouched. Throws RangeError (changing nothing) unless `t` is finite.
   */
  setTime(t: number): void {
    if (!Number.isFinite(t)) throw new RangeError(`time must be finite, got ${t}`);
    this.epochTime = t;
    this.epochSteps = 0;
    this.epochDt = this.dt;
    this.pending = 0;
  }

  /** Total steps taken. */
  get steps(): number {
    return this.totalSteps;
  }

  /**
   * One step of `dt`: collisions → debris spawn and expiry → Yoshida-4.
   * Throws RangeError if `dt` is not finite and positive.
   */
  step(): void {
    checkDt(this.dt);
    if (this.dt !== this.epochDt) {
      this.epochTime = this.time;
      this.epochSteps = 0;
      this.epochDt = this.dt;
    }
    const s = this.state;
    const time = this.time;
    if (this.collisions) {
      for (const ev of resolveCollisions(s, this.dt)) {
        if (this.debris) spawnDebris(s, ev, time, this.rng, this.debris);
        this.events.push(ev);
      }
    }
    if (this.debris) expireDebris(s, time, this.debris.lifetime);
    yoshida4(s, this.dt, this.softening);
    this.epochSteps++;
    this.totalSteps++;
  }

  /**
   * Advances by `seconds` in whole steps; the remainder carries over. Returns the number of steps taken.
   * A remainder within STEP_SLACK of a whole step counts as one, so rounding never loses a step.
   * Throws RangeError (and changes nothing) if `seconds` is negative or not finite, or if `dt` is not
   * finite and positive: either would hang the loop or poison the remainder with NaN.
   */
  advance(seconds: number): number {
    checkDt(this.dt);
    if (!(Number.isFinite(seconds) && seconds >= 0)) {
      throw new RangeError(`seconds must be finite and >= 0, got ${seconds}`);
    }
    const dt = this.dt;
    this.pending += seconds;
    const steps = Math.floor(this.pending / dt + STEP_SLACK);
    this.pending = Math.max(0, this.pending - steps * dt);
    for (let k = 0; k < steps; k++) this.step();
    return steps;
  }

  /** Collision events since the last call. */
  drainEvents(): CollisionEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }

  /** The clock, remainder and RNG: a snapshot without the bodies (cheap, nothing is cloned). */
  clock(): SimClock {
    return {
      time: this.time,
      steps: this.totalSteps,
      epochTime: this.epochTime,
      epochSteps: this.epochSteps,
      epochDt: this.epochDt,
      pending: this.pending,
      rngState: this.rng.state,
    };
  }

  snapshot(): Snapshot {
    return { ...this.clock(), state: this.state.clone() };
  }

  /**
   * Restores the bodies, clock, remainder and RNG, and discards undrained events. With the same
   * settings (dt, softening, collisions, debris) the run then replays bit-for-bit. Settings are not
   * part of the snapshot; a different dt starts a new clock epoch at the restored time.
   * Replaces `state` with a new object, so holders of the old reference must re-read it.
   */
  restore(snap: Snapshot): void {
    this.state = snap.state.clone();
    this.totalSteps = snap.steps;
    this.epochTime = snap.epochTime;
    this.epochSteps = snap.epochSteps;
    this.epochDt = snap.epochDt;
    this.pending = snap.pending;
    this.rng.state = snap.rngState;
    this.events = [];
  }
}
