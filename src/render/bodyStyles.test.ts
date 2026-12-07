import { describe, expect, it } from 'vitest';
import { solarSystemScenario } from '../scenarios/solarSystem';
import { BODY_STYLES, styleFor } from './bodyStyles';

/**
 * IAU WGCCRE 2015 (Archinal et al. 2018) evaluated at J2000 (T = d = 0), periodic terms included
 * (they move the Moon's pole by ~1.5°, Mars's by ~1.5° and Neptune's by ~0.5°). The period is 360°/Ẇ
 * from the prime-meridian rate W = W0 + Ẇ·d; negative Ẇ (Venus, Uranus) means retrograde.
 */
const IAU_J2000: Record<string, { ra: number; dec: number; wDotDegPerDay: number }> = {
  Sun: { ra: 286.13, dec: 63.87, wDotDegPerDay: 14.1844 },
  Mercury: { ra: 281.0103, dec: 61.4155, wDotDegPerDay: 6.1385108 },
  Venus: { ra: 272.76, dec: 67.16, wDotDegPerDay: -1.4813688 },
  Earth: { ra: 0, dec: 90, wDotDegPerDay: 360.9856235 },
  Moon: { ra: 266.858, dec: 65.641, wDotDegPerDay: 13.17635815 },
  Mars: { ra: 317.681, dec: 52.886, wDotDegPerDay: 350.891982443297 },
  Jupiter: { ra: 268.056595, dec: 64.495303, wDotDegPerDay: 870.536 },
  Saturn: { ra: 40.589, dec: 83.537, wDotDegPerDay: 810.7939024 },
  Uranus: { ra: 257.311, dec: -15.175, wDotDegPerDay: -501.1600928 },
  Neptune: { ra: 299.334, dec: 42.95, wDotDegPerDay: 536.3128492 },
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

  it('matches the IAU WGCCRE 2015 poles and rotation rates at J2000', () => {
    for (const [name, iau] of Object.entries(IAU_J2000)) {
      const s = BODY_STYLES[name];
      // Poles are stored at the published precision (≥ 3 decimals) and periods to ≥ 4 significant
      // digits, so 0.5e-3° and 0.005 h are rounding limits, not fudge factors.
      expect(s.pole.raDeg, `${name} RA`).toBeCloseTo(iau.ra, 3);
      expect(s.pole.decDeg, `${name} Dec`).toBeCloseTo(iau.dec, 3);
      expect(s.rotationPeriodHours, `${name} period`).toBeCloseTo((360 / iau.wDotDegPerDay) * 24, 2);
    }
  });

  it('falls back to a plain style for unknown bodies', () => {
    const s = styleFor('Planet X');
    expect(s.map).toBeUndefined();
    expect(s.rotationPeriodHours).toBeGreaterThan(0);
  });
});
