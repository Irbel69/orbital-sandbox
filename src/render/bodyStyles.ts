import type { SpacecraftModelId } from './spacecraftModels';

export interface BodyStyle {
  /** Texture file in public/textures (served from ./textures/). */
  map?: string;
  nightMap?: string;
  clouds?: string;
  /** North pole direction, ICRF equatorial J2000 (IAU WGCCRE). */
  pole: { raDeg: number; decDeg: number };
  /**
   * IAU prime-meridian angle W at J2000 (W0): from the node of the body's equator on the ICRF equator
   * (direction RA α0 + 90°, Dec 0) to the prime meridian (longitude 0), measured eastwards, i.e.
   * right-handed about the north pole.
   */
  primeMeridianDeg: number;
  /** Sidereal rotation period; negative means retrograde. */
  rotationPeriodHours: number;
  /** Rim-glow atmosphere: colour and strength (0–1). */
  atmosphere?: { color: string; strength: number };
  /** Ring radii in body radii, with an alpha/colour strip texture. */
  ring?: { inner: number; outer: number; texture: string };
  /**
   * A look other than a lit sphere: 'black-hole' is an unlit black sphere with a thin bright ring around it
   * (tinted by the body's colour); 'artificial' is a small faceted, metallic body (spacecraft).
   */
  look?: 'black-hole' | 'artificial';
  /** An 'artificial' body's 3D model, drawn instead of the faceted body once it is large enough on screen. */
  model?: SpacecraftModelId;
  /** A gas or ice giant: no solid surface, so an impact leaves no molten spot (`heatSpots.ts`). */
  gaseous?: boolean;
}

/** No texture: the pole and spin only matter for a map, so any will do. */
const UNTEXTURED = { pole: { raDeg: 0, decDeg: 90 }, primeMeridianDeg: 0, rotationPeriodHours: 24 } as const;

/**
 * IAU WGCCRE 2015 (Archinal et al. 2018) values evaluated at J2000 (T = d = 0), periodic terms included
 * (Mercury, Moon, Mars, Jupiter, Neptune). Period = 360°/Ẇ, with W = W0 + Ẇ·d.
 */
export const BODY_STYLES: Record<string, BodyStyle> = {
  Sun: {
    map: '2k_sun.jpg', pole: { raDeg: 286.13, decDeg: 63.87 }, primeMeridianDeg: 84.176, rotationPeriodHours: 609.12,
  },
  Mercury: {
    map: '2k_mercury.jpg', pole: { raDeg: 281.0103, decDeg: 61.4155 }, primeMeridianDeg: 329.6,
    rotationPeriodHours: 1407.51,
  },
  Venus: {
    map: '2k_venus_atmosphere.jpg', pole: { raDeg: 272.76, decDeg: 67.16 }, primeMeridianDeg: 160.2,
    rotationPeriodHours: -5832.44,
    atmosphere: { color: '#ffd9a0', strength: 0.6 },
  },
  Earth: {
    map: '2k_earth_daymap.jpg', nightMap: '2k_earth_nightmap.jpg', clouds: '2k_earth_clouds.jpg',
    pole: { raDeg: 0, decDeg: 90 }, primeMeridianDeg: 190.147, rotationPeriodHours: 23.9345,
    atmosphere: { color: '#6fa8ff', strength: 0.9 },
  },
  Moon: {
    map: '2k_moon.jpg', pole: { raDeg: 266.858, decDeg: 65.641 }, primeMeridianDeg: 41.1953,
    rotationPeriodHours: 655.72,
  },
  Mars: {
    map: '2k_mars.jpg', pole: { raDeg: 317.681, decDeg: 52.886 }, primeMeridianDeg: 176.6321,
    rotationPeriodHours: 24.623,
    atmosphere: { color: '#ffb38a', strength: 0.25 },
  },
  Jupiter: {
    gaseous: true,
    map: '2k_jupiter.jpg', pole: { raDeg: 268.0572, decDeg: 64.4958 }, primeMeridianDeg: 284.95,
    rotationPeriodHours: 9.925,
    atmosphere: { color: '#f3dcb8', strength: 0.35 },
  },
  Saturn: {
    gaseous: true,
    map: '2k_saturn.jpg', pole: { raDeg: 40.589, decDeg: 83.537 }, primeMeridianDeg: 38.9, rotationPeriodHours: 10.656,
    atmosphere: { color: '#f5e3b5', strength: 0.3 },
    ring: { inner: 1.24, outer: 2.27, texture: '2k_saturn_ring_alpha.png' },
  },
  Uranus: {
    gaseous: true,
    map: '2k_uranus.jpg', pole: { raDeg: 257.311, decDeg: -15.175 }, primeMeridianDeg: 203.81,
    rotationPeriodHours: -17.24,
    atmosphere: { color: '#a9e8f0', strength: 0.4 },
  },
  Neptune: {
    gaseous: true,
    map: '2k_neptune.jpg', pole: { raDeg: 299.334, decDeg: 42.95 }, primeMeridianDeg: 249.996,
    rotationPeriodHours: 15.9663,
    atmosphere: { color: '#7d9cff', strength: 0.45 },
  },
  // Untextured looks of catalog templates (src/scenarios/templates.ts): a colour plus an atmosphere or a look.
  Titan: { ...UNTEXTURED, atmosphere: { color: '#f0a848', strength: 0.8 } },
  SuperEarth: { ...UNTEXTURED, atmosphere: { color: '#a9c4ea', strength: 0.35 } },
  OceanWorld: { ...UNTEXTURED, atmosphere: { color: '#7fb5ff', strength: 0.75 } },
  HotJupiter: { ...UNTEXTURED, gaseous: true, atmosphere: { color: '#7f9cff', strength: 0.55 } },
  IceGiant: { ...UNTEXTURED, gaseous: true, atmosphere: { color: '#a9e8f0', strength: 0.45 } },
  BlackHole: { ...UNTEXTURED, look: 'black-hole' },
  // A spacecraft without a model (scene documents saved before the models existed).
  Spacecraft: { ...UNTEXTURED, look: 'artificial' },
  ISS: { ...UNTEXTURED, look: 'artificial', model: 'iss' },
  TeslaRoadster: { ...UNTEXTURED, look: 'artificial', model: 'roadster' },
  JWST: { ...UNTEXTURED, look: 'artificial', model: 'jwst' },
  Voyager1: { ...UNTEXTURED, look: 'artificial', model: 'voyager' },
  ToolBag: { ...UNTEXTURED, look: 'artificial', model: 'tool-bag' },
};

const DEFAULT_STYLE: BodyStyle = { pole: { raDeg: 0, decDeg: 90 }, primeMeridianDeg: 0, rotationPeriodHours: 24 };

export function styleFor(name: string): BodyStyle {
  // Names come from shared links: `constructor` or `__proto__` must not reach Object.prototype.
  return Object.hasOwn(BODY_STYLES, name) ? BODY_STYLES[name] : DEFAULT_STYLE;
}

/** The style of a body: its `style` key if it has one (created from a template), else its name. */
export function styleOfBody(info: { name: string; style?: string }): BodyStyle {
  return styleFor(info.style ?? info.name);
}
