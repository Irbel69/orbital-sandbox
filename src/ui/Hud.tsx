import type { ReactNode } from 'react';
import type { TrailFrame } from '../render/SceneView';
import { ExpandIcon, HelpIcon, RedoIcon, UndoIcon } from './icons';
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
  const switches = useDisplaySwitches();
  return (
    <header className="hud-header">
      <div className="hud-top">
        <span className="hud-title">
          <span className="wordmark">Orbital Sandbox</span>
          <a href="./legacy/" title="Play the 2022 original school project"><span className="hud-title-long">play the </span>2022<span className="hud-title-mid"> original</span><span className="hud-title-long"> school project</span></a>
        </span>
        {menus}
      </div>
      <div className="hud-actions" role="group" aria-label="Actions">
        <button type="button" onClick={onUndo} aria-label="Undo" title="Undo (Ctrl+Z)"><UndoIcon /></button>
        <button type="button" onClick={onRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z or Ctrl+Y)"><RedoIcon /></button>
        <button type="button" onClick={() => setHelp(true)} aria-label="Help" title="Controls (F1 or ?)"><HelpIcon /></button>
        <button type="button" onClick={toggleUi} aria-label="Hide the interface" title="Hide the interface (Tab)"><ExpandIcon /></button>
      </div>
      <div className="hud-toggles" role="group" aria-label="Display">
        {switches.map((s) => <Switch key={s.k} {...s} />)}
      </div>
    </header>
  );
}

/** One display toggle: its key, name, state, value (cycling toggles), action, tooltip and a short line for the phone. */
export interface DisplaySwitch {
  k: string;
  label: string;
  value?: string;
  on: boolean;
  onClick: () => void;
  title: string;
  /** What it shows, in a few words (the phone's View sheet). */
  hint: string;
  disabled?: boolean;
}

/** The display toggles, in their order: the header's switch bank and the phone's View sheet. */
export function useDisplaySwitches(): DisplaySwitch[] {
  const display = useSim((s) => s.display);
  const rotating = useSim((s) => s.rotating);
  const canRotate = useSim((s) => s.cameraMode === 'locked');
  return [
    {
      k: 'G', label: 'Grid', on: display.grid, onClick: () => toggleOverlay('grid'), title: 'Polar grid around the locked body (G)',
      hint: 'Polar grid around the focus',
    },
    {
      k: 'H', label: 'Habitable', on: display.habitable, onClick: () => toggleOverlay('habitable'),
      title: 'Habitable zones around the stars (H)', hint: 'Liquid-water zones of stars',
    },
    {
      k: 'O', label: 'Orbits', value: display.orbits, on: display.orbits !== 'off', onClick: cycleOrbits,
      title: 'Osculating orbits: of every body, of the selected body with its predicted path, or off (O)',
      hint: 'All, selected (with its path), off',
    },
    {
      k: 'I', label: 'Icons', on: display.scale === 'visual', onClick: toggleScale,
      title: 'Icons: visual scale keeps every body visible; off draws true radii (I)', hint: 'Off: draw true radii',
    },
    {
      k: 'K', label: 'Rotating', on: rotating, onClick: requestRotating, disabled: !canRotate && !rotating,
      title: "Rotating frame: the locked camera turns with the locked body's orbit, so its parent stays fixed on screen (K)",
      hint: canRotate || rotating ? 'Camera turns with the orbit' : 'Lock the camera on a body first',
    },
    { k: 'L', label: 'Labels', on: display.labels, onClick: toggleLabels, title: 'Show body labels (L)', hint: 'Body names' },
    {
      k: 'T', label: 'Trails', value: TRAIL_NAMES[display.trails], on: display.trails !== 'off', onClick: cycleTrails,
      title: 'Orbit trails: in the simulation frame (origin), around each parent, around the locked body (focus), or off (T)',
      hint: 'Origin, parent, focus, off',
    },
  ];
}

/** A display toggle drawn as a hardware switch: an indicator lamp, its name, its value (cycling toggles) and key. */
function Switch({ k, label, value, on, onClick, title, disabled }: DisplaySwitch) {
  return (
    <button
      type="button" className="switch" onClick={onClick} aria-pressed={on} disabled={disabled} title={title}
      aria-keyshortcuts={k}
    >
      <span className="led" aria-hidden="true" />
      {label}
      {value !== undefined && <span className="switch-value">{value}</span>}
      <kbd aria-hidden="true">{k}</kbd>
    </button>
  );
}

/**
 * The key hint's entries: keys, what they do, and a priority. So that the hint keeps one line, priority 3
 * goes below 1100 px and priority 2 below 900 px (layout.css; F1 lists them all).
 */
const KEY_HINTS: readonly [string, string, 1 | 2 | 3][] = [
  ['Click', 'select', 1], ['Click again', 'fly to', 2], ['Drag', 'orbit', 1], ['Scroll', 'zoom', 3], ['WASD RF', 'fly', 2],
  ['C', 'land', 1], ['1–8', 'new body', 1], ['N', 'catalog', 2], ['Del', 'delete', 1], ['Ctrl+Z', 'undo', 1], ['B', 'rewind', 3],
  ['Tab', 'hide UI', 3], ['F1', 'help', 1],
];

/** The keyboard hint above the palette; hidden while placing (the palette's status line is there) and on touch screens. */
export function KeyHint() {
  // While placing a body (or right after one was cancelled for the user), the palette's status line is here.
  const placing = useSim((s) => s.placement.mode !== 'idle' || s.placementNotice !== null);
  if (placing) return null;
  return (
    <div className="hud-hint key-hint">
      {KEY_HINTS.map(([keys, action, priority]) => (
        <span key={keys} className={priority > 1 ? `hint-p${priority}` : undefined}><kbd>{keys}</kbd>{action}</span>
      ))}
    </div>
  );
}

/** Shown only while the interface is hidden: brings it back (the same as Tab). */
export function ShowUiButton() {
  const hidden = useSim((s) => s.uiHidden);
  if (!hidden) return null;
  return (
    <button type="button" className="show-ui" onClick={toggleUi} aria-label="Show the interface" title="Show the interface (Tab)">
      <ExpandIcon />
    </button>
  );
}
