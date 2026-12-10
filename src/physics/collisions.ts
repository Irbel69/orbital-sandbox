import { sweepPairs } from './broadphase';
import { BodyState, Kind } from './state';

export interface CollisionEvent {
  survivorId: number;
  absorbedId: number;
  /** Unit vector from the survivor's centre towards the absorbed body, at the moment of first contact. */
  nx: number;
  ny: number;
  nz: number;
  impactSpeed: number;
  /** Kinetic energy of the relative motion, ½·μ·v² (J). */
  impactEnergy: number;
  /**
   * Impact site (m): the surface point of the survivor along the impact normal, at the end of the
   * collision pass (the start of the step), i.e. right after the merge.
   */
  x: number;
  y: number;
  z: number;
}

/** A touching pair (i < j) and the time of first contact within the step. */
interface Contact {
  i: number;
  j: number;
  tc: number;
}

/**
 * Finds every pair that touches during the coming step of length `dt`, assuming straight-line
 * relative motion (a swept test, so fast bodies cannot tunnel through each other). Candidate pairs
 * come from the sort-and-sweep broadphase (`sweepPairs`), so the cost is O(n log n + candidates).
 * Massive + massive pairs merge; a test particle that touches a massive body is removed.
 * Pairs are processed in order of first contact, so the earliest contacts merge first.
 * Returns one event per merge; every event's `survivorId` is the body that survives the whole pass
 * (in a chain, the final survivor), so it still exists when the caller spawns debris.
 *
 * The merged body is placed at the pair's centre of mass at the start of the step, which can be up
 * to `dt` before the bodies visibly touch. This is intentional: it conserves the centre of mass and
 * the momentum exactly.
 */
export function resolveCollisions(s: BodyState, dt: number): CollisionEvent[] {
  const contacts: Contact[] = [];
  const { a, b, count } = sweepPairs(s, dt);
  for (let k = 0; k < count; k++) {
    const i = Math.min(a[k], b[k]), j = Math.max(a[k], b[k]);
    const tc = contactTime(s, i, j, dt);
    // A Contact object only for an actual contact (rare), not per candidate.
    if (tc >= 0) contacts.push({ i, j, tc });
  }
  return resolveContacts(s, contacts);
}

/**
 * The same as `resolveCollisions`, but tests every massive × massive and test × massive pair (O(N·M)).
 * The reference the broadphase is tested against; not for production use.
 * @internal
 */
export function resolveCollisionsBruteForce(s: BodyState, dt: number): CollisionEvent[] {
  const n = s.count;
  const { kind } = s;
  const contacts: Contact[] = [];

  // Test–test pairs never interact, so only massive × massive and test × massive pairs are visited.
  const massive: number[] = [];
  const other: number[] = [];
  for (let i = 0; i < n; i++) (kind[i] === Kind.Massive ? massive : other).push(i);
  for (let a = 0; a < massive.length; a++) {
    const i = massive[a];
    for (let b = a + 1; b < massive.length; b++) {
      const j = massive[b];
      const tc = contactTime(s, i, j, dt);
      if (tc >= 0) contacts.push({ i, j, tc });
    }
  }
  for (const t of other) {
    for (const m of massive) {
      const i = Math.min(t, m), j = Math.max(t, m);
      const tc = contactTime(s, i, j, dt);
      if (tc >= 0) contacts.push({ i, j, tc });
    }
  }
  return resolveContacts(s, contacts);
}

/**
 * Applies the contacts (pairs i < j) in order of first contact, ties broken by index, so the result
 * depends only on the set of contacts and not on the order they were found in.
 */
function resolveContacts(s: BodyState, contacts: Contact[]): CollisionEvent[] {
  const n = s.count;
  const { kind } = s;
  if (contacts.length === 0) return [];
  contacts.sort((p, q) => p.tc - q.tc || p.i - q.i || p.j - q.j);

  const dead = new Uint8Array(n);
  const events: CollisionEvent[] = [];
  for (const { i, j, tc } of contacts) {
    if (dead[i] || dead[j]) continue;
    if (kind[i] === Kind.Test) dead[i] = 1;
    else if (kind[j] === Kind.Test) dead[j] = 1;
    else {
      const { event, absorbed } = merge(s, i, j, tc);
      dead[absorbed] = 1;
      if (event) events.push(event);
    }
  }
  // Remove from the highest index down, so swap-removal never moves a body that is still to be removed.
  for (let i = n - 1; i >= 0; i--) if (dead[i]) s.removeAt(i);
  finalSurvivors(events);
  for (const ev of events) {
    const k = s.indexOf(ev.survivorId);
    const R = s.radius[k];
    ev.x = s.x[k] + ev.nx * R;
    ev.y = s.y[k] + ev.ny * R;
    ev.z = s.z[k] + ev.nz * R;
  }
  return events;
}

/**
 * A survivor may itself be absorbed later in the same pass (B absorbs C, then A absorbs B). Points every
 * event at the body that is still alive at the end of the pass, following absorbedId → survivorId.
 * Chains are acyclic (an absorbed body never absorbs again), so the walk terminates.
 */
function finalSurvivors(events: CollisionEvent[]): void {
  if (events.length < 2) return;
  const into = new Map<number, number>();
  for (const ev of events) into.set(ev.absorbedId, ev.survivorId);
  for (const ev of events) {
    let id = ev.survivorId;
    for (let next = into.get(id); next !== undefined; next = into.get(id)) id = next;
    ev.survivorId = id;
  }
}

/**
 * Merges massive bodies i and j into the heavier one and returns the index to remove.
 * `tc` is the time of first contact, used for the impact normal. Two bodies of zero total mass
 * (only possible if masses were zeroed after `add`) cannot be merged meaningfully: the lighter is
 * dropped with no event.
 */
function merge(
  s: BodyState,
  i: number,
  j: number,
  tc: number,
): { event: CollisionEvent | null; absorbed: number } {
  const big = s.mass[i] >= s.mass[j] ? i : j;
  const small = big === i ? j : i;
  const m1 = s.mass[big], m2 = s.mass[small], M = m1 + m2;
  if (M === 0) return { event: null, absorbed: small };

  // Separation at first contact, oriented from big to small.
  const sign = big === i ? 1 : -1;
  let nx = sign * (s.x[j] - s.x[i] + (s.vx[j] - s.vx[i]) * tc);
  let ny = sign * (s.y[j] - s.y[i] + (s.vy[j] - s.vy[i]) * tc);
  let nz = sign * (s.z[j] - s.z[i] + (s.vz[j] - s.vz[i]) * tc);
  const len = Math.hypot(nx, ny, nz);
  if (len > 0) {
    nx /= len;
    ny /= len;
    nz /= len;
  } else {
    nx = 1;
    ny = 0;
    nz = 0;
  }
  const impactSpeed = Math.hypot(s.vx[small] - s.vx[big], s.vy[small] - s.vy[big], s.vz[small] - s.vz[big]);
  const impactEnergy = 0.5 * ((m1 * m2) / M) * impactSpeed * impactSpeed;

  if (s.locked[big] || s.locked[small]) {
    // A lock on either body holds the merged one: it stays where the locked body is (the survivor's place
    // if both are), at rest, locked (the lock absorbs the momentum).
    if (!s.locked[big]) {
      s.x[big] = s.x[small];
      s.y[big] = s.y[small];
      s.z[big] = s.z[small];
      s.locked[big] = 1;
    }
    s.vx[big] = 0;
    s.vy[big] = 0;
    s.vz[big] = 0;
  } else {
    s.x[big] = (m1 * s.x[big] + m2 * s.x[small]) / M;
    s.y[big] = (m1 * s.y[big] + m2 * s.y[small]) / M;
    s.z[big] = (m1 * s.z[big] + m2 * s.z[small]) / M;
    s.vx[big] = (m1 * s.vx[big] + m2 * s.vx[small]) / M;
    s.vy[big] = (m1 * s.vy[big] + m2 * s.vy[small]) / M;
    s.vz[big] = (m1 * s.vz[big] + m2 * s.vz[small]) / M;
  }
  s.radius[big] = Math.cbrt(s.radius[big] ** 3 + s.radius[small] ** 3);
  s.mass[big] = M;
  s.invalidate();

  return {
    // The impact site is filled in once the pass knows the final survivor.
    event: { survivorId: s.id[big], absorbedId: s.id[small], nx, ny, nz, impactSpeed, impactEnergy, x: 0, y: 0, z: 0 },
    absorbed: small,
  };
}

/** Relative slack on the early reject, far above rounding, so it never drops a pair the full test keeps. */
const REJECT_SLACK = 1 + 1e-9;

/**
 * Time of first contact of bodies i and j within [0, dt], or -1 if they do not touch.
 * Assumes straight-line relative motion. Exported for the trajectory prediction.
 * @internal
 */
export function contactTime(s: BodyState, i: number, j: number, dt: number): number {
  const { x, y, z, vx, vy, vz, radius } = s;
  const rx = x[j] - x[i], ry = y[j] - y[i], rz = z[j] - z[i];
  const ux = vx[j] - vx[i], uy = vy[j] - vy[i], uz = vz[j] - vz[i];
  const rr = rx * rx + ry * ry + rz * rz;
  const uu = ux * ux + uy * uy + uz * uz;
  const R = radius[i] + radius[j];
  // Early reject: the gap cannot close if |r| > R + |u|·dt.
  const reach = R + Math.sqrt(uu) * dt;
  if (rr > reach * reach * REJECT_SLACK) return -1;
  const b = rx * ux + ry * uy + rz * uz;
  const t = uu > 0 ? Math.min(dt, Math.max(0, -b / uu)) : 0;
  const dx = rx + ux * t, dy = ry + uy * t, dz = rz + uz * t;
  if (dx * dx + dy * dy + dz * dz >= R * R) return -1;
  // First root of |r + u·t| = R; it lies in [0, t] because the pair touches by time t.
  const c = rr - R * R;
  return c <= 0 || uu === 0 ? 0 : Math.max(0, (-b - Math.sqrt(Math.max(0, b * b - uu * c))) / uu);
}
