import { Kind, type BodyState } from './state';

type Vec3 = [number, number, number];

/**
 * Adds a body of `mass` and velocity `v` to `s` with balanced momentum, as Universe Sandbox's binary
 * placement does: the rest of the system takes the opposite momentum, so its barycentre does not start to
 * drift. Over the massive bodies without a position lock (mass M, barycentre velocity V), with u = v − V:
 * the new body gets V + u·M/(M+m), and every body without a lock (debris included) is boosted by −u·m/(M+m).
 * The barycentre velocity is then V for the whole system, and the velocity of the new body relative to every
 * other body is unchanged (so a circular orbit around its parent stays circular; a uniform boost does not
 * change any orbit). Returns the new body's velocity; boosts `s` in place. With no free massive body (or
 * m ≤ 0) it changes nothing and returns `v`.
 */
export function balanceMomentum(s: BodyState, mass: number, v: readonly [number, number, number]): Vec3 {
  let M = 0, px = 0, py = 0, pz = 0;
  for (let i = 0; i < s.count; i++) {
    if (s.kind[i] !== Kind.Massive || s.locked[i]) continue;
    M += s.mass[i];
    px += s.mass[i] * s.vx[i];
    py += s.mass[i] * s.vy[i];
    pz += s.mass[i] * s.vz[i];
  }
  if (!(M > 0 && mass > 0)) return [v[0], v[1], v[2]];
  const V: Vec3 = [px / M, py / M, pz / M];
  const u: Vec3 = [v[0] - V[0], v[1] - V[1], v[2] - V[2]];
  const kNew = M / (M + mass);
  const kRest = -mass / (M + mass);
  for (let i = 0; i < s.count; i++) {
    if (s.locked[i]) continue;
    s.vx[i] += kRest * u[0];
    s.vy[i] += kRest * u[1];
    s.vz[i] += kRest * u[2];
  }
  s.invalidate();
  return [V[0] + kNew * u[0], V[1] + kNew * u[1], V[2] + kNew * u[2]];
}
