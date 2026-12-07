import { resolveCollisions, type CollisionEvent } from './collisions';
import { DEFAULT_DEBRIS, expireDebris, spawnDebris, type DebrisOptions } from './debris';
import { yoshida4 } from './integrator';
import { mulberry32, type Rng } from './rng';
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

export interface Snapshot {
  time: number;
  /** Unstepped remainder from advance(), so a restore replays exactly. */
  pending: number;
  state: BodyState;
}

export class Simulation {
  state = new BodyState();
  /** Simulated seconds since the scenario epoch. */
  time = 0;
  dt: number;
  softening: number;
  collisions: boolean;
  debris: DebrisOptions | null;
  private rng: Rng;
  private pending = 0;
  private events: CollisionEvent[] = [];

  /** Throws RangeError unless `opts.dt` is finite and positive. */
  constructor(opts: SimulationOptions) {
    checkDt(opts.dt);
    this.dt = opts.dt;
    this.softening = opts.softening ?? 0;
    this.collisions = opts.collisions ?? true;
    this.debris = opts.debris === undefined ? DEFAULT_DEBRIS : opts.debris;
    this.rng = mulberry32(opts.seed ?? 1);
  }

  /** One step of `dt`: collisions → debris spawn and expiry → Yoshida-4. */
  step(): void {
    const s = this.state;
    if (this.collisions) {
      for (const ev of resolveCollisions(s, this.dt)) {
        if (this.debris) spawnDebris(s, ev, this.time, this.rng, this.debris);
        this.events.push(ev);
      }
    }
    if (this.debris) expireDebris(s, this.time, this.debris.lifetime);
    yoshida4(s, this.dt, this.softening);
    this.time += this.dt;
  }

  /**
   * Advances by `seconds` in whole steps; the remainder carries over. Returns the number of steps taken.
   * Throws RangeError (and changes nothing) if `seconds` is negative or not finite, or if `dt` is not
   * finite and positive: either would hang the loop or poison the remainder with NaN.
   */
  advance(seconds: number): number {
    checkDt(this.dt);
    if (!(Number.isFinite(seconds) && seconds >= 0)) {
      throw new RangeError(`seconds must be finite and >= 0, got ${seconds}`);
    }
    this.pending += seconds;
    let steps = 0;
    while (this.pending >= this.dt) {
      this.step();
      this.pending -= this.dt;
      steps++;
    }
    return steps;
  }

  /** Collision events since the last call. */
  drainEvents(): CollisionEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }

  snapshot(): Snapshot {
    return { time: this.time, pending: this.pending, state: this.state.clone() };
  }

  /** Restores the bodies and time. The RNG is not rewound, so debris after a restore may differ. */
  restore(snap: Snapshot): void {
    this.state = snap.state.clone();
    this.time = snap.time;
    this.pending = snap.pending;
  }
}
