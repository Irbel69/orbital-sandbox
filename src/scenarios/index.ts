import { binaryStarScenario } from './binaryStar';
import { earthMoonScenario } from './earthMoon';
import { roguePlanetScenario } from './roguePlanet';
import { solarSystemScenario } from './solarSystem';
import type { Scenario, ScenarioId } from './types';

const SCENARIOS: Record<ScenarioId, () => Scenario> = {
  'solar-system': solarSystemScenario,
  'earth-moon': earthMoonScenario,
  'binary-star': binaryStarScenario,
  'rogue-planet': roguePlanetScenario,
};

export function loadScenario(id: ScenarioId): Scenario {
  return SCENARIOS[id]();
}
