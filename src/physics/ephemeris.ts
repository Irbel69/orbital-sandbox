import { AU, DEG, G } from './constants';
import type { BodyInit } from './state';
import { elementsToState } from './kepler';

/**
 * Data from the JPL "Approximate Positions of the Planets" (E. M. Standish), Table 1, valid 1800–2050:
 * elements at J2000 in the ecliptic and equinox of J2000.
 * Columns: a (AU), e, I (deg), L mean longitude (deg), ϖ longitude of perihelion (deg), Ω (deg).
 * GM values (m³/s²) are for planet *systems* (planet + moons), from JPL DE440.
 * "Earth" here is the Earth–Moon barycentre; the scenario layer splits it into Earth and the Moon.
 */
interface PlanetRow {
  name: string;
  gm: number;
  radius: number;
  el: [a: number, e: number, I: number, L: number, varpi: number, node: number];
}

export const GM_SUN = 1.32712440041279e20;
export const R_SUN = 6.957e8;

export const PLANETS_J2000: readonly PlanetRow[] = [
  { name: 'Mercury', gm: 2.2031868551e13, radius: 2.4397e6, el: [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593] },
  { name: 'Venus', gm: 3.24858592e14, radius: 6.0518e6, el: [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255] },
  { name: 'Earth', gm: 4.035032355e14, radius: 6.371e6, el: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0] },
  { name: 'Mars', gm: 4.2828375816e13, radius: 3.3895e6, el: [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891] },
  { name: 'Jupiter', gm: 1.267127641e17, radius: 6.9911e7, el: [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909] },
  { name: 'Saturn', gm: 3.79405848418e16, radius: 5.8232e7, el: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448] },
  { name: 'Uranus', gm: 5.7945564e15, radius: 2.5362e7, el: [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503] },
  { name: 'Neptune', gm: 6.83652710058e15, radius: 2.4622e7, el: [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574] },
];

export type NamedBody = BodyInit & { name: string };

/** Sun and planet barycentres at J2000 (TDB), barycentric, ecliptic J2000 frame, SI units. */
export function solarSystemJ2000(): NamedBody[] {
  const bodies: NamedBody[] = [
    { name: 'Sun', x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: GM_SUN / G, radius: R_SUN },
  ];
  for (const p of PLANETS_J2000) {
    const [a, e, I, L, varpi, node] = p.el;
    const sv = elementsToState(
      { a: a * AU, e, i: I * DEG, node: node * DEG, argPeri: (varpi - node) * DEG, meanAnomaly: (L - varpi) * DEG },
      GM_SUN + p.gm,
    );
    bodies.push({ name: p.name, ...sv, mass: p.gm / G, radius: p.radius });
  }
  // Shift from heliocentric to barycentric: centre of mass at rest at the origin.
  let M = 0, cx = 0, cy = 0, cz = 0, cvx = 0, cvy = 0, cvz = 0;
  for (const b of bodies) {
    M += b.mass;
    cx += b.mass * b.x;
    cy += b.mass * b.y;
    cz += b.mass * b.z;
    cvx += b.mass * b.vx;
    cvy += b.mass * b.vy;
    cvz += b.mass * b.vz;
  }
  for (const b of bodies) {
    b.x -= cx / M;
    b.y -= cy / M;
    b.z -= cz / M;
    b.vx -= cvx / M;
    b.vy -= cvy / M;
    b.vz -= cvz / M;
  }
  return bodies;
}
