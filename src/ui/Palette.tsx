import type { KeyboardEvent } from 'react';
import { TEMPLATES } from '../scenarios/templates';
import { simStore, useSim } from './store';

const { startPlacement, cancelPlacement } = simStore.getState();

const HINTS = {
  placing: 'click to place · drag to throw · C circular orbit · Esc cancel',
  missed:
    "can't place here: the placement plane (through the focus, parallel to the ecliptic) is not under the pointer · point nearer the focus · Esc cancel",
  aiming: 'drag to set the speed (100 px = circular orbit) · release to throw · C circular orbit · Esc cancel',
} as const;

/** Left/Right/Home/End move between the buttons (each is a Tab stop too). */
function onBarKey(e: KeyboardEvent<HTMLDivElement>) {
  const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
  const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
  let next: number;
  if (e.key === 'ArrowRight') next = Math.min(buttons.length - 1, at + 1);
  else if (e.key === 'ArrowLeft') next = Math.max(0, at - 1);
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = buttons.length - 1;
  else return;
  e.preventDefault();
  buttons[next]?.focus();
}

/**
 * The template palette: one button per template; pressing one starts placing it (pressing the active one
 * cancels). While placing, the hint line says what the pointer and keys do.
 */
export function Palette() {
  const mode = useSim((s) => (s.placement.mode === 'placing' && s.placement.missed ? 'missed' : s.placement.mode));
  const active = useSim((s) => (s.placement.mode === 'idle' ? null : s.placement.template));
  return (
    <>
      <div className="palette panel" role="toolbar" aria-label="New body (N)" onKeyDown={onBarKey}>
        {TEMPLATES.map((t) => (
          <button
            key={t.id} type="button" aria-pressed={active === t.id}
            onClick={() => (active === t.id ? cancelPlacement() : startPlacement(t.id))}
            title={active === t.id ? 'Cancel placing (Esc)' : `Place a new ${t.name.toLowerCase()} near the focus (N cycles)`}
          >
            <span className={`dot${t.star ? ' is-star' : ''}`} style={{ background: t.color }} aria-hidden="true" />
            {t.name}
          </button>
        ))}
      </div>
      {mode !== 'idle' && (
        <div className={`hud-hint placement-hint${mode === 'missed' ? ' is-warning' : ''}`} role="status">
          {HINTS[mode]}
        </div>
      )}
    </>
  );
}
