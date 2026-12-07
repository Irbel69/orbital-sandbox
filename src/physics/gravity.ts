import { G } from './constants';
import { BodyState, Kind } from './state';

// Scratch index lists, reused across calls and grown as needed, so a step allocates nothing.
let massiveIdx = new Int32Array(64);
let testIdx = new Int32Array(64);

/**
 * Fills ax/ay/az with the gravitational acceleration on every body, in O(M² + N·M) for M massive
 * bodies and N test particles.
 * Massive pairs are visited once and contribute ±F, which keeps momentum conservation exact.
 * Test particles then feel every massive body one way; pairs of two test particles are never visited.
 * The result does not depend on the order of the bodies (up to rounding).
 * Records `softening` in `s.accSoftening` so integrators can tell whether the cache matches.
 * `softening` (m) replaces r² with r² + ε² for collisionless systems such as galaxies.
 */
export function computeAccelerations(s: BodyState, softening = 0): void {
  const n = s.count;
  const { x, y, z, ax, ay, az, mass, kind } = s;
  const eps2 = softening * softening;
  if (massiveIdx.length < n) {
    const cap = Math.max(n, 2 * massiveIdx.length);
    massiveIdx = new Int32Array(cap);
    testIdx = new Int32Array(cap);
  }
  const mIdx = massiveIdx, tIdx = testIdx;
  let nm = 0, nt = 0;
  for (let i = 0; i < n; i++) {
    if (kind[i] === Kind.Massive) mIdx[nm++] = i;
    else tIdx[nt++] = i;
  }
  ax.fill(0, 0, n);
  ay.fill(0, 0, n);
  az.fill(0, 0, n);

  // Massive × massive: each pair once, equal and opposite.
  for (let a = 0; a < nm; a++) {
    const i = mIdx[a];
    const xi = x[i], yi = y[i], zi = z[i];
    const gmi = G * mass[i];
    let axi = 0, ayi = 0, azi = 0;
    for (let b = a + 1; b < nm; b++) {
      const j = mIdx[b];
      const dx = x[j] - xi, dy = y[j] - yi, dz = z[j] - zi;
      const r2 = dx * dx + dy * dy + dz * dz + eps2;
      const inv = 1 / (r2 * Math.sqrt(r2));
      const gmj = G * mass[j];
      axi += gmj * dx * inv;
      ayi += gmj * dy * inv;
      azi += gmj * dz * inv;
      ax[j] -= gmi * dx * inv;
      ay[j] -= gmi * dy * inv;
      az[j] -= gmi * dz * inv;
    }
    ax[i] += axi;
    ay[i] += ayi;
    az[i] += azi;
  }

  // Massive → test, one way.
  for (let t = 0; t < nt; t++) {
    const i = tIdx[t];
    const xi = x[i], yi = y[i], zi = z[i];
    let axi = 0, ayi = 0, azi = 0;
    for (let b = 0; b < nm; b++) {
      const j = mIdx[b];
      const dx = x[j] - xi, dy = y[j] - yi, dz = z[j] - zi;
      const r2 = dx * dx + dy * dy + dz * dz + eps2;
      const f = (G * mass[j]) / (r2 * Math.sqrt(r2));
      axi += f * dx;
      ayi += f * dy;
      azi += f * dz;
    }
    ax[i] = axi;
    ay[i] = ayi;
    az[i] = azi;
  }
  s.accValid = true;
  s.accSoftening = softening;
}
