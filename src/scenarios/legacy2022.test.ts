import { describe, expect, it } from 'vitest';
import { loadScenario } from './index';
import { legacy2022Scenario } from './legacy2022';

// Copied from legacy/app.js (2022), which must not be imported or modified.
const LEGACY_AU = 149.6e6 * 1000;
const LEGACY_G = 6.67428e-11;
const globalMasses: Record<string, number> = {
  Sun: 1.98892e30,
  Earth: 5.9742e24,
  Mars: 6.39e23,
  Mercury: 0.33e24,
  Venus: 4.8685e24,
  Jupiter: 1.898e27,
  Saturn: 5.683e26,
  Uranus: 8.681e25,
  Neptune: 1.024e26,
};
const X: Record<string, number> = {
  Sun: 0, Mercury: 0.387, Venus: 0.723, Earth: -1, Mars: -1.524,
  Jupiter: -5.2, Saturn: -9.538, Uranus: -19.8, Neptune: -30,
};

/** The original's Planet constructor: y_vel from Kepler's third law with its own M☉ = 1.968e30. */
function legacyVy(x: number): number {
  let orbitalPeriod = ((4 * Math.PI ** 2 * Math.abs(x) ** 3) / (LEGACY_G * 1.968 * 10 ** 30)) ** 0.5;
  orbitalPeriod = orbitalPeriod == 0 ? 1 : orbitalPeriod;
  return -((2 * Math.PI) / orbitalPeriod) * x;
}

describe('legacy2022Scenario', () => {
  it('has the Sun and eight planets in the original order, with the original masses', () => {
    const sc = legacy2022Scenario();
    expect(sc.id).toBe('legacy-2022');
    expect(sc.bodies.map((b) => b.name)).toEqual([
      'Sun', 'Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune',
    ]);
    for (const b of sc.bodies) {
      expect(b.mass).toBe(globalMasses[b.name]);
      expect(b.color).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(sc.bodies.filter((b) => b.star).map((b) => b.name)).toEqual(['Sun']);
    expect(loadScenario('legacy-2022').bodies).toHaveLength(9);
  });

  it('puts every body on the x axis at the original distance and sign, in the ecliptic', () => {
    for (const b of legacy2022Scenario().bodies) {
      expect(b.x).toBe(X[b.name] * LEGACY_AU);
      expect([b.y, b.z, b.vx, b.vz]).toEqual([0, 0, 0, 0]);
    }
  });

  it('gives the original circular speeds, the Sun at rest', () => {
    for (const b of legacy2022Scenario().bodies) {
      // The same formula with the same constants: equal to the last bit.
      expect(b.vy).toBe(b.name === 'Sun' ? 0 : legacyVy(b.x));
    }
    const earth = legacy2022Scenario().bodies.find((b) => b.name === 'Earth')!;
    // Earth at x < 0 moves in +y (counter-clockwise seen from +z) at √(G·1.968e30 / 1 AU) ≈ 29.63 km/s.
    expect(earth.vy).toBeGreaterThan(29.6e3);
    expect(earth.vy).toBeLessThan(29.7e3);
  });
});
