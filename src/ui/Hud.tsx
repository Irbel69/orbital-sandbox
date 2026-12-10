import type { ReactNode } from 'react';
import type { TrailFrame } from '../render/SceneView';
import { simStore, useSim } from './store';

const TRAIL_NAMES: Record<TrailFrame, string> = { origin: 'origin', parent: 'parent', focus: 'focus', off: 'off' };
const {
  toggleLabels, cycleTrails, toggleScale, toggleOverlay, cycleOrbits, toggleUi, setHelp, requestRotating,
} = simStore.getState();

/**
 * The header: title (with the scenario and scene menus), the edit and view actions (on-screen versions of
 * keyboard shortcuts, for touch screens) and the display toggles (each shows its key and state).
 */
export function Hud({ menus, onUndo, onRedo }: { menus?: ReactNode; onUndo: () => void; onRedo: () => void }) {
  const display = useSim((s) => s.display);
  const rotating = useSim((s) => s.rotating);
  const canRotate = useSim((s) => s.cameraMode === 'locked');
  return (
    <header className="hud-header">
      <div className="hud-top">
        <span className="hud-title">
          ORBITAL SANDBOX · <a href="./legacy/" title="Play the 2022 original school project"><span className="hud-title-long">play the </span>2022 original<span className="hud-title-long"> school project</span></a>
        </span>
        {menus}
      </div>
      <div className="hud-actions" role="group" aria-label="Actions">
        <button type="button" onClick={onUndo} aria-label="Undo" title="Undo (Ctrl+Z)">↶</button>
        <button type="button" onClick={onRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z or Ctrl+Y)">↷</button>
        <button type="button" onClick={() => setHelp(true)} aria-label="Help" title="Controls (F1 or ?)">?</button>
        <button type="button" onClick={toggleUi} aria-label="Hide the interface" title="Hide the interface (Tab)">⤢</button>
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
        <button
          type="button" onClick={cycleOrbits} aria-pressed={display.orbits !== 'off'}
          title="Osculating orbits: of every body, of the selected body with its predicted path, or off (O)"
        >
          <kbd>O</kbd> Orbits: {display.orbits}
        </button>
        <button
          type="button" onClick={toggleScale} aria-pressed={display.scale === 'visual'}
          title="Icons: visual scale keeps every body visible; off draws true radii (I)"
        >
          <kbd>I</kbd> Icons
        </button>
        <button
          type="button" onClick={requestRotating} aria-pressed={rotating} disabled={!canRotate && !rotating}
          title="Rotating frame: the locked camera turns with the locked body's orbit, so its parent stays fixed on screen (K)"
        >
          <kbd>K</kbd> Rotating
        </button>
        <button type="button" onClick={toggleLabels} aria-pressed={display.labels} title="Show body labels (L)">
          <kbd>L</kbd> Labels
        </button>
        <button
          type="button" onClick={cycleTrails} aria-pressed={display.trails !== 'off'}
          title="Orbit trails: in the simulation frame (origin), around each parent, around the locked body (focus), or off (T)"
        >
          <kbd>T</kbd> Trails: {TRAIL_NAMES[display.trails]}
        </button>
      </div>
    </header>
  );
}

/** The keyboard hint above the palette; hidden while placing (the palette's status line is there) and on touch screens. */
export function KeyHint() {
  // While placing a body (or right after one was cancelled for the user), the palette's status line is here.
  const placing = useSim((s) => s.placement.mode !== 'idle' || s.placementNotice !== null);
  if (placing) return null;
  return (
    <div className="hud-hint key-hint">
      click select · click again fly to · drag orbit · scroll zoom · WASD RF fly · C land · 1–6 new body ·
      Del delete · Ctrl+Z undo · B rewind · Tab hide UI · F1 help
    </div>
  );
}

/** Shown only while the interface is hidden: brings it back (the same as Tab). */
export function ShowUiButton() {
  const hidden = useSim((s) => s.uiHidden);
  if (!hidden) return null;
  return (
    <button type="button" className="show-ui" onClick={toggleUi} aria-label="Show the interface" title="Show the interface (Tab)">
      ⤢
    </button>
  );
}
