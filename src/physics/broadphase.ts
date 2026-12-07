import { BodyState, Kind } from './state';

// Scratch arrays, reused across calls and grown as needed (like gravity.ts), so a pass allocates little.
let lo = new Float64Array(64);
let hi = new Float64Array(64);
let massiveIdx = new Int32Array(64);
let testIdx = new Int32Array(64);

/**
 * Padding on each interval: relative to the radius and sweep length, and to |x| (a few ulps would do;
 * 1e-12 is ~4500 ulps). It only adds candidates, never removes one, so the narrow phase still decides;
 * it keeps a pair that touches exactly at the rounding limit from being dropped by the broadphase.
 */
const PAD_REL = 1e-9;
const PAD_X = 1e-12;

/**
 * Sort-and-sweep broadphase on the x axis. Each body's interval is the swept AABB of the coming step,
 * [min(x, x + vx·dt) − r, max(x, x + vx·dt) + r] (slightly padded). Calls `visit(a, b)` once for every
 * massive–massive and test–massive pair whose intervals overlap, in no particular order and with no
 * order between a and b. Test–test pairs are never visited, nor scanned: massive bodies and test
 * particles are sorted separately, and the test × massive pairs come from a merge of the two lists.
 * Any pair that touches within the step under straight-line motion is visited (the narrow phase's
 * contact implies overlapping x intervals).
 */
export function sweepPairs(s: BodyState, dt: number, visit: (a: number, b: number) => void): void {
  const n = s.count;
  if (lo.length < n) {
    const cap = Math.max(n, 2 * lo.length);
    lo = new Float64Array(cap);
    hi = new Float64Array(cap);
    massiveIdx = new Int32Array(cap);
    testIdx = new Int32Array(cap);
  }
  const L = lo, H = hi;
  const { x, vx, radius, kind } = s;
  let nm = 0, nt = 0;
  for (let i = 0; i < n; i++) {
    const x0 = x[i], x1 = x0 + vx[i] * dt, r = radius[i];
    const pad = PAD_REL * (r + Math.abs(x1 - x0)) + PAD_X * (Math.abs(x0) + Math.abs(x1));
    L[i] = Math.min(x0, x1) - r - pad;
    H[i] = Math.max(x0, x1) + r + pad;
    if (kind[i] === Kind.Massive) massiveIdx[nm++] = i;
    else testIdx[nt++] = i;
  }
  const byLo = (a: number, b: number) => L[a] - L[b];
  const M = massiveIdx.subarray(0, nm).sort(byLo);
  const T = testIdx.subarray(0, nt).sort(byLo);

  // Massive × massive: each body scans forward over the bodies that start inside its interval.
  for (let a = 0; a < nm; a++) {
    const i = M[a], h = H[i];
    for (let b = a + 1; b < nm && L[M[b]] <= h; b++) visit(i, M[b]);
  }
  if (nt === 0 || nm === 0) return;

  // Test × massive: a pair overlaps iff the later-starting one starts inside the other's interval.
  // The massive body scans when the test particle starts at or after it, the test particle scans when
  // the massive body starts strictly after it, so each pair is visited exactly once.
  for (let a = 0, p = 0; a < nm; a++) {
    const m = M[a], l = L[m], h = H[m];
    while (p < nt && L[T[p]] < l) p++;
    for (let q = p; q < nt && L[T[q]] <= h; q++) visit(m, T[q]);
  }
  for (let a = 0, p = 0; a < nt; a++) {
    const t = T[a], l = L[t], h = H[t];
    while (p < nm && L[M[p]] <= l) p++;
    for (let q = p; q < nm && L[M[q]] <= h; q++) visit(t, M[q]);
  }
}
