import { G } from './constants';
import { BodyState, Kind } from './state';

// Scratch arrays, reused across calls and grown as needed, so a step allocates nothing: index lists, and
// the massive bodies' positions and G·m packed contiguously, so the inner loops read sequential memory
// instead of gathering through an index array and recomputing G·m for every pair.
let massiveIdx = new Int32Array(64);
let testIdx = new Int32Array(64);
let mx = new Float64Array(64);
let my = new Float64Array(64);
let mz = new Float64Array(64);
let mgm = new Float64Array(64);

/**
 * Fills ax/ay/az with the gravitational acceleration on every body, in O(M² + N·M) for M massive
 * bodies and N test particles.
 * Massive pairs are visited once and contribute ±F, which keeps momentum conservation exact.
 * Test particles then feel every massive body one way; pairs of two test particles are never visited.
 * The result does not depend on the order of the bodies (up to rounding), and the arithmetic is exactly
 * that of the plain kernel (gravity.test.ts checks bit-identity), only the memory layout differs.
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
    mx = new Float64Array(cap);
    my = new Float64Array(cap);
    mz = new Float64Array(cap);
    mgm = new Float64Array(cap);
  }
  const mIdx = massiveIdx, tIdx = testIdx, X = mx, Y = my, Z = mz, GM = mgm;
  let nm = 0, nt = 0;
  for (let i = 0; i < n; i++) {
    if (kind[i] === Kind.Massive) {
      X[nm] = x[i];
      Y[nm] = y[i];
      Z[nm] = z[i];
      GM[nm] = G * mass[i];
      mIdx[nm++] = i;
    } else tIdx[nt++] = i;
  }
  ax.fill(0, 0, n);
  ay.fill(0, 0, n);
  az.fill(0, 0, n);

  // Massive × massive: each pair once, equal and opposite.
  for (let a = 0; a < nm; a++) {
    const i = mIdx[a];
    const xi = X[a], yi = Y[a], zi = Z[a];
    const gmi = GM[a];
    let axi = 0, ayi = 0, azi = 0;
    for (let b = a + 1; b < nm; b++) {
      const j = mIdx[b];
      const dx = X[b] - xi, dy = Y[b] - yi, dz = Z[b] - zi;
      const r2 = dx * dx + dy * dy + dz * dz + eps2;
      const inv = 1 / (r2 * Math.sqrt(r2));
      const gmj = GM[b];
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
      const dx = X[b] - xi, dy = Y[b] - yi, dz = Z[b] - zi;
      const r2 = dx * dx + dy * dy + dz * dz + eps2;
      const f = GM[b] / (r2 * Math.sqrt(r2));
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
