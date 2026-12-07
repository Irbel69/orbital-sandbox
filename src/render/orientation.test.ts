import { describe, expect, it } from 'vitest';
import { OBLIQUITY_J2000, poleToEcliptic, spinAngle } from './orientation';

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
});
