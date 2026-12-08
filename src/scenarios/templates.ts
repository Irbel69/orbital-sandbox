import { G } from '../physics/constants';
import { GM_SUN, R_SUN } from '../physics/ephemeris';

export type TemplateId = 'asteroid' | 'moon' | 'rocky-planet' | 'gas-giant' | 'red-dwarf' | 'sun-like';

/** A kind of body the user can create. */
export interface BodyTemplate {
  id: TemplateId;
  /** Display name; new bodies are named "<name> <n>" (see nextName). */
  name: string;
  /** kg */
  mass: number;
  /** m */
  radius: number;
  /** CSS colour, used for the palette dot and until (or instead of) a texture. */
  color: string;
  /** Emits light and is drawn unlit. */
  star?: boolean;
  /** Key into BODY_STYLES for the texture, pole and spin; none for an untextured body. */
  style?: string;
}

const M_SUN = GM_SUN / G;

/**
 * The palette, in display order. Masses and radii: Ceres (Dawn), the Moon, Earth and Jupiter (GM from
 * JPL DE440, mean radii), and the IAU nominal Sun.
 *
 * The rocky planet has no texture, only a colour: Earth's texture would make it look like a second
 * Earth, and Mars's (or Mercury's) would make it a copy of that planet, because a texture replaces the
 * colour. The Moon, the gas giant and the Sun-like star do reuse their namesake's texture.
 */
export const TEMPLATES: readonly BodyTemplate[] = [
  { id: 'asteroid', name: 'Asteroid', mass: 9.4e20, radius: 4.7e5, color: '#8a8580' },
  { id: 'moon', name: 'Moon', mass: 4.9028000661e12 / G, radius: 1.7374e6, color: '#bfbfbf', style: 'Moon' },
  { id: 'rocky-planet', name: 'Rocky planet', mass: 3.986004418e14 / G, radius: 6.371e6, color: '#b07a52' },
  { id: 'gas-giant', name: 'Gas giant', mass: 1.26686534e17 / G, radius: 6.9911e7, color: '#d8b48a', style: 'Jupiter' },
  { id: 'red-dwarf', name: 'Red dwarf', mass: 0.2 * M_SUN, radius: 0.2 * R_SUN, color: '#ff6b4a', star: true },
  { id: 'sun-like', name: 'Sun-like star', mass: M_SUN, radius: R_SUN, color: '#ffd27a', star: true, style: 'Sun' },
];

export function templateById(id: string): BodyTemplate | undefined {
  return TEMPLATES.find((t) => t.id === id);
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
