import { describe, expect, it } from 'vitest';
import { AU, DAY, DEG } from '../physics/constants';
import {
  formatAngleDeg, formatDistance, formatMass, formatPeriod, formatSpeed, MASS_UNITS, parseMass, type MassUnit,
} from './units';

const UNITS = Object.keys(MASS_UNITS) as MassUnit[];

describe('units', () => {
  it('defines the mass units in kg', () => {
    expect(MASS_UNITS).toEqual({ kg: 1, 'M⊕': 5.9722e24, 'M♃': 1.89813e27, 'M☉': 1.98847e30 });
  });

  it('formats mass with 4 significant figures in the chosen unit', () => {
    expect(formatMass(5.9722e24, 'M⊕')).toBe('1.000');
    expect(formatMass(1.98847e30, 'M☉')).toBe('1.000');
    expect(formatMass(2.5, 'kg')).toBe('2.500');
    expect(formatMass(0.0012346, 'kg')).toBe('0.001235');
    expect(formatMass(123456, 'kg')).toBe('123500');
    expect(formatMass(0, 'kg')).toBe('0');
  });

  it('switches mass to exponent notation outside 1e-3 to 1e6', () => {
    expect(formatMass(5.9722e24, 'kg')).toBe('5.972e+24');
    expect(formatMass(7.342e22, 'M☉')).toBe('3.692e-8');
    expect(formatMass(9.99e-4, 'kg')).toBe('9.990e-4');
    expect(formatMass(1e6, 'kg')).toBe('1.000e+6');
    // Rounds up to 1e6, so it takes the exponent form rather than a 7-digit "1000000".
    expect(formatMass(999_999.7, 'kg')).toBe('1.000e+6');
    expect(formatMass(1e-3, 'kg')).toBe('0.001000');
    expect(formatMass(NaN, 'kg')).toBe('—');
  });

  it('parses mass to kg, accepting plain and exponent forms', () => {
    expect(parseMass('2.5', 'kg')).toBe(2.5);
    expect(parseMass('1e3', 'kg')).toBe(1000);
    expect(parseMass(' 1 ', 'M⊕')).toBe(5.9722e24);
    expect(parseMass('5.972e+24', 'kg')).toBe(5.972e24);
    expect(parseMass('.5', 'kg')).toBe(0.5);
  });

  it('rejects empty, non-numeric, non-positive and non-finite mass', () => {
    for (const bad of ['', '   ', 'abc', 'NaN', '0', '-1', '0e5', 'Infinity', '1e400', '0x10', '1,5', '1e', '2 kg']) {
      expect(parseMass(bad, 'kg'), bad).toBeNull();
    }
    // Finite text that overflows once converted to kg.
    expect(parseMass('1e300', 'M☉')).toBeNull();
  });

  it('round-trips mass through format and parse within 0.05%', () => {
    const values = [1, 7.342e22, 5.9722e24, 1.89813e27, 1.98847e30, 3.3e23, 123.4567, 9.9996e5, 1.0005e-3, 4.2e40];
    for (const x of values) {
      for (const u of UNITS) {
        const back = parseMass(formatMass(x, u), u);
        expect(back, `${x} ${u}`).not.toBeNull();
        // 4 significant figures round to within half a unit in the 4th digit: ≤ 5e-4 relative.
        expect(Math.abs(back! - x) / x, `${x} ${u}`).toBeLessThanOrEqual(5e-4);
      }
    }
  });

  it('formats distance in km below 1e9 m and in AU from there', () => {
    expect(formatDistance(3.844e8)).toBe('384,400 km');
    expect(formatDistance(6_371_000.4)).toBe('6,371 km');
    expect(formatDistance(0)).toBe('0 km');
    expect(formatDistance(999_999_999)).toBe('1,000,000 km');
    expect(formatDistance(1e9)).toBe('0.006685 AU');
    expect(formatDistance(AU)).toBe('1.000 AU');
    expect(formatDistance(30.07 * AU)).toBe('30.07 AU');
    expect(formatDistance(2e6 * AU)).toBe('2.000e+6 AU');
    expect(formatDistance(NaN)).toBe('—');
    expect(formatDistance(Infinity)).toBe('—');
  });

  it('formats speed in km/s with 3 decimals', () => {
    expect(formatSpeed(29_780)).toBe('29.780 km/s');
    expect(formatSpeed(1022.4)).toBe('1.022 km/s');
    expect(formatSpeed(0)).toBe('0.000 km/s');
    expect(formatSpeed(NaN)).toBe('—');
  });

  it('formats a period as a duration, with — when unbound', () => {
    expect(formatPeriod(27.32 * DAY)).toBe('27 d');
    expect(formatPeriod(Infinity)).toBe('—');
    expect(formatPeriod(NaN)).toBe('—');
  });

  it('formats an angle in degrees with 2 decimals', () => {
    expect(formatAngleDeg(23.44 * DEG)).toBe('23.44°');
    expect(formatAngleDeg(0)).toBe('0.00°');
    expect(formatAngleDeg(-Math.PI / 2)).toBe('-90.00°');
    expect(formatAngleDeg(NaN)).toBe('—');
  });
});
