import type { BodyState } from '../physics/state';
import type { ScenarioId } from '../scenarios/types';

/** Static, per-body data sent once when a scenario loads. */
export interface BodyInfo {
  id: number;
  name: string;
  color: string;
  radius: number;
  star: boolean;
}

/** One instant of the simulation, packed into exactly-sized arrays that can be transferred. */
export interface FrameSnapshot {
  /** Simulated seconds since the scenario epoch. */
  time: number;
  /** Simulated seconds per real second actually achieved. */
  achievedWarp: number;
  count: number;
  ids: Uint32Array;
  kinds: Uint8Array;
  radii: Float64Array;
  /** x0, y0, z0, x1, ... in metres. */
  positions: Float64Array;
}

export type ToWorker =
  | { type: 'load'; scenario: ScenarioId }
  | { type: 'setWarp'; warp: number }
  | { type: 'setPaused'; paused: boolean }
  /** The page is hidden: stop stepping without touching the user's paused setting. */
  | { type: 'setHidden'; hidden: boolean };

export interface LoadedMessage {
  type: 'loaded';
  bodies: BodyInfo[];
  initialFocusId: number;
  initialDistance: number;
}

export type FromWorker =
  | LoadedMessage
  | { type: 'frame'; frame: FrameSnapshot }
  /** Something in the worker threw; the simulation has stopped. */
  | { type: 'error'; message: string };

export function packFrame(s: BodyState, time: number, achievedWarp: number): FrameSnapshot {
  const n = s.count;
  const positions = new Float64Array(3 * n);
  for (let i = 0; i < n; i++) {
    positions[3 * i] = s.x[i];
    positions[3 * i + 1] = s.y[i];
    positions[3 * i + 2] = s.z[i];
  }
  return {
    time,
    achievedWarp,
    count: n,
    ids: s.id.slice(0, n),
    kinds: s.kind.slice(0, n),
    radii: s.radius.slice(0, n),
    positions,
  };
}

export function frameTransferables(f: FrameSnapshot): ArrayBuffer[] {
  return [f.ids.buffer, f.kinds.buffer, f.radii.buffer, f.positions.buffer] as ArrayBuffer[];
}
