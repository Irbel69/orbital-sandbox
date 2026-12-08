import { AU, G, YEAR } from '../physics/constants';
import { GM_SUN, R_SUN } from '../physics/ephemeris';
import { mulberry32, type Rng } from '../physics/rng';
import type { Scenario, ScenarioBody } from './types';

/** Parsec and kiloparsec (m), by the IAU 2015 definition: 648000/π AU. */
export const PC = (648_000 / Math.PI) * AU;
export const KPC = 1e3 * PC;

const M_SUN = GM_SUN / G;

export const GALAXY = {
  /** Point masses (see the plan for the step time that sets this number). */
  stars: 400,
  /**
   * Each point stands for a cloud of stars. 400 × 5e6 M☉ is half the core's mass, so the disk's own gravity
   * matters (with 1 M☉ points it was a Keplerian disk around the core, orbits of Gyr), while the core keeps
   * it stable: with a disk 4× the core (1e7 M☉ points, 1e9 M☉ core) the cold disk broke into clumps within
   * ~300 Myr. A point at 2 kpc moves at ~106 km/s and orbits in ~116 Myr.
   */
  starMass: 5e6 * M_SUN,
  /**
   * Stability margin: inside the softening core a point oscillates at ω = √(G·M/ε³) ≈ 3.8e-13 rad/s, so
   * ω·dt ≈ 1.2 at dt = 1e5 yr. Leapfrog is stable below ω·dt = 2, the Yoshida-4 composition the simulation
   * uses only below ≈ 1.57 (computed for a harmonic oscillator). A heavier core or a longer dt crosses it.
   */
  coreMass: 4e9 * M_SUN,
  /** Exponential disk: Σ ∝ e^(−R/scaleLength), cut at `cutoff`. */
  scaleLength: 1 * KPC,
  cutoff: 4 * KPC,
  softening: 50 * PC,
  /** Velocity dispersion per component, as a fraction of the circular speed. */
  dispersion: 0.05,
  /** Star temperatures are log-uniform in this range (K); they only set the colour. */
  tMin: 3000,
  tMax: 10000,
} as const;

const clamp255 = (v: number) => Math.round(Math.min(255, Math.max(0, v)));
const hex2 = (v: number) => clamp255(v).toString(16).padStart(2, '0');

/**
 * Approximate sRGB colour of a black body at `kelvin` (T. Helland's fit, good from 1000 to 40000 K):
 * red below ~3500 K, white near 6500 K, blue above.
 */
export function starColor(kelvin: number): string {
  const t = kelvin / 100;
  const r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592;
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return `#${hex2(r)}${hex2(g)}${hex2(b)}`;
}

/** A standard normal deviate (Box–Muller). */
function gaussian(rng: Rng): number {
  const u = 1 - rng.next(); // (0, 1], so the log is finite
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng.next());
}

/** A radius from p(R) ∝ R·e^(−R/h) on [0, cutoff], by rejection (the density peaks at R = h). */
function diskRadius(rng: Rng): number {
  const { scaleLength: h, cutoff } = GALAXY;
  const peak = Math.exp(-1);
  for (;;) {
    const R = rng.next() * cutoff;
    if (rng.next() * peak <= (R / h) * Math.exp(-R / h)) return R;
  }
}

/**
 * A 4e9 M☉ core (a star, drawn as a normal body) inside an exponential disk of `GALAXY.stars` point
 * masses of 5e6 M☉ each (star clouds). Each point starts on the circular orbit for the softened attraction of the mass inside its
 * radius (the core plus the stars closer in, treated as spherical), plus a Gaussian dispersion of 5% of
 * that speed per component. The disk thickness follows from the vertical dispersion: σ_z = 5% of R.
 * The whole system is re-centred so that its barycentre is at rest at the origin. Deterministic for a seed.
 */
export function smallGalaxyScenario(
  seed = 1, starCount: number = GALAXY.stars, starMass: number = GALAXY.starMass, coreMass: number = GALAXY.coreMass,
): Scenario {
  const rng = mulberry32(seed);
  const eps2 = GALAXY.softening ** 2;
  const stars: ScenarioBody[] = [];
  for (let k = 0; k < starCount; k++) {
    const R = diskRadius(rng);
    const phi = 2 * Math.PI * rng.next();
    const z = GALAXY.dispersion * R * gaussian(rng);
    const kelvin = GALAXY.tMin * (GALAXY.tMax / GALAXY.tMin) ** rng.next();
    stars.push({
      name: `Star ${k + 1}`, color: starColor(kelvin), point: true,
      x: R * Math.cos(phi), y: R * Math.sin(phi), z, vx: 0, vy: 0, vz: 0, mass: starMass, radius: R_SUN,
    });
  }
  // Circular speeds from the enclosed mass, innermost first.
  const r = stars.map((s) => Math.hypot(s.x, s.y, s.z));
  const order = r.map((_, k) => k).sort((a, b) => r[a] - r[b]);
  let enclosed = coreMass;
  for (const k of order) {
    const s = stars[k];
    const R = Math.hypot(s.x, s.y);
    // Softened: a = G·M·r / (r² + ε²)^(3/2) = v² / r.
    const v = Math.sqrt((G * enclosed * r[k] ** 2) / (r[k] ** 2 + eps2) ** 1.5);
    const sigma = GALAXY.dispersion * v;
    s.vx = (-v * s.y) / R + sigma * gaussian(rng);
    s.vy = (v * s.x) / R + sigma * gaussian(rng);
    s.vz = sigma * gaussian(rng);
    enclosed += s.mass;
  }
  const core: ScenarioBody = {
    name: 'Core', color: '#fff4e0', star: true, style: 'Sun',
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: coreMass, radius: R_SUN,
  };
  const bodies = [core, ...stars];
  let M = 0;
  const c = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  const fields = ['x', 'y', 'z', 'vx', 'vy', 'vz'] as const;
  for (const b of bodies) {
    M += b.mass;
    for (const f of fields) c[f] += b.mass * b[f];
  }
  for (const b of bodies) for (const f of fields) b[f] -= c[f] / M;
  return {
    id: 'small-galaxy',
    name: 'Small galaxy',
    dt: 1e5 * YEAR,
    softening: GALAXY.softening,
    collisions: false,
    bodies,
    initialView: { focus: 'Core', distance: 2e20 },
  };
}
