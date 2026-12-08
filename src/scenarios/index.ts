import { binaryStarScenario } from './binaryStar';
import { earthMoonScenario } from './earthMoon';
import { roguePlanetScenario } from './roguePlanet';
import { smallGalaxyScenario } from './smallGalaxy';
import { solarSystemScenario } from './solarSystem';
import type { Scenario, ScenarioId } from './types';

const SCENARIOS: Record<ScenarioId, () => Scenario> = {
  'solar-system': solarSystemScenario,
  'earth-moon': earthMoonScenario,
  'binary-star': binaryStarScenario,
  'rogue-planet': roguePlanetScenario,
  'small-galaxy': () => smallGalaxyScenario(),
};

export function loadScenario(id: ScenarioId): Scenario {
  return SCENARIOS[id]();
}
