import { describe, expect, it } from 'vitest';
import { solarSystemScenario } from '../scenarios/solarSystem';
import { BODY_STYLES, styleFor, styleOfBody } from './bodyStyles';

const sind = (deg: number) => Math.sin((deg * Math.PI) / 180);
const cosd = (deg: number) => Math.cos((deg * Math.PI) / 180);

// Periodic-term arguments at J2000 (d = T = 0), IAU WGCCRE 2015 (Archinal et al. 2018).
const E = [125.045, 250.089, 260.008, 176.625, 357.529, 311.589, 134.963, 276.617, 34.226, 15.134, 119.743, 239.961, 25.053];
const [E1, E2, E3, E4, E5, E6, E7, E8, E9, E10, E11, E12, E13] = E;
const [Ja, Jb, Jc, Jd, Je] = [99.360714, 175.895369, 300.323162, 114.012305, 49.511251];
const N = 357.85;

/**
 * IAU WGCCRE 2015 (Archinal et al. 2018) evaluated here at J2000 (T = d = 0) from the published
 * coefficients, periodic terms included (they move the Moon's pole by ~1.5°, Mars's by ~1.5° and
 * Neptune's by ~0.5°, and the Moon's W0 by ~2.9°). W = W0 + Ẇ·d is the prime-meridian angle; the period
 * is 360°/Ẇ, and a negative Ẇ (Venus, Uranus) means retrograde.
 */
const IAU_J2000: Record<string, { ra: number; dec: number; w0: number; wDotDegPerDay: number }> = {
  Sun: { ra: 286.13, dec: 63.87, w0: 84.176, wDotDegPerDay: 14.1844 },
  Mercury: {
    ra: 281.0103,
    dec: 61.4155,
    w0:
      329.5988 + 0.01067257 * sind(174.7910857) - 0.00112309 * sind(349.5821714) - 0.0001104 * sind(164.3732571) -
      0.00002539 * sind(339.1643429) - 0.00000571 * sind(153.9554286),
    wDotDegPerDay: 6.1385108,
  },
  Venus: { ra: 272.76, dec: 67.16, w0: 160.2, wDotDegPerDay: -1.4813688 },
  Earth: { ra: 0, dec: 90, w0: 190.147, wDotDegPerDay: 360.9856235 },
  Moon: {
    ra:
      269.9949 - 3.8787 * sind(E1) - 0.1204 * sind(E2) + 0.07 * sind(E3) - 0.0172 * sind(E4) + 0.0072 * sind(E6) -
      0.0052 * sind(E10) + 0.0043 * sind(E13),
    dec:
      66.5392 + 1.5419 * cosd(E1) + 0.0239 * cosd(E2) - 0.0278 * cosd(E3) + 0.0068 * cosd(E4) - 0.0029 * cosd(E6) +
      0.0009 * cosd(E7) + 0.0008 * cosd(E10) - 0.0009 * cosd(E13),
    w0:
      38.3213 + 3.561 * sind(E1) + 0.1208 * sind(E2) - 0.0642 * sind(E3) + 0.0158 * sind(E4) + 0.0252 * sind(E5) -
      0.0066 * sind(E6) - 0.0047 * sind(E7) - 0.0046 * sind(E8) + 0.0028 * sind(E9) + 0.0052 * sind(E10) +
      0.004 * sind(E11) + 0.0019 * sind(E12) - 0.0044 * sind(E13),
    wDotDegPerDay: 13.17635815,
  },
  Mars: {
    ra:
      317.269202 + 0.000068 * sind(198.991226) + 0.000238 * sind(226.292679) + 0.000052 * sind(249.663391) +
      0.000009 * sind(266.18351) + 0.419057 * sind(79.398797),
    dec:
      54.432516 + 0.000051 * cosd(122.433576) + 0.000141 * cosd(43.058401) + 0.000031 * cosd(57.663379) +
      0.000005 * cosd(79.476401) + 1.591274 * cosd(166.325722),
    w0:
      176.049863 + 0.000145 * sind(129.071773) + 0.000157 * sind(36.352167) + 0.00004 * sind(56.668646) +
      0.000001 * sind(67.364003) + 0.000001 * sind(104.79268) + 0.584542 * sind(95.391654),
    wDotDegPerDay: 350.891982443297,
  },
  Jupiter: {
    ra: 268.056595 + 0.000117 * sind(Ja) + 0.000938 * sind(Jb) + 0.001432 * sind(Jc) + 0.00003 * sind(Jd) + 0.00215 * sind(Je),
    dec: 64.495303 + 0.00005 * cosd(Ja) + 0.000404 * cosd(Jb) + 0.000617 * cosd(Jc) - 0.000013 * cosd(Jd) + 0.000926 * cosd(Je),
    w0: 284.95,
    wDotDegPerDay: 870.536,
  },
  Saturn: { ra: 40.589, dec: 83.537, w0: 38.9, wDotDegPerDay: 810.7939024 },
  Uranus: { ra: 257.311, dec: -15.175, w0: 203.81, wDotDegPerDay: -501.1600928 },
  Neptune: {
    ra: 299.36 + 0.7 * sind(N),
    dec: 43.46 - 0.51 * cosd(N),
    w0: 249.978 - 0.48 * sind(N),
    wDotDegPerDay: 541.1397757,
  },
};

describe('bodyStyles', () => {
  it('has a style for every Solar System body', () => {
    for (const b of solarSystemScenario().bodies) expect(BODY_STYLES[b.name], b.name).toBeDefined();
  });

  it('has physically sensible values', () => {
    for (const [name, s] of Object.entries(BODY_STYLES)) {
      expect(Math.abs(s.pole.decDeg), name).toBeLessThanOrEqual(90);
      expect(Math.abs(s.rotationPeriodHours), name).toBeGreaterThan(5);
      if (s.ring) expect(s.ring.outer).toBeGreaterThan(s.ring.inner);
    }
    expect(BODY_STYLES.Venus.rotationPeriodHours).toBeLessThan(0); // retrograde
    expect(BODY_STYLES.Uranus.rotationPeriodHours).toBeLessThan(0);
    expect(BODY_STYLES.Saturn.ring).toBeDefined();
  });

  it('matches the IAU WGCCRE 2015 poles, prime meridians and rotation rates at J2000', () => {
    for (const [name, iau] of Object.entries(IAU_J2000)) {
      const s = BODY_STYLES[name];
      // Angles are stored at the published precision (≥ 3 decimals) and periods to ≥ 4 significant
      // digits, so 0.5e-3° and 0.005 h are rounding limits, not fudge factors.
      expect(s.pole.raDeg, `${name} RA`).toBeCloseTo(iau.ra, 3);
      expect(s.pole.decDeg, `${name} Dec`).toBeCloseTo(iau.dec, 3);
      expect(s.primeMeridianDeg, `${name} W0`).toBeCloseTo(iau.w0, 3);
      expect(s.rotationPeriodHours, `${name} period`).toBeCloseTo((360 / iau.wDotDegPerDay) * 24, 2);
    }
  });

  it('falls back to a plain style for unknown bodies', () => {
    const s = styleFor('Planet X');
    expect(s.map).toBeUndefined();
    expect(s.rotationPeriodHours).toBeGreaterThan(0);
  });

  it('ignores Object.prototype keys (names come from shared links)', () => {
    for (const n of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(styleFor(n)).toBe(styleFor('Planet X'));
    }
  });
});

describe('styleOfBody', () => {
  it('uses the style key when there is one, else the name', () => {
    expect(styleOfBody({ name: 'Gas giant 1', style: 'Jupiter' })).toBe(BODY_STYLES.Jupiter);
    expect(styleOfBody({ name: 'Earth' })).toBe(BODY_STYLES.Earth);
    expect(styleOfBody({ name: 'Rocky planet 1' })).toBe(styleFor('no such body'));
    expect(styleOfBody({ name: 'Rocky planet 1' }).map).toBeUndefined();
  });
});

describe('gaseous styles', () => {
  it('marks the gas and ice giants, and only them, as having no surface to melt', () => {
    const gaseous = Object.entries(BODY_STYLES).filter(([, s]) => s.gaseous).map(([k]) => k).sort();
    expect(gaseous).toEqual(['HotJupiter', 'IceGiant', 'Jupiter', 'Neptune', 'Saturn', 'Uranus']);
  });
});
