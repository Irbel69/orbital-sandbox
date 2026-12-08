import type { BodyInit } from '../physics/state';

/** Every scenario id, at run time (for validating documents). */
export const SCENARIO_IDS = [
  'solar-system', 'earth-moon', 'binary-star', 'rogue-planet', 'small-galaxy', 'legacy-2022',
] as const;

export type ScenarioId = (typeof SCENARIO_IDS)[number];

export interface ScenarioBody extends BodyInit {
  name: string;
  /** CSS colour used until textures arrive (M3). */
  color: string;
  /** Emits light and is drawn unlit. */
  star?: boolean;
  /** Key into BODY_STYLES (texture, pole, spin); defaults to the name. */
  style?: string;
  /** Render hint: drawn as a point sprite (no label, trail or tree row); the physics is unchanged. */
  point?: boolean;
}

export interface Scenario {
  id: ScenarioId;
  name: string;
  /** Fixed integration step (s). */
  dt: number;
  softening?: number;
  /** Merge bodies on contact (default true). */
  collisions?: boolean;
  /** Simulated time at load (s since J2000); defaults to 0. */
  startTime?: number;
  bodies: ScenarioBody[];
  initialView: { focus: string; distance: number };
}
