import type { Scenario, ScenarioBody } from './types';

/**
 * Constants of the original 2D simulator (legacy/app.js, 2022), kept as they were: its AU, its G, its
 * Sun mass for Kepler's third law (1.968e30, not the 1.98892e30 it gives the Sun as a body) and its masses.
 */
const LEGACY_AU = 149.6e6 * 1000;
const LEGACY_G = 6.67428e-11;
const LEGACY_KEPLER_SUN = 1.968e30;

/** name, x (AU, with the original's sign), mass (kg), radius (m), colour (the original's rgba as hex). */
const ROWS: [string, number, number, number, string][] = [
  ['Sun', 0, 1.98892e30, 696340000, '#ffff00'],
  ['Mercury', 0.387, 0.33e24, 2439700, '#666699'],
  ['Venus', 0.723, 4.8685e24, 6051800, '#ffffff'],
  ['Earth', -1, 5.9742e24, 6371000, '#0099ff'],
  ['Mars', -1.524, 6.39e23, 3389500, '#ff0000'],
  ['Jupiter', -5.2, 1.898e27, 69911000, '#ffa500'],
  ['Saturn', -9.538, 5.683e26, 58232000, '#ffd600'],
  ['Uranus', -19.8, 8.681e25, 25362000, '#00e0ff'],
  ['Neptune', -30, 1.024e26, 24622000, '#0085ff'],
];

/** The original's Planet constructor: y velocity from Kepler's third law, counter-clockwise; 0 at the origin. */
function legacyVy(x: number): number {
  if (x === 0) return 0;
  const orbitalPeriod = ((4 * Math.PI ** 2 * Math.abs(x) ** 3) / (LEGACY_G * LEGACY_KEPLER_SUN)) ** 0.5;
  return -((2 * Math.PI) / orbitalPeriod) * x;
}

/**
 * A tribute to the 2022 original: the Sun and the eight planets lined up on the x axis, in the ecliptic,
 * with its distances, masses, radii and colours, and its circular speeds. No Moon. Like the original,
 * the Sun starts at rest at the origin, so the system drifts slowly (the planets' momentum is not zero).
 */
export function legacy2022Scenario(): Scenario {
  const bodies: ScenarioBody[] = ROWS.map(([name, xAU, mass, radius, color]) => {
    const x = xAU * LEGACY_AU;
    return { name, color, star: name === 'Sun', x, y: 0, z: 0, vx: 0, vy: legacyVy(x), vz: 0, mass, radius };
  });
  return {
    id: 'legacy-2022',
    name: 'Legacy (2022)',
    dt: 3600,
    bodies,
    initialView: { focus: 'Sun', distance: 40 * LEGACY_AU },
  };
}
