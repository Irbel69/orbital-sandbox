/** Hard cap on the steps of one prediction. */
export const MAX_PREDICT_STEPS = 20_000;
/** Fewest steps a prediction takes, whatever the work budget says. */
const MIN_PREDICT_STEPS = 100;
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
}

/**
 * Settings for one trajectory prediction: about two periods of the orbit around the dominant body at the
 * scenario's dt (or period/200 if that is finer), at most MAX_PREDICT_STEPS and at most what the work
 * budget allows for `massiveCount` massive bodies (plus the new one), never fewer than 100 steps; and a
 * sampling interval that gives at most ~600 points. An unbound orbit (period Infinity) gets the cap.
 */
export function predictionSettings(opts: { period: number; baseDt: number; massiveCount: number }): PredictionSettings {
  const { period, baseDt, massiveCount } = opts;
  const bound = Number.isFinite(period) && period > 0;
  const dt = bound ? Math.min(baseDt, period / STEPS_PER_PERIOD) : baseDt;
  const m = massiveCount + 1;
  const pairsPerStep = 3 * ((m * (m - 1)) / 2) + m;
  const budget = Math.max(MIN_PREDICT_STEPS, Math.floor(PREDICT_WORK_BUDGET / pairsPerStep));
  const wanted = bound ? Math.ceil((2 * period) / dt) : MAX_PREDICT_STEPS;
  const steps = Math.min(wanted, MAX_PREDICT_STEPS, budget);
  return { dt, steps, sampleEvery: Math.max(1, Math.ceil(steps / TARGET_POINTS)) };
}

/**
 * Keeps at most one prediction request in flight. A request made while one is in flight is held, replacing
 * any held earlier, and sent when the response arrives. `receive` says whether a response is fresh: newer
 * than any delivered and than the last `cancel`/`reset`. Pure, so the client's logic can be tested.
 */
export class PredictionThrottle<R extends { requestId: number }> {
  private nextId = 1;
  private inFlight: number | null = null;
  private queued: R | null = null;
  /** Responses with an id at or below this are stale. */
  private floor = 0;

  constructor(private readonly send: (req: R) => void) {}

  /** Builds a request with a new id (sent now if idle, else held) and returns the id. */
  request(build: (requestId: number) => R): number {
    const req = build(this.nextId++);
    if (this.inFlight === null) {
      this.inFlight = req.requestId;
      this.send(req);
    } else {
      this.queued = req;
    }
    return req.requestId;
  }

  /** A response arrived: sends the held request if this one was in flight. Returns true if it is fresh. */
  receive(requestId: number): boolean {
    if (requestId === this.inFlight) {
      this.inFlight = null;
      const next = this.queued;
      this.queued = null;
      if (next) {
        this.inFlight = next.requestId;
        this.send(next);
      }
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
}
