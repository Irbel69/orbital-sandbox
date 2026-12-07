import { formatDate, formatWarp } from './format';

export interface HudState {
  time: number;
  warp: number;
  achievedWarp: number;
  paused: boolean;
  focusName: string;
}

interface HudProps {
  state: HudState;
  onSlower: () => void;
  onFaster: () => void;
  onTogglePause: () => void;
}

export function Hud({ state, onSlower, onFaster, onTogglePause }: HudProps) {
  const limited = !state.paused && state.achievedWarp > 0 && state.achievedWarp < state.warp * 0.95;
  return (
    <div className="hud">
      <div className="hud-top">
        ORBITAL SANDBOX · <a href="./legacy/">play the 2022 original</a>
      </div>
      <div className="hud-hint">click a body to fly to it · drag to orbit · scroll to zoom · space pause · , . speed</div>
      <div className="hud-bottom">
        <button type="button" onClick={onSlower} aria-label="Slower">«</button>
        <button type="button" onClick={onTogglePause} aria-label={state.paused ? 'Play' : 'Pause'}>
          {state.paused ? '▶' : '❚❚'}
        </button>
        <button type="button" onClick={onFaster} aria-label="Faster">»</button>
        <span>{formatWarp(state.paused ? 0 : state.warp)}</span>
        {limited && <span className="hud-warn">achieved {formatWarp(state.achievedWarp)}</span>}
        <span>{formatDate(state.time)}</span>
        <span>focus: {state.focusName}</span>
      </div>
    </div>
  );
}
