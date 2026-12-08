import { DAY, YEAR } from '../physics/constants';
import type { ScenarioId } from './types';

/** What the scenario menu shows, without building the scenario. */
export interface CatalogEntry {
  id: ScenarioId;
  /** The scenario's `name`. */
  name: string;
  /** One line for the menu. */
  description: string;
  /** Warp (simulated s per real s, a rung of the UI's ladder) set when the user picks the scenario. */
  defaultWarp: number;
}

export const SCENARIO_CATALOG: readonly CatalogEntry[] = [
  {
    id: 'solar-system', name: 'Solar System (J2000)', defaultWarp: DAY,
    description: 'The Sun, the eight planets and the Moon on 1 January 2000 (JPL Horizons).',
  },
  {
    id: 'earth-moon', name: 'Earth and Moon', defaultWarp: DAY,
    description: 'Just Earth and the Moon, around their common barycentre.',
  },
  {
    id: 'binary-star', name: 'Binary star', defaultWarp: 7 * DAY,
    description: 'Two 0.8 M☉ stars 0.2 AU apart, and a planet that circles both at 1.2 AU.',
  },
  {
    id: 'rogue-planet', name: 'Rogue planet', defaultWarp: YEAR,
    description: 'A 5 M♃ planet falls into the Solar System and passes 2 AU from the Sun, 11 years in.',
  },
  {
    id: 'small-galaxy', name: 'Small galaxy', defaultWarp: 1e7 * YEAR,
    description: '400 star clouds in a disk around a 4·10⁹ M☉ core; the disk turns in about 100 Myr.',
  },
  {
    id: 'legacy-2022', name: 'Legacy (2022)', defaultWarp: DAY,
    description: 'The high-school original: the Sun and eight planets lined up on one axis.',
  },
];

export function catalogEntry(id: ScenarioId): CatalogEntry {
  return SCENARIO_CATALOG.find((e) => e.id === id)!;
}
