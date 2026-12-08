import { AU, G } from '../physics/constants';
import { GM_SUN, R_SUN } from '../physics/ephemeris';
import type { Scenario, ScenarioBody } from './types';

const M_STAR = 0.8 * (GM_SUN / G);
/** Main-sequence R ∝ M^0.8: about 0.84 R☉ for 0.8 M☉. */
const R_STAR = 0.8 ** 0.8 * R_SUN;
/** Earth's mass and radius (GM from JPL DE440). */
const M_PLANET = 3.986004418e14 / G;
const R_PLANET = 6.371e6;
/** Separation of the stars (circular). */
const SEPARATION = 0.2 * AU;
/** Planet's distance from the barycentre: well outside the ~2.5 × separation stability limit (0.5 AU). */
const PLANET_DISTANCE = 1.2 * AU;

/**
 * Two 0.8 M☉ stars on a 0.2 AU circular mutual orbit (period ~26 days), and an Earth-mass circumbinary
 * planet on a circular orbit at 1.2 AU from the barycentre (treating the binary as one point mass).
 * All counter-clockwise in the ecliptic; the barycentre is at rest at the origin.
 */
export function binaryStarScenario(): Scenario {
  const mBinary = 2 * M_STAR;
  const M = mBinary + M_PLANET;
  // Binary barycentre ↔ planet as a two-body circular orbit, so that the planet is PLANET_DISTANCE from
  // the total barycentre and the total momentum is zero.
  const R = (PLANET_DISTANCE * M) / mBinary;
  const vOuter = Math.sqrt((G * M) / R);
  const bx = -(M_PLANET / M) * R, bvy = -(M_PLANET / M) * vOuter;
  const px = (mBinary / M) * R, pvy = (mBinary / M) * vOuter;
  // The stars about their own barycentre: each at SEPARATION/2, each at half the relative speed.
  const vInner = Math.sqrt((G * mBinary) / SEPARATION) / 2;
  const half = SEPARATION / 2;
  const bodies: ScenarioBody[] = [
    { name: 'Star A', color: '#ffc66e', star: true, style: 'Sun', x: bx, y: half, z: 0, vx: -vInner, vy: bvy, vz: 0, mass: M_STAR, radius: R_STAR },
    { name: 'Star B', color: '#ffb35c', star: true, style: 'Sun', x: bx, y: -half, z: 0, vx: vInner, vy: bvy, vz: 0, mass: M_STAR, radius: R_STAR },
    { name: 'Planet', color: '#b07a52', x: px, y: 0, z: 0, vx: 0, vy: pvy, vz: 0, mass: M_PLANET, radius: R_PLANET },
  ];
  return {
    id: 'binary-star',
    name: 'Binary star',
    dt: 3600,
    bodies,
    initialView: { focus: 'Star A', distance: 4 * AU },
  };
}
