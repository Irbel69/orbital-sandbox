import { describe, expect, it } from 'vitest';
import { solarSystemScenario } from '../scenarios/solarSystem';
import { BODY_STYLES } from './bodyStyles';
import { bodyAxes, OBLIQUITY_J2000, poleToEcliptic, spinAngle } from './orientation';

type V3 = [number, number, number];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const DEG = Math.PI / 180;

/** East longitude (deg) on body `name` at J2000 of the direction towards body `target` (sub-target point). */
function subPointLongitude(name: string, target: string): number {
  const bodies = solarSystemScenario().bodies;
  const b = bodies.find((x) => x.name === name)!;
  const t = bodies.find((x) => x.name === target)!;
  const d: V3 = [t.x - b.x, t.y - b.y, t.z - b.z];
  const st = BODY_STYLES[name];
  const { pole, primeMeridian } = bodyAxes(st.pole.raDeg, st.pole.decDeg, spinAngle(0, st.rotationPeriodHours, st.primeMeridianDeg));
  const east = cross(pole, primeMeridian);
  return Math.atan2(dot(d, east), dot(d, primeMeridian)) / DEG;
}

describe('orientation', () => {
  it('uses the obliquity of the simulation frame (JPL ecliptic J2000: 84381.448″)', () => {
    // The scenario states and the Horizons fixtures are in JPL's ecliptic of J2000, which is defined
    // from the ICRF with the IAU 1976 obliquity 84381.448″, not the IAU 2006 value 84381.406″.
    expect(OBLIQUITY_J2000).toBeCloseTo(((84381.448 / 3600) * Math.PI) / 180, 15);
  });

  it("Earth's pole is tilted by the obliquity towards ecliptic +y", () => {
    const [x, y, z] = poleToEcliptic(0, 90);
    expect(x).toBeCloseTo(0, 12);
    expect(y).toBeCloseTo(Math.sin(OBLIQUITY_J2000), 12);
    expect(z).toBeCloseTo(Math.cos(OBLIQUITY_J2000), 12);
  });

  it('returns unit vectors', () => {
    const [x, y, z] = poleToEcliptic(257.31, -15.18);
    expect(Math.hypot(x, y, z)).toBeCloseTo(1, 12);
  });

  it("Uranus's pole lies almost in the ecliptic (tilt about 98° to its orbit)", () => {
    const [, , z] = poleToEcliptic(257.31, -15.18);
    expect(Math.abs(z)).toBeLessThan(0.2);
  });

  it('spin angle wraps once per sidereal period and runs backwards when retrograde', () => {
    expect(spinAngle(0, 24)).toBe(0);
    expect(spinAngle(6 * 3600, 24)).toBeCloseTo(Math.PI / 2, 12);
    expect(spinAngle(24 * 3600, 24)).toBeCloseTo(0, 9);
    expect(spinAngle(6 * 3600, -24)).toBeCloseTo((3 * Math.PI) / 2, 12);
  });

  it('spin angle starts from the IAU prime meridian W0 and wraps it into [0, 2π)', () => {
    expect(spinAngle(0, 24, 90)).toBeCloseTo(Math.PI / 2, 12);
    expect(spinAngle(6 * 3600, 24, 350)).toBeCloseTo(80 * DEG, 12);
    expect(spinAngle(0, 24, -90)).toBeCloseTo((3 * Math.PI) / 2, 12);
    expect(spinAngle(6 * 3600, -24, 100)).toBeCloseTo(10 * DEG, 12);
  });

  it('spin angle holds at W0 for a zero or non-finite period or time', () => {
    for (const [t, p] of [[3600, 0], [3600, NaN], [3600, Infinity], [NaN, 24], [Infinity, 24]]) {
      expect(spinAngle(t, p, 30), `t=${t} p=${p}`).toBeCloseTo(30 * DEG, 12);
    }
  });

  it('body axes: orthonormal, prime meridian at the IAU node for W = 0 and east of it for W = 90°', () => {
    const [ra, dec] = [40.589, 83.537];
    const node = poleToEcliptic(ra + 90, 0);
    const a0 = bodyAxes(ra, dec, 0);
    expect(dot(a0.pole, poleToEcliptic(ra, dec))).toBeCloseTo(1, 12);
    for (let i = 0; i < 3; i++) expect(a0.primeMeridian[i]).toBeCloseTo(node[i], 12);
    const a90 = bodyAxes(ra, dec, Math.PI / 2);
    const east = cross(a0.pole, node);
    for (let i = 0; i < 3; i++) expect(a90.primeMeridian[i]).toBeCloseTo(east[i], 12);
    for (const a of [a0, a90, bodyAxes(ra, dec, 1.234)]) {
      expect(Math.hypot(...a.primeMeridian)).toBeCloseTo(1, 12);
      expect(dot(a.pole, a.primeMeridian)).toBeCloseTo(0, 12);
    }
  });

  it('at J2000 (12:00 UT) the Sun is overhead near Greenwich', () => {
    // Measured +1.14°: +0.8° from the equation of time (−3.3 min) plus 0.3° because the IAU Earth model
    // puts Greenwich at RA W0 + 90° = 280.147° instead of GMST 280.461°. 2° separates "Greenwich at noon"
    // from any sign or node error (those are off by ≥ 90°).
    expect(Math.abs(subPointLongitude('Earth', 'Sun'))).toBeLessThan(2);
  });

  it('at J2000 the Moon turns its near side (longitude 0) to Earth', () => {
    // Measured 4.3°, the optical libration in longitude at that moment (it stays within ±8°); 10° still
    // rejects any orientation error.
    expect(Math.abs(subPointLongitude('Moon', 'Earth'))).toBeLessThan(10);
  });
});
