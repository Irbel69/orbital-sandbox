/** Hard cap on the steps of one prediction. */
export const MAX_PREDICT_STEPS = 20_000;
/** Below this many affordable steps a prediction is not worth computing (see `tooExpensive`). */
const MIN_PREDICT_STEPS = 10;
/** Shortest interval between two predict requests sent to the worker (ms), on top of one in flight. */
export const MIN_PREDICT_INTERVAL_MS = 100;
/** Points a prediction aims for (the sampling interval is chosen to stay at or below it). */
const TARGET_POINTS = 600;
/** Steps per period at least, so a tight orbit is still integrated accurately (Yoshida-4 at T/200). */
const STEPS_PER_PERIOD = 200;
/**
 * Pair evaluations one prediction may spend (3 force evaluations of M(M−1)/2 pairs per Yoshida-4 step,
 * plus M contact tests). It runs on the worker thread between simulation ticks, so it must stay short:
 * measured at ~70 ns per pair evaluation on the (slow, low-memory) dev machine, 1e6 is ~70 ms there.
 * In the Solar System (11 bodies + the new one) that is ~4,760 steps, about 6.5 months at dt = 1 h.
 */
export const PREDICT_WORK_BUDGET = 1e6;
/**
 * The work budget of the selected body's predicted path (O), refreshed every PATH_INTERVAL_MS while time
 * runs: about 17 ms on the dev machine at 70 ns per pair (2.4–5 ms in Node on a fast one). The worker
 * spreads it over ticks in slices of PATH_SLICE_WORK, so it never stalls one.
 */
export const PATH_WORK_BUDGET = 2.5e5;
/**
 * Pair evaluations of the path integrated per worker tick (and right away on the request): ~2.8 ms at the
 * dev machine's 70 ns per pair, so the whole budget takes at most 7 ticks (~115 ms) and the path keeps
 * its full quality (two periods at period/200).
 */
export const PATH_SLICE_WORK = 4e4;
/** Wall time between two predicted-path requests while time runs (ms). */
export const PATH_INTERVAL_MS = 1000;

type Vec = readonly [number, number, number];

/**
 * Period (s) of the two-body orbit with gravitational parameter `mu`, relative position `r` and velocity
 * `v`; Infinity if it is unbound (or parabolic), or degenerate (r = 0, mu ≤ 0).
 */
export function orbitPeriod(mu: number, r: Vec, v: Vec): number {
  const rLen = Math.hypot(r[0], r[1], r[2]);
  if (!(rLen > 0 && mu > 0)) return Infinity;
  const energy = (v[0] ** 2 + v[1] ** 2 + v[2] ** 2) / 2 - mu / rLen;
  if (!(energy < 0)) return Infinity;
  const a = -mu / (2 * energy);
  return 2 * Math.PI * Math.sqrt(a ** 3 / mu);
}

export interface PredictionSettings {
  dt: number;
  steps: number;
  sampleEvery: number;
  /** The budget allows fewer than 10 steps: do not predict (steps is 0). */
  tooExpensive: boolean;
}

/**
 * Pair evaluations of one prediction step with `massiveCount` massive bodies plus the predicted one: three
 * force evaluations of M(M−1)/2 pairs (Yoshida-4) and M contact tests.
 */
export function pairsPerStep(massiveCount: number): number {
  const m = massiveCount + 1;
  return 3 * ((m * (m - 1)) / 2) + m;
}

/**
 * Settings for one trajectory prediction: about two periods of the orbit around the dominant body at the
 * scenario's dt (or period/200 if that is finer), at most MAX_PREDICT_STEPS and at most what the work
 * budget allows for `massiveCount` massive bodies (plus the new one); and a sampling interval that gives
 * at most ~600 points. An unbound orbit (period Infinity) gets the cap. The budget always wins: if it
 * allows fewer than 10 steps (more than ~260 massive bodies), the result is `tooExpensive` with 0 steps.
 * `budget` (pair evaluations) defaults to PREDICT_WORK_BUDGET. With `periodDt`, a bound orbit is stepped at
 * period/200 even when that is coarser than the scenario's dt (the selected body's path: two whole periods
 * within a small budget, accurate enough for a preview).
 */
export function predictionSettings(
  opts: { period: number; baseDt: number; massiveCount: number; budget?: number; periodDt?: boolean },
): PredictionSettings {
  const { period, baseDt, massiveCount, budget: work = PREDICT_WORK_BUDGET, periodDt = false } = opts;
  const bound = Number.isFinite(period) && period > 0;
  const finer = bound ? Math.min(baseDt, period / STEPS_PER_PERIOD) : baseDt;
  const dt = bound && periodDt ? period / STEPS_PER_PERIOD : finer;
  const budget = Math.floor(work / pairsPerStep(massiveCount));
  if (budget < MIN_PREDICT_STEPS) return { dt, steps: 0, sampleEvery: 1, tooExpensive: true };
  const wanted = bound ? Math.ceil((2 * period) / dt) : MAX_PREDICT_STEPS;
  const steps = Math.min(wanted, MAX_PREDICT_STEPS, budget);
  return { dt, steps, sampleEvery: Math.max(1, Math.ceil(steps / TARGET_POINTS)), tooExpensive: false };
}

/** Time source and timer for `PredictionThrottle`, injectable for tests. */
export interface ThrottleClock {
  now(): number;
  setTimer(fn: () => void, ms: number): void;
}

const realClock: ThrottleClock = {
  now: () => performance.now(),
  setTimer: (fn, ms) => {
    setTimeout(fn, ms);
  },
};

/**
 * Keeps at most one prediction request in flight, and sends at most one every MIN_PREDICT_INTERVAL_MS.
 * A request that cannot go out yet is held, replacing any held earlier, and sent when the answer arrives
 * and the interval has passed (a timer covers the rest of the interval). `receive` says whether a response
 * is fresh: newer than any delivered and than the last `cancel`/`reset`. Pure apart from the injected
 * clock, so the client's logic can be tested.
 */
export class PredictionThrottle<R extends { requestId: number }> {
  private nextId = 1;
  private inFlight: number | null = null;
  private queued: R | null = null;
  /** Responses with an id at or below this are stale. */
  private floor = 0;
  private lastSentAt = -Infinity;
  private timerPending = false;

  constructor(
    private readonly send: (req: R) => void,
    private readonly clock: ThrottleClock = realClock,
  ) {}

  /** Builds a request with a new id (sent now if allowed, else held) and returns the id. */
  request(build: (requestId: number) => R): number {
    const req = build(this.nextId++);
    this.queued = req;
    this.pump();
    return req.requestId;
  }

  /** A response arrived: frees the slot if it was in flight. Returns true if it is fresh. */
  receive(requestId: number): boolean {
    if (requestId === this.inFlight) {
      this.inFlight = null;
      this.pump();
    }
    if (requestId <= this.floor) return false;
    this.floor = requestId;
    return true;
  }

  /** Aiming ended: drop the held request and every response to requests made so far. */
  cancel(): void {
    this.queued = null;
    this.floor = this.nextId - 1;
  }

  /** The worker restarted or reloaded: also forget the request in flight (its response may never come). */
  reset(): void {
    this.cancel();
    this.inFlight = null;
  }

  /** Sends the held request if nothing is in flight and the interval has passed; else arms one timer. */
  private pump(): void {
    if (this.inFlight !== null || !this.queued) return;
    const wait = this.lastSentAt + MIN_PREDICT_INTERVAL_MS - this.clock.now();
    if (wait > 0) {
      if (!this.timerPending) {
        this.timerPending = true;
        this.clock.setTimer(() => {
          this.timerPending = false;
          this.pump();
        }, wait);
      }
      return;
    }
    const req = this.queued;
    this.queued = null;
    this.inFlight = req.requestId;
    this.lastSentAt = this.clock.now();
    this.send(req);
  }
}
