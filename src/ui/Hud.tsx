import type { TrailFrame } from '../render/SceneView';
import { simStore, useSim } from './store';

const TRAIL_NAMES: Record<TrailFrame, string> = { off: 'off', star: 'Sun', focus: 'focus' };
const { toggleLabels, cycleTrails, toggleScale } = simStore.getState();

/** Title, display toggles and the key hint. */
export function Hud() {
  const display = useSim((s) => s.display);
  // While placing a body (or right after one was cancelled for the user), the palette's status line is here.
  const placing = useSim((s) => s.placement.mode !== 'idle' || s.placementNotice !== null);
  return (
    <>
      <div className="hud-top">
        ORBITAL SANDBOX · <a href="./legacy/">play the 2022 original</a>
      </div>
      <div className="hud-toggles" role="group" aria-label="Display">
        <button type="button" onClick={toggleLabels} aria-pressed={display.labels} title="Show body labels (L)">
          Labels
        </button>
        <button
          type="button" onClick={cycleTrails} aria-pressed={display.trails !== 'off'}
          title="Orbit trails: off, around the Sun, or around the focused body (T)"
        >
          Trails: {TRAIL_NAMES[display.trails]}
        </button>
        <button
          type="button" onClick={toggleScale} aria-pressed={display.scale === 'real'}
          title="Real scale draws true radii; visual scale keeps every body visible (I)"
        >
          Scale: {display.scale}
        </button>
      </div>
      {!placing && (
        <div className="hud-hint">
          click select · double-click lock · drag orbit · scroll zoom · WASD RF fly · C land · Esc back · space pause ·
          &lt; &gt; speed · N new body · L labels · T trails · I scale
        </div>
      )}
    </>
  );
}
