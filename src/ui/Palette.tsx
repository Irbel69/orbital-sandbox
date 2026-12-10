import { useEffect, useState, type KeyboardEvent } from 'react';
import { TEMPLATES } from '../scenarios/templates';
import { simStore, useSim } from './store';

const { toggleTemplate, setPlacementNotice, cancelPlacement, toggleBalance } = simStore.getState();

const HINTS = {
  placing: 'click to place · drag to throw · C circular orbit · M balance momentum · Esc cancel',
  missed:
    "can't place here: the placement plane (through the focus, parallel to the ecliptic) is not under the pointer · point nearer the focus · Esc cancel",
  aiming: 'drag to set the speed (100 px = circular orbit) · release to throw · C circular orbit · M balance momentum · Esc cancel',
} as const;
/** A notice (placement cancelled for the user) stays this long (ms). */
const NOTICE_MS = 5000;

/**
 * The template palette: one button per template, with its hotkey (1–8); pressing one starts placing it
 * (pressing the active one cancels). A toolbar with a roving tab stop: Tab reaches it once, Left/Right/Home/End move between the
 * buttons. The status line below says what the pointer and keys do while placing, or why a placement ended.
 */
export function Palette({ onCircular }: { onCircular: () => void }) {
  const mode = useSim((s) => (s.placement.mode === 'placing' && s.placement.missed ? 'missed' : s.placement.mode));
  const active = useSim((s) => (s.placement.mode === 'idle' ? null : s.placement.template));
  const notice = useSim((s) => s.placementNotice);
  const balance = useSim((s) => s.balance);
  // The button that holds the toolbar's single tab stop: the active template, else the last one focused.
  const [rover, setRover] = useState(0);
  const activeIndex = TEMPLATES.findIndex((t) => t.id === active);
  const tabStop = activeIndex >= 0 ? activeIndex : rover;

  useEffect(() => {
    if (notice === null) return;
    const timer = setTimeout(() => setPlacementNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const onBarKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    let next: number;
    if (e.key === 'ArrowRight') next = (at + 1) % buttons.length;
    else if (e.key === 'ArrowLeft') next = (at - 1 + buttons.length) % buttons.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = buttons.length - 1;
    else return;
    e.preventDefault();
    setRover(next);
    buttons[next]?.focus();
  };

  const status = mode !== 'idle' ? HINTS[mode] : (notice ?? '');
  return (
    <>
      {/* Always mounted, so screen readers announce changes; empty (and taking no space) when idle. */}
      <div
        className={`hud-hint placement-hint${mode === 'missed' || (mode === 'idle' && notice) ? ' is-warning' : ''}`}
        role="status"
      >
        {status}
      </div>
      {mode !== 'idle' && (
        // The keys' on-screen twins, for touch screens.
        <div className="placement-actions" role="group" aria-label="Placing">
          <button type="button" onClick={onCircular} title="Place it now on a circular orbit (C)">Circular orbit</button>
          <button
            type="button" onClick={toggleBalance} aria-pressed={balance}
            title="Balance momentum: the rest of the system gets the opposite momentum, so nothing drifts (M; on by default for stars)"
          >
            Balance momentum: {balance ? 'on' : 'off'}
          </button>
          <button type="button" onClick={cancelPlacement} title="Cancel (Esc)">Cancel</button>
        </div>
      )}
      <div
        className="palette panel" role="toolbar" aria-label="New body" onKeyDown={onBarKey}
      >
        {TEMPLATES.map((t, i) => (
          <button
            key={t.id} type="button" aria-pressed={active === t.id} tabIndex={i === tabStop ? 0 : -1}
            onFocus={() => setRover(i)}
            onClick={() => toggleTemplate(t.id)} aria-keyshortcuts={String(i + 1)}
            title={active === t.id ? `Cancel placing (Esc or ${i + 1})` : `Place a new ${t.name.toLowerCase()} near the focus (${i + 1})`}
          >
            <kbd>{i + 1}</kbd>
            <span className={`dot${t.star ? ' is-star' : ''}`} style={{ background: t.color }} aria-hidden="true" />
            {t.name}
          </button>
        ))}
      </div>
    </>
  );
}
