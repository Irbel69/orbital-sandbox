const DEG = Math.PI / 180;
/**
 * Obliquity that defines JPL's ecliptic of J2000 (the simulation frame, as in the Horizons fixtures):
 * 84381.448″ ≈ 23.4392911° (IAU 1976). The IAU 2006 value 84381.406″ belongs to a different ecliptic.
 */
export const OBLIQUITY_J2000 = (84381.448 / 3600) * DEG;

/** Unit vector of a pole given as equatorial RA/Dec, rotated into the ecliptic J2000 frame used by the simulation. */
export function poleToEcliptic(raDeg: number, decDeg: number): [number, number, number] {
  const ra = raDeg * DEG, dec = decDeg * DEG;
  const x = Math.cos(dec) * Math.cos(ra);
  const y = Math.cos(dec) * Math.sin(ra);
  const z = Math.sin(dec);
  const c = Math.cos(OBLIQUITY_J2000), s = Math.sin(OBLIQUITY_J2000);
  return [x, c * y + s * z, -s * y + c * z];
}

/**
 * IAU prime-meridian angle W (rad, in [0, 2π)) after `timeS` seconds since J2000: W0 + 360°·t/period.
 * A negative period spins retrograde. A zero or non-finite period or time holds the body at W0.
 */
export function spinAngle(timeS: number, periodHours: number, w0Deg = 0): number {
  let turns = w0Deg / 360;
  if (Number.isFinite(timeS) && Number.isFinite(periodHours) && periodHours !== 0) turns += timeS / (periodHours * 3600);
  return (turns - Math.floor(turns)) * 2 * Math.PI;
}

/**
 * Body-fixed axes in the ecliptic J2000 frame for an IAU pole (RA/Dec) and prime-meridian angle W (rad).
 * W is measured from the node Q, the ascending node of the body's equator on the ICRF equator
 * (RA α0 + 90°, Dec 0), eastwards, i.e. right-handed about the pole: M = cos W · Q + sin W · (P × Q).
 * `primeMeridian` points from the centre through longitude 0 on the equator.
 */
export function bodyAxes(
  raDeg: number,
  decDeg: number,
  wRad: number,
): { pole: [number, number, number]; primeMeridian: [number, number, number] } {
  const p = poleToEcliptic(raDeg, decDeg);
  const q = poleToEcliptic(raDeg + 90, 0);
  const e: [number, number, number] = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const c = Math.cos(wRad), s = Math.sin(wRad);
  return { pole: p, primeMeridian: [c * q[0] + s * e[0], c * q[1] + s * e[1], c * q[2] + s * e[2]] };
}
