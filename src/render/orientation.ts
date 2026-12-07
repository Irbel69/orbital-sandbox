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

/** Rotation about the pole (rad, in [0, 2π)) after `timeS` seconds. A negative period spins retrograde. */
export function spinAngle(timeS: number, periodHours: number): number {
  const turns = timeS / (periodHours * 3600);
  const a = (turns - Math.floor(turns)) * 2 * Math.PI;
  return a;
}
