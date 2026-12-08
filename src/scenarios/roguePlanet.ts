import { AU, DEG, G } from '../physics/constants';
import { GM_SUN } from '../physics/ephemeris';
import { solarSystemScenario } from './solarSystem';
import type { Scenario, ScenarioBody } from './types';

/** Jupiter's GM (planet only, JPL) and mean radius. */
const M_JUPITER = 1.26686534e17 / G;
const R_JUPITER = 6.9911e7;

/**
 * The rogue's approach, relative to the Sun: a hyperbola with perihelion q = 2 AU (just outside Mars's
 * orbit), inclined 30° to the ecliptic, with the perihelion at the ascending node (Ω = 0, ω = 0), so it
 * comes up from below the ecliptic and crosses it at perihelion. It starts inbound at 40 AU with 15 km/s.
 */
export const ROGUE = {
  mass: 5 * M_JUPITER,
  radius: R_JUPITER,
  startDistance: 40 * AU,
  startSpeed: 15e3,
  perihelion: 2 * AU,
  inclination: 30 * DEG,
  node: 0,
  argPeri: 0,
} as const;

/** The rogue's start state relative to the Sun (inbound, so the true anomaly is negative). */
export function rogueStartState() {
  const { mass, startDistance: r, startSpeed: v, perihelion: q, inclination: i, node, argPeri } = ROGUE;
  const mu = GM_SUN + G * mass;
  const a = -mu / (v * v - (2 * mu) / r); // < 0: hyperbolic
  const e = 1 - q / a;
  const p = a * (1 - e * e);
  const nu = -Math.acos((p / r - 1) / e);
  const xp = r * Math.cos(nu), yp = r * Math.sin(nu);
  const k = Math.sqrt(mu / p);
  const vxp = -k * Math.sin(nu), vyp = k * (e + Math.cos(nu));
  const cO = Math.cos(node), sO = Math.sin(node);
  const cw = Math.cos(argPeri), sw = Math.sin(argPeri);
  const ci = Math.cos(i), si = Math.sin(i);
  const r11 = cO * cw - sO * sw * ci, r12 = -cO * sw - sO * cw * ci;
  const r21 = sO * cw + cO * sw * ci, r22 = -sO * sw + cO * cw * ci;
  const r31 = sw * si, r32 = cw * si;
  return {
    x: r11 * xp + r12 * yp, y: r21 * xp + r22 * yp, z: r31 * xp + r32 * yp,
    vx: r11 * vxp + r12 * vyp, vy: r21 * vxp + r22 * vyp, vz: r31 * vxp + r32 * vyp,
  };
}

/**
 * The Solar System at J2000 plus a 5 M♃ rogue planet coming in at 15 km/s from 40 AU (see ROGUE).
 * The Solar System keeps its barycentric frame; the system as a whole then drifts at ~70 m/s.
 */
export function roguePlanetScenario(): Scenario {
  const base = solarSystemScenario();
  const sun = base.bodies.find((b) => b.name === 'Sun')!;
  const rel = rogueStartState();
  const rogue: ScenarioBody = {
    name: 'Rogue planet', color: '#9a7fc4',
    x: sun.x + rel.x, y: sun.y + rel.y, z: sun.z + rel.z,
    vx: sun.vx + rel.vx, vy: sun.vy + rel.vy, vz: sun.vz + rel.vz,
    mass: ROGUE.mass, radius: ROGUE.radius,
  };
  return {
    ...base,
    id: 'rogue-planet',
    name: 'Rogue planet',
    bodies: [...base.bodies, rogue],
    initialView: { focus: 'Sun', distance: 60 * AU },
  };
}
