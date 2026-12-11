import { useEffect, useState, type KeyboardEvent } from 'react';
import { templateById, type BodyTemplate } from '../scenarios/templates';
import { BodyDot } from './BodyDot';
import { PlusIcon } from './icons';
import { forecastLabel, isClickAim, PX_PER_CIRCULAR } from './placement';
import { simStore, useSim, type SimState } from './store';

const { toggleTemplate, setPlacementNotice, cancelPlacement, toggleBalance, setCatalog } = simStore.getState();

const HINTS = {
  placing: 'click: circular orbit · drag: throw (100 px = circular speed) · M balance momentum · Esc cancel',
  missed:
    "can't place here: the placement plane (through the focus, parallel to the ecliptic) is not under the pointer · point nearer the focus · Esc cancel",
  aiming: 'release to place · 100 px = circular speed · M balance momentum · Esc cancel',
} as const;

/** The aim in a few words: the throw's speed in circular speeds (or a click's circular orbit) and its outcome. */
export function aimStatus(s: SimState): string | null {
  const p = s.placement;
  if (p.mode !== 'aiming') return null;
  const speed = isClickAim(p) ? 'circular orbit' : `${(p.dragPx / PX_PER_CIRCULAR).toFixed(2)}× circular speed`;
  const outcome = forecastLabel(s.aimForecast, (id) => s.bodies.get(id)?.name);
  return outcome ? `${speed} → ${outcome}` : speed;
}
/** A notice (placement cancelled for the user) stays this long (ms). */
const NOTICE_MS = 5000;

/** Clears a placement notice after NOTICE_MS (whichever bar shows it: the palette, or the phone's pill). */
export function usePlacementNoticeTimeout(notice: string | null): void {
  useEffect(() => {
    if (notice === null) return;
    const timer = setTimeout(() => setPlacementNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);
}

/**
 * The template palette: the quick bar (up to 8 pinned templates, hotkeys 1–8; pressing one starts placing it,
 * pressing the active one cancels), then the Add button (N) that opens the catalog of every template. A toolbar with a roving tab stop: Tab reaches it once, Left/Right/Home/End move between the
 * buttons. The status line below says what the pointer and keys do while placing, or why a placement ended.
 */
export function Palette({ onCircular }: { onCircular: () => void }) {
  const mode = useSim((s) => (s.placement.mode === 'placing' && s.placement.missed ? 'missed' : s.placement.mode));
  const active = useSim((s) => (s.placement.mode === 'idle' ? null : s.placement.template));
  const notice = useSim((s) => s.placementNotice);
  const aim = useSim(aimStatus);
  const balance = useSim((s) => s.balance);
  const quickBar = useSim((s) => s.quickBar);
  const catalogOpen = useSim((s) => s.catalogOpen);
  const pinned = quickBar.map(templateById).filter((t): t is BodyTemplate => t !== undefined);
  // The button that holds the toolbar's single tab stop: the active template, else the last one focused.
  const [rover, setRover] = useState(0);
  const activeIndex = pinned.findIndex((t) => t.id === active);
  const tabStop = activeIndex >= 0 ? activeIndex : Math.min(rover, pinned.length);

  usePlacementNoticeTimeout(notice);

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

  const status = mode === 'aiming' && aim ? `${aim} · ${HINTS.aiming}` : mode !== 'idle' ? HINTS[mode] : (notice ?? '');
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
            title="Balance momentum: the rest of the system gets the opposite momentum, so nothing drifts (M; on by default for stars and black holes)"
          >
            Balance momentum: {balance ? 'on' : 'off'}
          </button>
          <button type="button" onClick={cancelPlacement} title="Cancel (Esc)">Cancel</button>
        </div>
      )}
      <div
        className="palette panel" role="toolbar" aria-label="New body" onKeyDown={onBarKey}
      >
        {pinned.map((t, i) => (
          <button
            key={t.id} type="button" aria-pressed={active === t.id} tabIndex={i === tabStop ? 0 : -1}
            onFocus={() => setRover(i)}
            onClick={() => toggleTemplate(t.id)} aria-keyshortcuts={String(i + 1)}
            title={active === t.id ? `Cancel placing (Esc or ${i + 1})` : `Place a new ${t.name} near the focus (${i + 1})`}
          >
            <kbd>{i + 1}</kbd>
            <BodyDot color={t.color} star={t.star} style={t.style} />
            <span className="palette-name">{t.name}</span>
          </button>
        ))}
        <button
          type="button" className="palette-add" aria-expanded={catalogOpen} aria-haspopup="dialog"
          aria-controls="catalog" aria-keyshortcuts="N" tabIndex={pinned.length === tabStop ? 0 : -1}
          onFocus={() => setRover(pinned.length)} onClick={() => setCatalog(!catalogOpen)}
          title="Every kind of body: stars, planets, moons, small bodies, spacecraft (N)"
        >
          <kbd>N</kbd>
          <PlusIcon />
          Add body
        </button>
      </div>
    </>
  );
}
