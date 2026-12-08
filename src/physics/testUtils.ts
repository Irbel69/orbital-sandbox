import { G } from './constants';
import { BodyState } from './state';

export const M_SUN = 1.989e30;
export const M_EARTH = 5.972e24;
export const M_MOON = 7.342e22;

/** Two bodies in their centre-of-mass frame, starting at periapsis along +x and moving in +y. */
export function twoBody(M: number, m: number, a: number, e: number) {
  const mu = G * (M + m);
  const rp = a * (1 - e);
  const vp = Math.sqrt((mu * (1 + e)) / rp);
  const state = new BodyState();
  const f = m / (M + m), F = M / (M + m);
  state.add({ x: -rp * f, y: 0, z: 0, vx: 0, vy: -vp * f, vz: 0, mass: M, radius: 1 });
  state.add({ x: rp * F, y: 0, z: 0, vx: 0, vy: vp * F, vz: 0, mass: m, radius: 1 });
  return { state, period: 2 * Math.PI * Math.sqrt(a ** 3 / mu), rp, mu };
}

/** Angle of body 1 around body 0 in the xy-plane, in (-π, π]. */
export function relativeAngle(s: BodyState): number {
  return Math.atan2(s.y[1] - s.y[0], s.x[1] - s.x[0]);
}
