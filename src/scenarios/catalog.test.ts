import { describe, expect, it } from 'vitest';
import { WARP_STEPS } from '../ui/format';
import { SCENARIO_CATALOG, catalogEntry } from './catalog';
import { loadScenario } from './index';
import { SCENARIO_IDS } from './types';

describe('scenario catalog', () => {
  it('lists every scenario once, in order, with its name, a description and a warp on the ladder', () => {
    expect(SCENARIO_CATALOG.map((e) => e.id)).toEqual([...SCENARIO_IDS]);
    for (const e of SCENARIO_CATALOG) {
      expect(e.name).toBe(loadScenario(e.id).name);
      expect(e.description.length).toBeGreaterThan(10);
      expect(WARP_STEPS).toContain(e.defaultWarp);
      expect(catalogEntry(e.id)).toBe(e);
    }
  });

  it('runs the galaxy at 10 Myr/s and the rogue planet at 1 yr/s', () => {
    expect(catalogEntry('small-galaxy').defaultWarp).toBe(1e7 * 365.25 * 86_400);
    expect(catalogEntry('rogue-planet').defaultWarp).toBe(365.25 * 86_400);
    expect(catalogEntry('solar-system').defaultWarp).toBe(86_400);
  });
});
