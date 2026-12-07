import { G } from './constants';
import { BodyState, Kind } from './state';

/**
 * Largest dt that resolves every massive pair's two-body period (separation taken as the semi-major axis)
 * with `stepsPerOrbit` steps. O(n²): call it occasionally, not every step.
 * Returns Infinity with fewer than two massive bodies, and 0 for coincident massive bodies when
 * `softening` is 0, so callers must clamp the result before using it as a step.
 */
export function maxStableDt(s: BodyState, softening = 0, stepsPerOrbit = 200): number {
  const eps2 = softening * softening;
  let minPeriod = Infinity;
  for (let i = 0; i < s.count; i++) {
    if (s.kind[i] !== Kind.Massive) continue;
    for (let j = i + 1; j < s.count; j++) {
      if (s.kind[j] !== Kind.Massive) continue;
      const r2 = (s.x[j] - s.x[i]) ** 2 + (s.y[j] - s.y[i]) ** 2 + (s.z[j] - s.z[i]) ** 2 + eps2;
      const period = 2 * Math.PI * Math.sqrt(r2 ** 1.5 / (G * (s.mass[i] + s.mass[j])));
      if (period < minPeriod) minPeriod = period;
    }
  }
  return minPeriod / stepsPerOrbit;
}
