import { G } from './constants';
import { BodyState, Kind } from './state';

type Vec3 = [number, number, number];

/** Kinetic + (softened) potential energy of massive bodies (J). */
export function totalEnergy(s: BodyState, softening = 0): number {
  const { x, y, z, vx, vy, vz, mass, kind, count: n } = s;
  const eps2 = softening * softening;
  let kinetic = 0;
  let potential = 0;
  for (let i = 0; i < n; i++) {
    if (kind[i] !== Kind.Massive) continue;
    kinetic += 0.5 * mass[i] * (vx[i] ** 2 + vy[i] ** 2 + vz[i] ** 2);
    for (let j = i + 1; j < n; j++) {
      if (kind[j] !== Kind.Massive) continue;
      const r = Math.sqrt((x[j] - x[i]) ** 2 + (y[j] - y[i]) ** 2 + (z[j] - z[i]) ** 2 + eps2);
      potential -= (G * mass[i] * mass[j]) / r;
    }
  }
  return kinetic + potential;
}

export function linearMomentum(s: BodyState): Vec3 {
  const p: Vec3 = [0, 0, 0];
  for (let i = 0; i < s.count; i++) {
    if (s.kind[i] !== Kind.Massive) continue;
    p[0] += s.mass[i] * s.vx[i];
    p[1] += s.mass[i] * s.vy[i];
    p[2] += s.mass[i] * s.vz[i];
  }
  return p;
}

/** Total angular momentum about the origin. */
export function angularMomentum(s: BodyState): Vec3 {
  const l: Vec3 = [0, 0, 0];
  for (let i = 0; i < s.count; i++) {
    if (s.kind[i] !== Kind.Massive) continue;
    const m = s.mass[i];
    l[0] += m * (s.y[i] * s.vz[i] - s.z[i] * s.vy[i]);
    l[1] += m * (s.z[i] * s.vx[i] - s.x[i] * s.vz[i]);
    l[2] += m * (s.x[i] * s.vy[i] - s.y[i] * s.vx[i]);
  }
  return l;
}

export function centerOfMass(s: BodyState) {
  let mass = 0, x = 0, y = 0, z = 0, vx = 0, vy = 0, vz = 0;
  for (let i = 0; i < s.count; i++) {
    if (s.kind[i] !== Kind.Massive) continue;
    const m = s.mass[i];
    mass += m;
    x += m * s.x[i];
    y += m * s.y[i];
    z += m * s.z[i];
    vx += m * s.vx[i];
    vy += m * s.vy[i];
    vz += m * s.vz[i];
  }
  if (mass === 0) return { mass: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  return { mass, x: x / mass, y: y / mass, z: z / mass, vx: vx / mass, vy: vy / mass, vz: vz / mass };
}
