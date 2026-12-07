const TAU = 2 * Math.PI;
const wrap = (a: number) => ((a % TAU) + TAU) % TAU;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Classical elements. Lengths in m, angles in rad. */
export interface OrbitalElements {
  a: number;
  e: number;
  i: number;
  /** Longitude of the ascending node Ω. */
  node: number;
  /** Argument of periapsis ω. */
  argPeri: number;
  meanAnomaly: number;
}

export interface StateVector {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

/**
 * Eccentric anomaly E in (-π, π] for mean anomaly M (elliptic, e < 1), by Newton's method.
 * Solves for |M| in [0, π] and restores the sign: there f(E) = E - e·sinE - |M| is increasing and
 * convex, so Newton started from π converges monotonically even for e close to 1.
 */
export function solveKepler(M: number, e: number): number {
  const m = Math.atan2(Math.sin(M), Math.cos(M));
  const am = Math.abs(m);
  let E = e < 0.8 ? am : Math.PI;
  for (let k = 0; k < 50; k++) {
    const d = (E - e * Math.sin(E) - am) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-15) break;
  }
  return m < 0 ? -E : E;
}

/** Elliptic elements → state relative to the central body. `mu` = G(M + m). */
export function elementsToState(el: OrbitalElements, mu: number): StateVector {
  const { a, e, i, node, argPeri } = el;
  const E = solveKepler(el.meanAnomaly, e);
  const cE = Math.cos(E), sE = Math.sin(E), q = Math.sqrt(1 - e * e);
  const xp = a * (cE - e);
  const yp = a * q * sE;
  const r = a * (1 - e * cE);
  const k = Math.sqrt(mu * a) / r;
  const vxp = -k * sE;
  const vyp = k * q * cE;
  const cO = Math.cos(node), sO = Math.sin(node);
  const cw = Math.cos(argPeri), sw = Math.sin(argPeri);
  const ci = Math.cos(i), si = Math.sin(i);
  const r11 = cO * cw - sO * sw * ci, r12 = -cO * sw - sO * cw * ci;
  const r21 = sO * cw + cO * sw * ci, r22 = -sO * sw + cO * cw * ci;
  const r31 = sw * si, r32 = cw * si;
  return {
    x: r11 * xp + r12 * yp,
    y: r21 * xp + r22 * yp,
    z: r31 * xp + r32 * yp,
    vx: r11 * vxp + r12 * vyp,
    vy: r21 * vxp + r22 * vyp,
    vz: r31 * vxp + r32 * vyp,
  };
}

/**
 * State relative to the central body → elements.
 * Equatorial orbits get node = 0 and angles measured from +x; circular orbits get argPeri = 0.
 * Hyperbolic orbits return a < 0, meanAnomaly = NaN and period = Infinity.
 * Radial states (zero angular momentum, e.g. a body released at rest) have no orbital plane: they
 * are treated as equatorial (i = 0, ĥ = +z), and with e = 1 their meanAnomaly is NaN.
 */
export function stateToElements(
  rx: number, ry: number, rz: number,
  vx: number, vy: number, vz: number,
  mu: number,
): OrbitalElements & { trueAnomaly: number; period: number } {
  const EPS = 1e-11;
  const r = Math.hypot(rx, ry, rz);
  const v2 = vx * vx + vy * vy + vz * vz;
  const rv = rx * vx + ry * vy + rz * vz;
  const hx = ry * vz - rz * vy, hy = rz * vx - rx * vz, hz = rx * vy - ry * vx;
  const h = Math.hypot(hx, hy, hz);
  const ex = ((v2 - mu / r) * rx - rv * vx) / mu;
  const ey = ((v2 - mu / r) * ry - rv * vy) / mu;
  const ez = ((v2 - mu / r) * rz - rv * vz) / mu;
  const e = Math.hypot(ex, ey, ez);
  const a = -mu / (2 * (v2 / 2 - mu / r));
  const radial = h === 0;
  const i = radial ? 0 : Math.acos(clamp(hz / h, -1, 1));

  // In-plane reference direction p: the node line, or +x for an equatorial orbit.
  // q = ĥ × p is 90° ahead of p in the direction of motion.
  const nx = -hy, ny = hx, nLen = Math.hypot(nx, ny);
  const inclined = !radial && nLen > EPS * h;
  const node = inclined ? wrap(Math.atan2(ny, nx)) : 0;
  const px = inclined ? nx / nLen : 1, py = inclined ? ny / nLen : 0;
  const hxu = radial ? 0 : hx / h, hyu = radial ? 0 : hy / h, hzu = radial ? 1 : hz / h;
  const qx = -hzu * py, qy = hzu * px, qz = hxu * py - hyu * px;
  const inPlaneAngle = (ux: number, uy: number, uz: number) =>
    wrap(Math.atan2(ux * qx + uy * qy + uz * qz, ux * px + uy * py));

  const argPeri = e > EPS ? inPlaneAngle(ex, ey, ez) : 0;
  const trueAnomaly = wrap(inPlaneAngle(rx, ry, rz) - argPeri);
  let meanAnomaly = NaN;
  if (e < 1) {
    const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(trueAnomaly / 2), Math.sqrt(1 + e) * Math.cos(trueAnomaly / 2));
    meanAnomaly = wrap(E - e * Math.sin(E));
  }
  const period = a > 0 ? TAU * Math.sqrt(a ** 3 / mu) : Infinity;
  return { a, e, i, node, argPeri, meanAnomaly, trueAnomaly, period };
}
