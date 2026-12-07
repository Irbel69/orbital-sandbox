import { solarSystemScenario } from './solarSystem';
import type { Scenario, ScenarioId } from './types';

const SCENARIOS: Record<ScenarioId, () => Scenario> = {
  'solar-system': solarSystemScenario,
};

export function loadScenario(id: ScenarioId): Scenario {
  return SCENARIOS[id]();
}
