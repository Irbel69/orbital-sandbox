import type { KeyboardEvent } from 'react';
import { formatDate, formatWarp } from './format';
import { simStore, useSim } from './store';
import { isLimited, SLIDER_MAX, SLIDER_MIN, sliderToWarp, warpToSlider } from './warp';

const { setWarp, stepWarp, togglePause } = simStore.getState();

/** Arrow and Page keys on the slider step whole rungs; the 0.001 slider step would barely move. */
const SLIDER_KEYS: Readonly<Record<string, 1 | -1>> = {
  ArrowRight: 1, ArrowUp: 1, PageUp: 1, ArrowLeft: -1, ArrowDown: -1, PageDown: -1,
};

function onSliderKey(e: KeyboardEvent<HTMLInputElement>) {
  const dir = SLIDER_KEYS[e.key];
  if (dir === undefined) return;
  e.preventDefault();
  stepWarp(dir);
}

/** Play/pause, the log warp slider with rung stepping, the warp and achieved readout, the date and focus. */
export function TimeBar() {
  const warp = useSim((s) => s.warp);
  const paused = useSim((s) => s.paused);
  const achieved = useSim((s) => s.achievedWarp);
  const time = useSim((s) => s.time);
  const focusName = useSim((s) => (s.lockedId === null ? '' : (s.bodies.get(s.lockedId)?.name ?? '')));
  const limited = isLimited(warp, achieved, paused);
  const warpText = formatWarp(warp);
  return (
    <div className="panel timebar" role="group" aria-label="Time">
      <button
        type="button" className="timebar-play" onClick={togglePause} aria-pressed={paused} aria-label="Pause"
        title={paused ? 'Resume (space)' : 'Pause (space)'}
      >
        {paused ? '▶' : '❚❚'}
      </button>
      <button type="button" onClick={() => stepWarp(-1)} aria-label="Slower" title="Slower (<)">«</button>
      <input
        type="range" className="timebar-slider" min={SLIDER_MIN} max={SLIDER_MAX} step={0.001}
        value={warpToSlider(warp)} onChange={(e) => setWarp(sliderToWarp(Number(e.target.value)))}
        onKeyDown={onSliderKey} aria-label="Time warp" aria-valuetext={`${warpText}${paused ? ', paused' : ''}`}
        title="Time warp: simulated time per real second"
      />
      <button type="button" onClick={() => stepWarp(1)} aria-label="Faster" title="Faster (>)">»</button>
      <span className={`timebar-warp${paused ? ' is-paused' : ''}`}>{warpText}</span>
      {limited && (
        <span className="hud-warn" title="The simulation cannot keep up with the requested warp">
          achieved {formatWarp(achieved ?? 0)}
        </span>
      )}
      <span className="timebar-sep" aria-hidden="true" />
      <span className="timebar-date">{formatDate(time)}</span>
      {focusName && <span className="timebar-focus">focus: {focusName}</span>}
    </div>
  );
}
