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
}

export interface Prediction {
  /** Positions of the new body (x, y, z per point, world frame, m): the start, every `sampleEvery` steps, and the end. */
  points: Float64Array;
  /** Id (in the input state) of the massive body the new body hits, or null. */
  impactId: number | null;
  /** Point index of the impact (the last point, at first contact), or -1 without an impact. */
  impactIndex: number;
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
  const { dt, steps, sampleEvery, softening = 0 } = opts;
  if (!(Number.isFinite(dt) && dt > 0)) throw new RangeError(`dt must be finite and > 0, got ${dt}`);
  if (!(Number.isInteger(steps) && steps >= 0)) throw new RangeError(`steps must be an integer >= 0, got ${steps}`);
  if (!(Number.isInteger(sampleEvery) && sampleEvery >= 1)) {
    throw new RangeError(`sampleEvery must be an integer >= 1, got ${sampleEvery}`);
  }

  const s = state.clone();
  for (let i = s.count - 1; i >= 0; i--) if (s.kind[i] === Kind.Test) s.removeAt(i);
  s.add(body);
  // Nothing is removed from here on, so the new body keeps the last index.
  const k = s.count - 1;
  const points = new Float64Array(3 * (2 + Math.floor(steps / sampleEvery)));
  let n = 0;
  const push = (x: number, y: number, z: number) => {
    points[3 * n] = x;
    points[3 * n + 1] = y;
    points[3 * n + 2] = z;
    n++;
  };
  push(s.x[k], s.y[k], s.z[k]);

  for (let step = 0; step < steps; step++) {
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
      push(s.x[k] + s.vx[k] * first, s.y[k] + s.vy[k] * first, s.z[k] + s.vz[k] * first);
      return { points: points.slice(0, 3 * n), impactId: s.id[hit], impactIndex: n - 1 };
    }
    yoshida4(s, dt, softening);
    if ((step + 1) % sampleEvery === 0) push(s.x[k], s.y[k], s.z[k]);
  }
  if (steps % sampleEvery !== 0) push(s.x[k], s.y[k], s.z[k]);
  return { points: points.slice(0, 3 * n), impactId: null, impactIndex: -1 };
}
