import type { BodyInit } from '../physics/state';

export type ScenarioId = 'solar-system' | 'earth-moon' | 'binary-star' | 'rogue-planet';

export interface ScenarioBody extends BodyInit {
  name: string;
  /** CSS colour used until textures arrive (M3). */
  color: string;
  /** Emits light and is drawn unlit. */
  star?: boolean;
}

export interface Scenario {
  id: ScenarioId;
  name: string;
  /** Fixed integration step (s). */
  dt: number;
  softening?: number;
  /** Simulated time at load (s since J2000); defaults to 0. */
  startTime?: number;
  bodies: ScenarioBody[];
  initialView: { focus: string; distance: number };
}
