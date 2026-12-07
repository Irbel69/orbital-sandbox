import type { Scenario, ScenarioBody } from './types';
import { solarSystemScenario } from './solarSystem';

/** Earth and the Moon alone, from the J2000 split of the Solar System scenario, re-centred on their barycentre. */
export function earthMoonScenario(): Scenario {
  const ss = solarSystemScenario().bodies;
  const pair = ['Earth', 'Moon'].map((name) => ({ ...ss.find((b) => b.name === name)! }));
  const M = pair[0].mass + pair[1].mass;
  const com = (f: 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz') => (pair[0].mass * pair[0][f] + pair[1].mass * pair[1][f]) / M;
  const c = { x: com('x'), y: com('y'), z: com('z'), vx: com('vx'), vy: com('vy'), vz: com('vz') };
  const bodies: ScenarioBody[] = pair.map((b) => ({
    ...b,
    x: b.x - c.x, y: b.y - c.y, z: b.z - c.z,
    vx: b.vx - c.vx, vy: b.vy - c.vy, vz: b.vz - c.vz,
  }));
  return {
    id: 'earth-moon',
    name: 'Earth and Moon',
    dt: 60,
    bodies,
    initialView: { focus: 'Earth', distance: 1.2e9 },
  };
}
