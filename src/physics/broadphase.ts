import { BodyState, Kind } from './state';

/** Candidate pairs of one sweep: (a[k], b[k]) for k < count, in no particular order within or between pairs. */
export interface PairList {
  a: Int32Array;
  b: Int32Array;
  count: number;
}

// Scratch arrays, reused across calls and grown as needed (like gravity.ts), so a pass allocates little.
let lo = new Float64Array(64);
let hi = new Float64Array(64);
let massiveIdx = new Int32Array(64);
let testIdx = new Int32Array(64);
let seen = new Uint8Array(64);
const pairs: PairList = { a: new Int32Array(256), b: new Int32Array(256), count: 0 };

/**
 * The sort order of each state's test particles from its previous sweep: id and the index it had. Particles
 * move little between steps, so starting from it the insertion sort below is close to O(n). An index is
 * trusted only if the same id is still there (swap-removal moves a few bodies), else the id is looked up.
 * Only a hint: whatever it holds, every test particle is included exactly once and then sorted.
 */
interface KeptOrder {
  ids: Uint32Array;
  idx: Int32Array;
  count: number;
}
const testOrder = new WeakMap<BodyState, KeptOrder>();

/**
 * Padding on each interval: relative to the radius and sweep length, and to |x| (a few ulps would do;
 * 1e-12 is ~4500 ulps). It only adds candidates, never removes one, so the narrow phase still decides;
 * it keeps a pair that touches exactly at the rounding limit from being dropped by the broadphase.
 */
const PAD_REL = 1e-9;
const PAD_X = 1e-12;

function push(a: number, b: number): void {
  const k = pairs.count;
  if (k === pairs.a.length) {
    const na = new Int32Array(2 * k), nb = new Int32Array(2 * k);
    na.set(pairs.a);
    nb.set(pairs.b);
    pairs.a = na;
    pairs.b = nb;
  }
  pairs.a[k] = a;
  pairs.b[k] = b;
  pairs.count = k + 1;
}

/**
 * Sorts idx[0..n) by L ascending: insertion sort, which is near O(n) on the nearly sorted order kept from
 * the previous step. Once the elements moved exceed a few per element (a shuffled order), it falls back to
 * the library sort for the rest.
 */
function sortByLo(idx: Int32Array, n: number, L: Float64Array): void {
  const limit = 8 * n + 64;
  let moves = 0;
  for (let k = 1; k < n; k++) {
    const v = idx[k], key = L[v];
    let j = k - 1;
    while (j >= 0 && L[idx[j]] > key) {
      idx[j + 1] = idx[j];
      j--;
    }
    idx[j + 1] = v;
    moves += k - 1 - j;
    if (moves > limit) {
      idx.subarray(0, n).sort((a, b) => L[a] - L[b]);
      return;
    }
  }
}

/**
 * Sort-and-sweep broadphase on the x axis. Each body's interval is the swept AABB of the coming step,
 * [min(x, x + vx·dt) − r, max(x, x + vx·dt) + r] (slightly padded). Returns every massive–massive and
 * test–massive pair whose intervals overlap, once each, in no particular order and with no order between
 * a and b. The list is a reused buffer, valid until the next call. Test–test pairs are never listed, nor
 * scanned: massive bodies and test particles are sorted separately, and the test × massive pairs come from
 * a merge of the two lists. Any pair that touches within the step under straight-line motion is listed
 * (the narrow phase's contact implies overlapping x intervals).
 *
 * Test particles (usually most of the bodies) keep their sorted order between calls on the same state,
 * so re-sorting them is nearly linear.
 */
export function sweepPairs(s: BodyState, dt: number): PairList {
  const n = s.count;
  if (lo.length < n) {
    const cap = Math.max(n, 2 * lo.length);
    lo = new Float64Array(cap);
    hi = new Float64Array(cap);
    massiveIdx = new Int32Array(cap);
    testIdx = new Int32Array(cap);
    seen = new Uint8Array(cap);
  }
  const L = lo, H = hi, M = massiveIdx, T = testIdx;
  const { x, vx, radius, kind, id } = s;
  let nm = 0, nt = 0;
  for (let i = 0; i < n; i++) {
    const x0 = x[i], x1 = x0 + vx[i] * dt, r = radius[i];
    const pad = PAD_REL * (r + Math.abs(x1 - x0)) + PAD_X * (Math.abs(x0) + Math.abs(x1));
    L[i] = Math.min(x0, x1) - r - pad;
    H[i] = Math.max(x0, x1) + r + pad;
    if (kind[i] === Kind.Massive) M[nm++] = i;
  }

  // Test particles: last call's order first (those still alive), then any new ones.
  seen.fill(0, 0, n);
  const prev = testOrder.get(s);
  if (prev) {
    const pIds = prev.ids, pIdx = prev.idx;
    for (let k = 0; k < prev.count; k++) {
      const want = pIds[k];
      let i = pIdx[k];
      if (!(i < n && id[i] === want)) i = s.indexOf(want);
      if (i >= 0 && kind[i] === Kind.Test && !seen[i]) {
        seen[i] = 1;
        T[nt++] = i;
      }
    }
  }
  for (let i = 0; i < n; i++) if (kind[i] === Kind.Test && !seen[i]) T[nt++] = i;

  sortByLo(M, nm, L);
  sortByLo(T, nt, L);
  let order = prev;
  if (!order || order.ids.length < nt) {
    const cap = Math.max(16, 2 * nt);
    order = { ids: new Uint32Array(cap), idx: new Int32Array(cap), count: 0 };
    testOrder.set(s, order);
  }
  for (let k = 0; k < nt; k++) {
    order.ids[k] = id[T[k]];
    order.idx[k] = T[k];
  }
  order.count = nt;

  pairs.count = 0;
  // Massive × massive: each body scans forward over the bodies that start inside its interval.
  for (let a = 0; a < nm; a++) {
    const i = M[a], h = H[i];
    for (let b = a + 1; b < nm && L[M[b]] <= h; b++) push(i, M[b]);
  }
  if (nt === 0 || nm === 0) return pairs;

  // Test × massive: a pair overlaps iff the later-starting one starts inside the other's interval.
  // The massive body scans when the test particle starts at or after it, the test particle scans when
  // the massive body starts strictly after it, so each pair is listed exactly once.
  for (let a = 0, p = 0; a < nm; a++) {
    const m = M[a], l = L[m], h = H[m];
    while (p < nt && L[T[p]] < l) p++;
    for (let q = p; q < nt && L[T[q]] <= h; q++) push(m, T[q]);
  }
  for (let a = 0, p = 0; a < nt; a++) {
    const t = T[a], l = L[t], h = H[t];
    while (p < nm && L[M[p]] <= l) p++;
    for (let q = p; q < nm && L[M[q]] <= h; q++) push(t, M[q]);
  }
  return pairs;
}
