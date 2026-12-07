import { BodyState, Kind } from './state';

export interface CollisionEvent {
  survivorId: number;
  absorbedId: number;
  /** Unit vector from the survivor's centre towards the absorbed body, at detection time. */
  nx: number;
  ny: number;
  nz: number;
  impactSpeed: number;
  /** Kinetic energy of the relative motion, ½·μ·v² (J). */
  impactEnergy: number;
}

/**
 * Finds every pair that touches during the coming step of length `dt`, assuming straight-line
 * relative motion (a swept test, so fast bodies cannot tunnel through each other).
 * Massive + massive pairs merge; a test particle that touches a massive body is removed.
 * Returns one event per merge.
 */
export function resolveCollisions(s: BodyState, dt: number): CollisionEvent[] {
  const n = s.count;
  const { x, y, z, vx, vy, vz, radius, kind } = s;
  const pairs: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (kind[i] === Kind.Test && kind[j] === Kind.Test) continue;
      const rx = x[j] - x[i], ry = y[j] - y[i], rz = z[j] - z[i];
      const ux = vx[j] - vx[i], uy = vy[j] - vy[i], uz = vz[j] - vz[i];
      const uu = ux * ux + uy * uy + uz * uz;
      const t = uu > 0 ? Math.min(dt, Math.max(0, -(rx * ux + ry * uy + rz * uz) / uu)) : 0;
      const dx = rx + ux * t, dy = ry + uy * t, dz = rz + uz * t;
      const R = radius[i] + radius[j];
      if (dx * dx + dy * dy + dz * dz < R * R) pairs.push(i, j);
    }
  }
  if (pairs.length === 0) return [];

  const dead = new Uint8Array(n);
  const events: CollisionEvent[] = [];
  for (let p = 0; p < pairs.length; p += 2) {
    const i = pairs[p], j = pairs[p + 1];
    if (dead[i] || dead[j]) continue;
    if (kind[i] === Kind.Test) dead[i] = 1;
    else if (kind[j] === Kind.Test) dead[j] = 1;
    else {
      const { event, absorbed } = merge(s, i, j);
      dead[absorbed] = 1;
      events.push(event);
    }
  }
  // Remove from the highest index down, so swap-removal never moves a body that is still to be removed.
  for (let i = n - 1; i >= 0; i--) if (dead[i]) s.removeAt(i);
  return events;
}

function merge(s: BodyState, i: number, j: number): { event: CollisionEvent; absorbed: number } {
  const big = s.mass[i] >= s.mass[j] ? i : j;
  const small = big === i ? j : i;
  const m1 = s.mass[big], m2 = s.mass[small], M = m1 + m2;

  let nx = s.x[small] - s.x[big], ny = s.y[small] - s.y[big], nz = s.z[small] - s.z[big];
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
