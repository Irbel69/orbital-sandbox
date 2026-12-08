import { AU, DEG, G } from '../physics/constants';
import { solarSystemJ2000 } from '../physics/ephemeris';
import { elementsToState } from '../physics/kepler';
import type { Scenario, ScenarioBody } from './types';

const GM_EARTH = 3.986004418e14;
const GM_MOON = 4.9028000661e12;
const R_EARTH = 6.371e6;
const R_MOON = 1.7374e6;

/**
 * Mean lunar elements at J2000, relative to Earth, in the ecliptic J2000 frame:
 * L = 218.316°, ϖ = 83.353°, Ω = 125.044°. The phase is good to a few degrees.
 */
const MOON_J2000 = {
  a: 3.844e8,
  e: 0.0549,
  i: 5.145 * DEG,
  node: 125.044 * DEG,
  argPeri: (83.353 - 125.044 + 360) * DEG,
  meanAnomaly: (218.316 - 83.353) * DEG,
};

const COLORS: Record<string, string> = {
  Sun: '#ffd27a',
  Mercury: '#9e9e9e',
  Venus: '#e8cda2',
  Earth: '#3f7fd6',
  Moon: '#bfbfbf',
  Mars: '#c1440e',
  Jupiter: '#d8b48a',
  Saturn: '#e3cf9b',
  Uranus: '#9fd8e0',
  Neptune: '#4466dd',
};

/** Sun, planets and the Moon at J2000. The ephemeris gives the Earth–Moon barycentre, which is split here. */
export function solarSystemScenario(): Scenario {
  const bodies: ScenarioBody[] = [];
  for (const b of solarSystemJ2000()) {
    if (b.name !== 'Earth') {
      bodies.push({ ...b, color: COLORS[b.name], star: b.name === 'Sun' });
      continue;
    }
    const rel = elementsToState(MOON_J2000, GM_EARTH + GM_MOON);
    const fEarth = GM_MOON / (GM_EARTH + GM_MOON);
    const fMoon = GM_EARTH / (GM_EARTH + GM_MOON);
    bodies.push({
      name: 'Earth', color: COLORS.Earth,
      x: b.x - fEarth * rel.x, y: b.y - fEarth * rel.y, z: b.z - fEarth * rel.z,
      vx: b.vx - fEarth * rel.vx, vy: b.vy - fEarth * rel.vy, vz: b.vz - fEarth * rel.vz,
      mass: GM_EARTH / G, radius: R_EARTH,
    });
    bodies.push({
      name: 'Moon', color: COLORS.Moon,
      x: b.x + fMoon * rel.x, y: b.y + fMoon * rel.y, z: b.z + fMoon * rel.z,
      vx: b.vx + fMoon * rel.vx, vy: b.vy + fMoon * rel.vy, vz: b.vz + fMoon * rel.vz,
      mass: GM_MOON / G, radius: R_MOON,
    });
  }
  return {
    id: 'solar-system',
    name: 'Solar System (J2000)',
    dt: 3600,
    bodies,
    initialView: { focus: 'Sun', distance: 4 * AU },
  };
}
