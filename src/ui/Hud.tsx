import type { ScaleMode, TrailFrame } from '../render/SceneView';
import { formatDate, formatWarp } from './format';

export interface HudState {
  time: number;
  warp: number;
  achievedWarp: number;
  paused: boolean;
  focusName: string;
  labels: boolean;
  trails: TrailFrame;
  scale: ScaleMode;
}

interface HudProps {
  state: HudState;
  onSlower: () => void;
  onFaster: () => void;
  onTogglePause: () => void;
  onToggleLabels: () => void;
  onCycleTrails: () => void;
  onToggleScale: () => void;
}

const TRAIL_NAMES: Record<TrailFrame, string> = { off: 'off', star: 'Sun', focus: 'focus' };

export function Hud(props: HudProps) {
  const { state, onSlower, onFaster, onTogglePause, onToggleLabels, onCycleTrails, onToggleScale } = props;
  const limited = !state.paused && state.achievedWarp > 0 && state.achievedWarp < state.warp * 0.95;
  return (
    <div className="hud">
      <div className="hud-top">
        ORBITAL SANDBOX · <a href="./legacy/">play the 2022 original</a>
      </div>
      <div className="hud-toggles" role="group" aria-label="Display">
        <button type="button" onClick={onToggleLabels} aria-pressed={state.labels} title="Show body labels (L)">
          Labels
        </button>
        <button
          type="button" onClick={onCycleTrails} aria-pressed={state.trails !== 'off'}
          title="Orbit trails: off, around the Sun, or around the focused body (T)"
        >
          Trails: {TRAIL_NAMES[state.trails]}
        </button>
        <button
          type="button" onClick={onToggleScale} aria-pressed={state.scale === 'real'}
          title="Real scale draws true radii; visual scale keeps every body visible (R)"
        >
          Scale: {state.scale}
        </button>
      </div>
      <div className="hud-hint">
        click a body to fly to it · drag to orbit · scroll to zoom · space pause · &lt; &gt; speed · L labels · T
        trails · R scale
      </div>
      <div className="hud-bottom">
        <button type="button" onClick={onSlower} aria-label="Slower" title="Slower (<)">«</button>
        <button
          type="button" onClick={onTogglePause} aria-label={state.paused ? 'Play' : 'Pause'}
          title={state.paused ? 'Play (space)' : 'Pause (space)'}
        >
          {state.paused ? '▶' : '❚❚'}
        </button>
        <button type="button" onClick={onFaster} aria-label="Faster" title="Faster (>)">»</button>
        <span>{formatWarp(state.paused ? 0 : state.warp)}</span>
        {limited && <span className="hud-warn">achieved {formatWarp(state.achievedWarp)}</span>}
        <span>{formatDate(state.time)}</span>
        <span>focus: {state.focusName}</span>
      </div>
    </div>
  );
}
