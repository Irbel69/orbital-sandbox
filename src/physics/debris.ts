import type { CollisionEvent } from './collisions';
import { G, YEAR } from './constants';
import type { Rng } from './rng';
import { BodyState, Kind } from './state';

export interface DebrisOptions {
  /** Minimum impact energy (J) that produces debris. */
  energyThreshold: number;
  /** Global cap on live test particles. */
  maxParticles: number;
  /** Simulated seconds before a particle is removed. */
  lifetime: number;
  /** Half-angle (rad) of the ejection cone around the impact normal. */
  coneAngle: number;
}

export const DEFAULT_DEBRIS: DebrisOptions = {
  energyThreshold: 1e24,
  maxParticles: 5000,
  lifetime: YEAR,
  coneAngle: Math.PI / 3,
};

/**
 * Ejects massless test particles from the survivor of a merge. They are visual only and do not
 * change the mass budget. Count = 64·(1 + log10(E / threshold)), limited by the remaining cap.
 * Each particle starts at 1.05 R inside the cone, at 0.8–1.2 × the escape speed relative to the survivor.
 */
export function spawnDebris(
  s: BodyState,
  ev: CollisionEvent,
  time: number,
  rng: Rng,
  opts: DebrisOptions = DEFAULT_DEBRIS,
): number {
  if (ev.impactEnergy < opts.energyThreshold) return 0;
  const k = s.indexOf(ev.survivorId);
  // A point-like survivor has no surface to eject from (and an infinite escape speed).
  if (k < 0 || !(s.radius[k] > 0)) return 0;
  let live = 0;
  for (let i = 0; i < s.count; i++) if (s.kind[i] === Kind.Test) live++;
  const wanted = Math.floor(64 * (1 + Math.log10(ev.impactEnergy / opts.energyThreshold)));
  const n = Math.min(opts.maxParticles - live, wanted);
  if (n <= 0) return 0;

  const cx = s.x[k], cy = s.y[k], cz = s.z[k];
  const cvx = s.vx[k], cvy = s.vy[k], cvz = s.vz[k];
  const R = s.radius[k];
  const vesc = Math.sqrt((2 * G * s.mass[k]) / R);
  const { nx, ny, nz } = ev;
  // Orthonormal basis (n, u, w).
  const [axx, axy, axz] = Math.abs(nx) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  let ux = axy * nz - axz * ny, uy = axz * nx - axx * nz, uz = axx * ny - axy * nx;
  const ul = Math.hypot(ux, uy, uz);
  ux /= ul;
  uy /= ul;
  uz /= ul;
  const wx = ny * uz - nz * uy, wy = nz * ux - nx * uz, wz = nx * uy - ny * ux;
  const cosMax = Math.cos(opts.coneAngle);

  for (let p = 0; p < n; p++) {
    const cosT = 1 - rng.next() * (1 - cosMax);
    const sinT = Math.sqrt(1 - cosT * cosT);
    const phi = 2 * Math.PI * rng.next();
    const cp = Math.cos(phi), sp = Math.sin(phi);
    const dx = nx * cosT + (ux * cp + wx * sp) * sinT;
    const dy = ny * cosT + (uy * cp + wy * sp) * sinT;
    const dz = nz * cosT + (uz * cp + wz * sp) * sinT;
    const speed = vesc * (0.8 + 0.4 * rng.next());
    s.add({
      x: cx + dx * R * 1.05, y: cy + dy * R * 1.05, z: cz + dz * R * 1.05,
      vx: cvx + dx * speed, vy: cvy + dy * speed, vz: cvz + dz * speed,
      mass: 0, radius: R * 0.005, kind: Kind.Test, born: time,
    });
  }
  return n;
}

/** Removes test particles older than `lifetime`. */
export function expireDebris(s: BodyState, time: number, lifetime: number): void {
  for (let i = s.count - 1; i >= 0; i--) {
    if (s.kind[i] === Kind.Test && time - s.born[i] > lifetime) s.removeAt(i);
  }
}
