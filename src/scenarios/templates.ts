import { G } from '../physics/constants';
import { GM_SUN, R_SUN } from '../physics/ephemeris';
import { blackbodyColor } from './starColor';

/** Every template id, in catalog order (grouped by category). */
export const TEMPLATE_IDS = [
  // Stars and stellar remnants
  'red-dwarf', 'orange-dwarf', 'sun-like', 'f-star', 'a-star', 'b-star', 'red-giant', 'red-supergiant',
  'white-dwarf', 'neutron-star', 'black-hole', 'supermassive-black-hole',
  // Planets
  'rocky-planet', 'super-earth', 'ocean-world', 'gas-giant', 'hot-jupiter', 'ice-giant',
  'mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune',
  // Dwarf planets and moons
  'moon', 'io', 'europa', 'ganymede', 'titan', 'pluto', 'ceres',
  // Small bodies
  'asteroid', 'small-asteroid', 'comet',
  // Spacecraft and oddities
  'tesla-roadster', 'iss', 'jwst', 'voyager-1', 'tool-bag',
] as const;

export type TemplateId = (typeof TEMPLATE_IDS)[number];

export const TEMPLATE_CATEGORIES = ['stars', 'planets', 'moons', 'small', 'spacecraft'] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

/** A kind of body the user can create. */
export interface BodyTemplate {
  id: TemplateId;
  /** Display name; new bodies are named "<name> <n>" (see nextName). */
  name: string;
  category: TemplateCategory;
  /** One line for the catalog. */
  description: string;
  /** kg */
  mass: number;
  /** m */
  radius: number;
  /** CSS colour (#rrggbb), used for the palette dot and until (or instead of) a texture. */
  color: string;
  /** Emits light and is drawn unlit. */
  star?: boolean;
  /** Key into BODY_STYLES for the texture, pole, spin and look; none for a plain coloured sphere. */
  style?: string;
}

const M_SUN = GM_SUN / G;
/** IAU 2015 nominal equatorial Jupiter radius (the unit of exoplanet radii) and Jupiter's mass (DE440 GM). */
const R_JUP_EQ = 7.1492e7;
const M_JUP = 1.26686534e17 / G;
const M_EARTH = 3.986004418e14 / G;
const R_EARTH = 6.371e6;
const C = 299_792_458;
/** The Schwarzschild radius 2GM/c² of a mass, in m. */
const schwarzschild = (mass: number) => (2 * G * mass) / C ** 2;

type Data = Omit<BodyTemplate, 'id'>;

/** A star: its colour is that of a black body at `kelvin`. */
const star = (name: string, description: string, mSun: number, rSun: number, kelvin: number, style?: string): Data => ({
  name, category: 'stars', description, mass: mSun * M_SUN, radius: rSun * R_SUN, color: blackbodyColor(kelvin), star: true,
  ...(style ? { style } : {}),
});

/** A body from its GM (m³/s²) and mean radius (m). */
const fromGM = (category: TemplateCategory, name: string, description: string, gm: number, radius: number, color: string, style?: string): Data => ({
  name, category, description, mass: gm / G, radius, color, ...(style ? { style } : {}),
});

const craft = (name: string, description: string, mass: number, radius: number, color: string, style: string): Data => ({
  name, category: 'spacecraft', description, mass, radius, color, style,
});

/*
 * Sources. Stars: the IAU 2015 nominal Sun (Resolution B3, 5,772 K); ε Eridani (Baines & Armstrong 2012,
 * Gonzalez et al. 2010); Procyon A (Bond et al. 2015, Kervella et al. 2004); Sirius A and B (Bond et al. 2017,
 * Kervella et al. 2003, Barstow et al. 2005); η UMa / Alkaid (Zorec & Royer 2012); Aldebaran (Stock et al.
 * 2018, Richichi & Roccatagliata 2005); Betelgeuse (Joyce et al. 2020: 16.5–19 M☉, 764 R☉); a canonical
 * 1.4 M☉ neutron star of 12 km (NICER, Riley et al. 2019, Miller et al. 2019); Sagittarius A* (GRAVITY
 * Collaboration 2022, 4.297 × 10⁶ M☉). A black hole's radius is its Schwarzschild radius (event horizon).
 * Planets: GM of the planet alone (JPL SSD, DE440) and mean radius; HD 189733 b (Torres et al. 2008); the
 * ocean world is a 50 % water planet on the mass–radius curves of Zeng et al. 2019. Moons and dwarf planets:
 * JPL SSD planetary satellite parameters (GM, mean radius); Pluto (Brozović et al. 2015, Nimmo et al. 2017);
 * Ceres and Vesta (Dawn: Konopliv et al. 2018, 2014; Russell et al. 2012); Bennu (OSIRIS-REx: Scheeres et al.
 * 2019, Barnouin et al. 2019); Halley (Giotto/Vega: Sagdeev et al. 1988, 15 × 8 × 8 km).
 * Spacecraft: NASA fact sheets (ISS 419,725 kg and 109 m across; JWST 6,161 kg, sunshield 21 × 14 m;
 * Voyager 1 722 kg, 3.7 m dish); the Roadster's ~1,350 kg and ~4 m length (Tesla); the tool bag lost on
 * STS-126 (2008), ~13.6 kg. The radius of a spacecraft is the bounding radius of its 3D model
 * (src/render/spacecraftModels.ts, built at these dimensions), so 'real' scale draws it at its true size.
 *
 * The rocky planet, super-Earth and other generic planets have no texture: a texture replaces the colour,
 * and Earth's or Mars's would make them copies of those planets. The copies of the Solar System planets do
 * use their namesake's texture (and Saturn's rings).
 */
const DATA: Record<TemplateId, Data> = {
  'red-dwarf': star('Red dwarf', 'M dwarf, 3,100 K: the most common kind of star', 0.2, 0.2, 3100),
  'orange-dwarf': star('Orange dwarf', 'K dwarf like ε Eridani, 5,080 K', 0.82, 0.735, 5084),
  'sun-like': star('Sun-like star', 'G dwarf, a copy of the Sun, 5,772 K', 1, 1, 5772, 'Sun'),
  'f-star': star('F-type star', 'White, like Procyon A, 6,530 K', 1.478, 2.048, 6530),
  'a-star': star('A-type star', 'Blue-white, like Sirius A, 9,940 K', 2.063, 1.711, 9940),
  'b-star': star('B-type star', 'Hot and blue, like Alkaid, 15,500 K', 6.1, 3.4, 15540),
  'red-giant': star('Red giant', 'Swollen old star like Aldebaran, 44 R☉', 1.16, 44.13, 3900),
  'red-supergiant': star('Red supergiant', 'Like Betelgeuse: 764 R☉, past Jupiter’s orbit', 18, 764, 3600),
  'white-dwarf': star('White dwarf', 'Earth-sized ember of a star, like Sirius B', 1.018, 0.0081, 25000),
  'neutron-star': star('Neutron star', '1.4 M☉ in a ball 24 km across', 1.4, 12e3 / R_SUN, 1e6),
  'black-hole': {
    name: 'Black hole', category: 'stars', description: 'Stellar black hole, 10 M☉; drawn at its event horizon',
    mass: 10 * M_SUN, radius: schwarzschild(10 * M_SUN), color: '#ffa860', style: 'BlackHole',
  },
  'supermassive-black-hole': {
    name: 'Supermassive black hole', category: 'stars', description: 'Like Sagittarius A*: 4.3 million M☉',
    mass: 4.297e6 * M_SUN, radius: schwarzschild(4.297e6 * M_SUN), color: '#ffc488', style: 'BlackHole',
  },

  'rocky-planet': fromGM('planets', 'Rocky planet', 'Earth’s mass and size, bare rock', 3.986004418e14, R_EARTH, '#b07a52'),
  'super-earth': {
    name: 'Super-Earth', category: 'planets', description: '6 M⊕, 1.7 R⊕: twice Earth’s surface gravity',
    mass: 6 * M_EARTH, radius: 1.7 * R_EARTH, color: '#8c7a68', style: 'SuperEarth',
  },
  'ocean-world': {
    name: 'Ocean world', category: 'planets', description: 'Half water by mass: 2 M⊕, 1.5 R⊕',
    mass: 2 * M_EARTH, radius: 1.5 * R_EARTH, color: '#2f6fb5', style: 'OceanWorld',
  },
  'gas-giant': fromGM('planets', 'Gas giant', 'Jupiter’s mass and size', 1.26686534e17, 6.9911e7, '#d8b48a', 'Jupiter'),
  'hot-jupiter': {
    name: 'Hot Jupiter', category: 'planets', description: 'Like HD 189733 b: a deep-blue, scorched gas giant',
    mass: 1.144 * M_JUP, radius: 1.138 * R_JUP_EQ, color: '#2f4f8f', style: 'HotJupiter',
  },
  'ice-giant': {
    name: 'Ice giant', category: 'planets', description: '15 M⊕, 3.9 R⊕: between Uranus and Neptune',
    mass: 15 * M_EARTH, radius: 3.9 * R_EARTH, color: '#7fb8c9', style: 'IceGiant',
  },
  mercury: fromGM('planets', 'Mercury', 'A copy of Mercury', 2.2031868551e13, 2.4397e6, '#9e9e9e', 'Mercury'),
  venus: fromGM('planets', 'Venus', 'A copy of Venus', 3.24858592e14, 6.0518e6, '#e8cda2', 'Venus'),
  earth: fromGM('planets', 'Earth', 'A copy of Earth, clouds and city lights included', 3.986004418e14, R_EARTH, '#3f7fd6', 'Earth'),
  mars: fromGM('planets', 'Mars', 'A copy of Mars', 4.282837362e13, 3.3895e6, '#c1440e', 'Mars'),
  jupiter: fromGM('planets', 'Jupiter', 'A copy of Jupiter', 1.26686534e17, 6.9911e7, '#d8b48a', 'Jupiter'),
  saturn: fromGM('planets', 'Saturn', 'A copy of Saturn, rings included', 3.7931187e16, 5.8232e7, '#e3cf9b', 'Saturn'),
  uranus: fromGM('planets', 'Uranus', 'A copy of Uranus', 5.793939e15, 2.5362e7, '#9fd8e0', 'Uranus'),
  neptune: fromGM('planets', 'Neptune', 'A copy of Neptune', 6.836529e15, 2.4622e7, '#4466dd', 'Neptune'),

  moon: fromGM('moons', 'Moon', 'A copy of Earth’s Moon', 4.9028000661e12, 1.7374e6, '#bfbfbf', 'Moon'),
  io: fromGM('moons', 'Io', 'Jupiter’s volcanic moon', 5.959916e12, 1.8216e6, '#e3cf5a'),
  europa: fromGM('moons', 'Europa', 'Ice shell over a hidden ocean', 3.202739e12, 1.5608e6, '#d6c7ad'),
  ganymede: fromGM('moons', 'Ganymede', 'The largest moon, bigger than Mercury', 9.887834e12, 2.6312e6, '#9b8f84'),
  titan: fromGM('moons', 'Titan', 'Saturn’s moon with a thick orange haze', 8.9781382e12, 2.57473e6, '#d9a24e', 'Titan'),
  pluto: fromGM('moons', 'Pluto', 'Dwarf planet of the Kuiper belt', 8.696e11, 1.1883e6, '#c9a07a'),
  ceres: fromGM('moons', 'Ceres', 'Dwarf planet, the largest in the asteroid belt', 6.26284e10, 4.697e5, '#8a8580'),

  asteroid: fromGM('small', 'Asteroid', 'Vesta-sized, 525 km across', 1.7288245e10, 2.627e5, '#8a8580'),
  'small-asteroid': fromGM('small', 'Small asteroid', 'Bennu-like rubble pile, 490 m across', 4.892, 245, '#5c5752'),
  // Volume-equivalent radius of a 15 × 8 × 8 km ellipsoid: (7.5 · 4 · 4)^(1/3) km.
  comet: {
    name: 'Comet', category: 'small', description: 'Halley-like nucleus, 15 × 8 km (no tail)',
    mass: 2.2e14, radius: Math.cbrt(7.5 * 4 * 4) * 1e3, color: '#7a7570',
  },

  'tesla-roadster': craft('Tesla Roadster', 'Launched on Falcon Heavy in 2018, Starman at the wheel', 1350, 2.19, '#c8102e', 'TeslaRoadster'),
  iss: craft('ISS', 'International Space Station, 420 t, 109 m across', 419_725, 65.7, '#d9d4c7', 'ISS'),
  jwst: craft('JWST', 'James Webb Space Telescope, sunshield 21 × 14 m', 6161, 11.1, '#e8c36a', 'JWST'),
  'voyager-1': craft('Voyager 1', 'The farthest probe, launched in 1977', 722, 8.6, '#bfc4c9', 'Voyager1'),
  'tool-bag': craft('Tool bag', 'Lost on a spacewalk in 2008; seen from the ground', 13.6, 0.28, '#e6e6e0', 'ToolBag'),
};

/** Every template, in catalog order. */
export const TEMPLATES: readonly BodyTemplate[] = TEMPLATE_IDS.map((id) => ({ id, ...DATA[id] }));

const BY_ID: ReadonlyMap<string, BodyTemplate> = new Map(TEMPLATES.map((t) => [t.id, t]));

export function templateById(id: string): BodyTemplate | undefined {
  return BY_ID.get(id);
}

export function isTemplateId(id: unknown): id is TemplateId {
  return typeof id === 'string' && BY_ID.has(id);
}

/**
 * Whether placing this template balances momentum by default: stars and stellar remnants (black holes,
 * neutron stars, white dwarfs), heavy enough to set the rest of the system drifting.
 */
export function balancesByDefault(t: BodyTemplate): boolean {
  return t.category === 'stars';
}

/**
 * A unique name for a new body: "<base> <n>", with n one more than the highest n already used by a
 * name of exactly that form (so "Rocky planet 1", then "Rocky planet 2"). Gaps are not filled.
 */
export function nextName(base: string, existing: Iterable<string>): string {
  const prefix = `${base} `;
  let highest = 0;
  for (const name of existing) {
    if (!name.startsWith(prefix)) continue;
    const rest = name.slice(prefix.length);
    if (/^\d+$/.test(rest)) highest = Math.max(highest, Number(rest));
  }
  return `${base} ${highest + 1}`;
}
