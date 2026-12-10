import { computeAccelerations } from './gravity';
import { BodyState } from './state';

/**
 * Leapfrog kick-drift-kick: 2nd order, symplectic, time-reversible.
 * Reuses the accelerations left by the previous step when they are still valid
 * and were computed with the same softening. A body with a position lock is neither kicked nor drifted
 * (its velocity stays 0); it still attracts the others.
 */
export function kdk(s: BodyState, dt: number, softening = 0): void {
  if (!s.accValid || s.accSoftening !== softening) computeAccelerations(s, softening);
  const n = s.count;
  const h = dt / 2;
  const { x, y, z, vx, vy, vz, ax, ay, az, locked } = s;
  for (let i = 0; i < n; i++) {
    if (locked[i]) {
      vx[i] = 0;
      vy[i] = 0;
      vz[i] = 0;
      continue;
    }
    vx[i] += ax[i] * h;
    vy[i] += ay[i] * h;
    vz[i] += az[i] * h;
    x[i] += vx[i] * dt;
    y[i] += vy[i] * dt;
    z[i] += vz[i] * dt;
  }
  computeAccelerations(s, softening);
  for (let i = 0; i < n; i++) {
    if (locked[i]) continue;
    vx[i] += ax[i] * h;
    vy[i] += ay[i] * h;
    vz[i] += az[i] * h;
  }
}

const CBRT2 = Math.cbrt(2);
const W1 = 1 / (2 - CBRT2);
const W0 = -CBRT2 / (2 - CBRT2);

/** Yoshida 4th-order composition of three KDK steps (3 force evaluations per step). */
export function yoshida4(s: BodyState, dt: number, softening = 0): void {
  kdk(s, W1 * dt, softening);
  kdk(s, W0 * dt, softening);
  kdk(s, W1 * dt, softening);
}
