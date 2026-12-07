import { G } from './constants';
import { BodyState, Kind } from './state';

/**
 * Fills ax/ay/az with the gravitational acceleration on every body.
 * Each pair is visited once and contributes ±F, which keeps momentum conservation exact.
 * Only massive bodies pull; pairs of two test particles are skipped. The result does not
 * depend on the order of the bodies.
 * Records `softening` in `s.accSoftening` so integrators can tell whether the cache matches.
 * `softening` (m) replaces r² with r² + ε² for collisionless systems such as galaxies.
 */
export function computeAccelerations(s: BodyState, softening = 0): void {
  const n = s.count;
  const { x, y, z, ax, ay, az, mass, kind } = s;
  const eps2 = softening * softening;
  ax.fill(0, 0, n);
  ay.fill(0, 0, n);
  az.fill(0, 0, n);
  for (let i = 0; i < n; i++) {
    const mi = kind[i] === Kind.Massive;
    const xi = x[i], yi = y[i], zi = z[i];
    const gmi = G * mass[i];
    for (let j = i + 1; j < n; j++) {
      const mj = kind[j] === Kind.Massive;
      if (!mi && !mj) continue;
      const dx = x[j] - xi, dy = y[j] - yi, dz = z[j] - zi;
      const r2 = dx * dx + dy * dy + dz * dz + eps2;
      const inv = 1 / (r2 * Math.sqrt(r2));
      if (mi) {
        ax[j] -= gmi * dx * inv;
        ay[j] -= gmi * dy * inv;
        az[j] -= gmi * dz * inv;
      }
      if (mj) {
        const gmj = G * mass[j];
        ax[i] += gmj * dx * inv;
        ay[i] += gmj * dy * inv;
        az[i] += gmj * dz * inv;
      }
    }
  }
  s.accValid = true;
  s.accSoftening = softening;
}
