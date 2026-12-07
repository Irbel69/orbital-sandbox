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
}

/** A touching pair (i < j) and the time of first contact within the step. */
interface Contact {
  i: number;
  j: number;
  tc: number;
}

/**
 * Finds every pair that touches during the coming step of length `dt`, assuming straight-line
 * relative motion (a swept test, so fast bodies cannot tunnel through each other).
 * Massive + massive pairs merge; a test particle that touches a massive body is removed.
 * Pairs are processed in order of first contact, so the earliest contacts merge first.
 * Returns one event per merge.
 *
 * The merged body is placed at the pair's centre of mass at the start of the step, which can be up
 * to `dt` before the bodies visibly touch. This is intentional: it conserves the centre of mass and
 * the momentum exactly.
 */
export function resolveCollisions(s: BodyState, dt: number): CollisionEvent[] {
  const n = s.count;
  const { x, y, z, vx, vy, vz, radius, kind } = s;
  const contacts: Contact[] = [];

  const check = (i: number, j: number) => {
    const rx = x[j] - x[i], ry = y[j] - y[i], rz = z[j] - z[i];
    const ux = vx[j] - vx[i], uy = vy[j] - vy[i], uz = vz[j] - vz[i];
    const uu = ux * ux + uy * uy + uz * uz;
    const b = rx * ux + ry * uy + rz * uz;
    const t = uu > 0 ? Math.min(dt, Math.max(0, -b / uu)) : 0;
    const dx = rx + ux * t, dy = ry + uy * t, dz = rz + uz * t;
    const R = radius[i] + radius[j];
    if (dx * dx + dy * dy + dz * dz >= R * R) return;
    // First root of |r + u·t| = R; it lies in [0, t] because the pair touches by time t.
    const c = rx * rx + ry * ry + rz * rz - R * R;
    const tc = c <= 0 || uu === 0 ? 0 : Math.max(0, (-b - Math.sqrt(Math.max(0, b * b - uu * c))) / uu);
    contacts.push({ i, j, tc });
  };

  // Test–test pairs never interact, so only massive × massive and test × massive pairs are visited.
  const massive: number[] = [];
  const other: number[] = [];
  for (let i = 0; i < n; i++) (kind[i] === Kind.Massive ? massive : other).push(i);
  for (let a = 0; a < massive.length; a++) {
    for (let b = a + 1; b < massive.length; b++) check(massive[a], massive[b]);
  }
  for (const t of other) for (const m of massive) check(Math.min(t, m), Math.max(t, m));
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
  return events;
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

  s.x[big] = (m1 * s.x[big] + m2 * s.x[small]) / M;
  s.y[big] = (m1 * s.y[big] + m2 * s.y[small]) / M;
  s.z[big] = (m1 * s.z[big] + m2 * s.z[small]) / M;
  s.vx[big] = (m1 * s.vx[big] + m2 * s.vx[small]) / M;
  s.vy[big] = (m1 * s.vy[big] + m2 * s.vy[small]) / M;
  s.vz[big] = (m1 * s.vz[big] + m2 * s.vz[small]) / M;
  s.radius[big] = Math.cbrt(s.radius[big] ** 3 + s.radius[small] ** 3);
  s.mass[big] = M;
  s.invalidate();

  return {
    event: { survivorId: s.id[big], absorbedId: s.id[small], nx, ny, nz, impactSpeed, impactEnergy },
    absorbed: small,
  };
}
