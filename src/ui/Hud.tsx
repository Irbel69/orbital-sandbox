import type { ReactNode } from 'react';
import type { TrailFrame } from '../render/SceneView';
import { simStore, useSim } from './store';

const TRAIL_NAMES: Record<TrailFrame, string> = { off: 'off', star: 'star', focus: 'focus' };
const { toggleLabels, cycleTrails, toggleScale, toggleOverlay } = simStore.getState();

/** Title (with the scenario and scene menus), display toggles (each shows its key and state) and the key hint. */
export function Hud({ menus }: { menus?: ReactNode }) {
  const display = useSim((s) => s.display);
  // While placing a body (or right after one was cancelled for the user), the palette's status line is here.
  const placing = useSim((s) => s.placement.mode !== 'idle' || s.placementNotice !== null);
  return (
    <>
      <div className="hud-top">
        <span className="hud-title">ORBITAL SANDBOX · <a href="./legacy/">play the 2022 original</a></span>
        {menus}
      </div>
      <div className="hud-toggles" role="group" aria-label="Display">
        <button type="button" onClick={() => toggleOverlay('grid')} aria-pressed={display.grid} title="Polar grid around the locked body (G)">
          <kbd>G</kbd> Grid
        </button>
        <button
          type="button" onClick={() => toggleOverlay('habitable')} aria-pressed={display.habitable}
          title="Habitable zones around the stars (H)"
        >
          <kbd>H</kbd> Habitable
        </button>
        <button type="button" onClick={() => toggleOverlay('orbits')} aria-pressed={display.orbits} title="Osculating orbits (O)">
          <kbd>O</kbd> Orbits
        </button>
        <button
          type="button" onClick={toggleScale} aria-pressed={display.scale === 'visual'}
          title="Icons: visual scale keeps every body visible; off draws true radii (I)"
        >
          <kbd>I</kbd> Icons
        </button>
        <button type="button" onClick={toggleLabels} aria-pressed={display.labels} title="Show body labels (L)">
          <kbd>L</kbd> Labels
        </button>
        <button
          type="button" onClick={cycleTrails} aria-pressed={display.trails !== 'off'}
          title="Orbit trails: off, around the largest star, or around the focused body (T)"
        >
          <kbd>T</kbd> Trails: {TRAIL_NAMES[display.trails]}
        </button>
      </div>
      {!placing && (
        <div className="hud-hint">
          click select · double-click lock · drag orbit · scroll zoom · WASD RF fly · C land · 1–6 new body ·
          Del delete · Ctrl+Z undo · B rewind · Tab hide UI · F1 help
        </div>
      )}
    </>
  );
}
