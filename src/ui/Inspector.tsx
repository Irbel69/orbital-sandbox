import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { InspectData } from '../sim/inspect';
import { AU } from '../physics/constants';
import {
  commitDraft, formatEccentricity, formatInputKm, formatInputKms, parseRadiusKm, parseSpeedKms,
} from './inspectorInput';
import { Bracketed } from './Bracketed';
import { BodyDot } from './BodyDot';
import { compactNumber } from './format';
import { ChevronDown, ChevronRight, CloseIcon, EarthSymbol, JupiterSymbol, SunSymbol } from './icons';
import { simStore, useSim } from './store';
import {
  formatAngleDeg, formatDistance, formatMass, formatPeriod, MASS_UNITS, parseMass, type MassUnit,
} from './units';

/** A body edit: omitted fields are kept. Values are validated before this is called. */
export interface BodyEdit {
  mass?: number;
  radius?: number;
  speed?: number;
  /** Position lock: the body stays in place but still attracts the others. */
  locked?: boolean;
}

export interface InspectorProps {
  onEdit: (id: number, edit: BodyEdit) => void;
  onDelete: (id: number) => void;
  /** Land on the body, or take off when the camera is landed (C). */
  onLand: (id: number) => void;
}

const { lock, select } = simStore.getState();
const UNITS = Object.keys(MASS_UNITS) as MassUnit[];

/** How each mass unit is shown (the symbols are SVG: the fonts have no ⊕ ♃ ☉) and read out. */
const UNIT_LABELS: Record<MassUnit, { symbol: ReactNode; name: string }> = {
  kg: { symbol: 'kg', name: 'Kilograms' },
  'M⊕': { symbol: <>M<sub><EarthSymbol /></sub></>, name: 'Earth masses' },
  'M♃': { symbol: <>M<sub><JupiterSymbol /></sub></>, name: 'Jupiter masses' },
  'M☉': { symbol: <>M<sub><SunSymbol /></sub></>, name: 'Solar masses' },
};

/** The mass unit: a row of small toggle buttons after the mass input. */
function MassUnitPicker({ unit, onChange }: { unit: MassUnit; onChange: (unit: MassUnit) => void }) {
  return (
    <div className="unit-picker" role="group" aria-label="Mass unit">
      {UNITS.map((u) => (
        <button
          key={u} type="button" aria-pressed={u === unit} aria-label={UNIT_LABELS[u].name} title={UNIT_LABELS[u].name}
          onClick={() => onChange(u)}
        >
          {UNIT_LABELS[u].symbol}
        </button>
      ))}
    </div>
  );
}

/** A number that fits the readout column: plain, or a mantissa × 10 with a superscript exponent. */
function Compact({ value, maxChars }: { value: number; maxChars?: number }) {
  const { mantissa, exponent } = compactNumber(value, maxChars);
  if (exponent === null) return <>{mantissa}</>;
  return <>{mantissa}×10<sup>{String(exponent).replace('-', '−')}</sup></>;
}

/** A distance: km below 1e9 m, else AU, compact when large (the galaxy's ~1e9 AU). */
function Distance({ m }: { m: number }) {
  if (!Number.isFinite(m) || Math.abs(m) < 1e9) return <>{formatDistance(m)}</>;
  return <><Compact value={m / AU} /> AU</>;
}

interface FieldProps {
  label: string;
  /** The live value, formatted for editing. Shown unless the field is being edited. */
  value: string;
  parse: (text: string) => number | null;
  onCommit: (value: number) => void;
  /** Shown inline when the text does not parse. */
  invalidText: string;
  disabled?: boolean;
  title?: string;
  /** A unit, or a unit selector, after the input. */
  after?: ReactNode;
  /**
   * A change discards the draft and any error (the mass unit changed). Not a React key: remounting would
   * also remount `after`, and the unit select would lose the keyboard focus.
   */
  resetKey?: string;
}

/**
 * A number input over a live value. Focus freezes it (live updates would move the caret), Enter or blur
 * applies it, Escape reverts it. Invalid text stays, marked, with a message, and nothing is sent.
 */
function NumberField({ label, value, parse, onCommit, invalidText, disabled, title, after, resetKey }: FieldProps) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [initial, setInitial] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [seenResetKey, setSeenResetKey] = useState(resetKey);
  if (resetKey !== seenResetKey) {
    // Adjusting state while rendering (React's documented pattern for resetting on a prop change).
    setSeenResetKey(resetKey);
    setDraft(null);
    setInvalid(false);
  }
  /** Escape blurs without applying. */
  const skipCommit = useRef(false);

  const commit = (text: string) => {
    const r = commitDraft(text, initial, parse);
    if (r.kind === 'invalid') {
      setInvalid(true);
      return false;
    }
    if (r.kind === 'value') onCommit(r.value);
    setDraft(null);
    setInvalid(false);
    return true;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (draft !== null && commit(draft)) {
        skipCommit.current = true;
        e.currentTarget.blur();
      }
    } else if (e.key === 'Escape') {
      setDraft(null);
      setInvalid(false);
      skipCommit.current = true;
      e.currentTarget.blur();
    }
  };

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="field-input">
        <input
          id={id} type="text" inputMode="decimal" autoComplete="off" spellCheck={false}
          value={draft ?? value} disabled={disabled} title={title} aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-err` : undefined}
          onFocus={() => {
            if (draft === null) {
              setDraft(value);
              setInitial(value);
            }
          }}
          onChange={(e) => {
            setDraft(e.target.value);
            setInvalid(false);
          }}
          onBlur={() => {
            if (skipCommit.current) skipCommit.current = false;
            else if (draft !== null) commit(draft);
          }}
          onKeyDown={onKeyDown}
        />
        {after}
      </div>
      {invalid && (
        <div id={`${id}-err`} className="field-error" role="alert">
          {invalidText}
        </div>
      )}
    </div>
  );
}

function Row({ label, children, title }: { label: string; children: ReactNode; title?: string }) {
  return (
    <>
      {/* One-letter labels are the orbital elements' symbols (a, e, i, ω, ν): their case is meaningful. */}
      <dt title={title} className={label.length === 1 ? 'sym' : undefined}>{label}</dt>
      <dd className="num">{children}</dd>
    </>
  );
}

/** Deletes at once: Ctrl+Z undoes it. */
function DeleteButton({ onDelete }: { onDelete: () => void }) {
  return (
    <button type="button" className="danger" onClick={onDelete} title="Delete this body (Delete; Ctrl+Z undoes)">
      Delete
    </button>
  );
}

interface BodyPanelProps extends InspectorProps {
  id: number;
  data: InspectData | null;
  /** Only the header, the parent line and the actions are shown. */
  collapsed: boolean;
  onToggle: () => void;
  /**
   * The phone's sheet: the actions come right after the parent line (they end the sheet's peek, marked
   * `data-peek-end`), the details below them; the chevron shows `expanded` (the sheet's height).
   */
  sheet?: { expanded: boolean };
}

/** The inspector content for one body; remounted (fresh field state) when the selection changes. */
export function BodyPanel({ id, data, onEdit, onDelete, onLand, collapsed, onToggle, sheet }: BodyPanelProps) {
  const info = useSim((s) => s.bodies.get(id));
  const parent = useSim((s) => (data?.parentId == null ? undefined : s.bodies.get(data.parentId)));
  const locked = useSim((s) => s.lockedId === id && s.cameraMode === 'locked');
  const landed = useSim((s) => s.cameraMode === 'landed');
  const [unit, setUnit] = useState<MassUnit>(info?.star ? 'M☉' : 'M⊕');
  const name = info?.name ?? `Body ${id}`;
  const el = data?.elements ?? null;
  const massless = data !== null && data.mass === 0;
  const noParent = data !== null && data.parentId === null;
  const detailsId = useId();
  const expanded = sheet ? sheet.expanded : !collapsed;
  const actions = (
    <div className="inspector-actions" data-peek-end={sheet ? '' : undefined}>
      <button type="button" onClick={() => lock(id)} disabled={locked} title={locked ? 'The camera is locked on it' : 'Fly to this body and lock the camera (double click)'}>
        {locked ? 'Locked' : 'Lock'}
      </button>
      <button type="button" onClick={() => onLand(id)} title={landed ? 'Take off (C)' : 'Land on this body (C)'}>
        {landed ? 'Take off' : 'Land'}
      </button>
      <DeleteButton onDelete={() => onDelete(id)} />
    </div>
  );

  return (
    <>
      <header className="inspector-head" data-sheet-grab={sheet ? '' : undefined}>
        <BodyDot color={info?.color} star={info?.star} style={info?.style} />
        <h2>{name}</h2>
        <button
          type="button" className="icon" onClick={onToggle} aria-expanded={expanded} aria-controls={detailsId}
          aria-label="Details" title={expanded ? 'Hide details' : 'Show details'}
        >
          {expanded ? <ChevronDown /> : <ChevronRight />}
        </button>
        <button type="button" className="icon" onClick={() => select(null)} aria-label="Close inspector" title="Close">
          <CloseIcon />
        </button>
      </header>
      <p className="inspector-sub">
        {data === null ? 'Waiting for data…' : parent ? `orbits ${parent.name}` : massless ? 'test particle' : 'no parent'}
      </p>
      {sheet && actions}
      {data && !collapsed && (
        <div id={detailsId}>
          <section aria-label="Body">
            <h3><Bracketed>Body</Bracketed></h3>
            <NumberField
              resetKey={unit} label="Mass" value={formatMass(data.mass, unit)} parse={(t) => parseMass(t, unit)}
              onCommit={(mass) => onEdit(id, { mass })} invalidText="Enter a number greater than 0."
              disabled={massless} title={massless ? 'Test particles are massless' : undefined}
              after={<MassUnitPicker unit={unit} onChange={setUnit} />}
            />
            <NumberField
              label="Radius" value={formatInputKm(data.radius)} parse={parseRadiusKm}
              onCommit={(radius) => onEdit(id, { radius })} invalidText="Enter a number of km from 0 to 1e9."
              after={<span className="field-unit">km</span>}
            />
            <dl className="readouts">
              <Row label="Density">
                {Number.isFinite(data.density) ? <><Compact value={data.density} /> kg/m³</> : '—'}
              </Row>
            </dl>
            <label
              className="field-check"
              title="Position lock: the body stays where it is (velocity 0) but still attracts the others. Momentum is then not conserved."
            >
              <input
                type="checkbox" checked={data.locked} disabled={massless}
                onChange={(e) => onEdit(id, { locked: e.target.checked })}
              />
              Position lock
            </label>
          </section>
          <section aria-label="Orbit">
            <h3><Bracketed>Orbit{parent ? ` around ${parent.name}` : ''}</Bracketed></h3>
            <NumberField
              label="Speed" value={formatInputKms(data.speedRelParent)} parse={parseSpeedKms}
              onCommit={(speed) => onEdit(id, { speed })} invalidText="Enter a number of km/s from 0 to below the speed of light."
              disabled={noParent || data.locked}
              title={
                noParent ? 'Speed is relative to the parent; this body has none'
                  : data.locked ? 'Position-locked: the body stays at rest (turn the lock off to give it a speed)'
                    : 'Relative to the parent; keeps the direction'
              }
              after={<span className="field-unit">km/s</span>}
            />
            {el ? (
              <dl className="readouts">
                <Row label="Distance"><Distance m={data.distanceToParent} /></Row>
                <Row label="a" title="Semi-major axis"><Distance m={el.a} /></Row>
                <Row label="e" title="Eccentricity">{formatEccentricity(el.e)}</Row>
                <Row label="i" title="Inclination to the ecliptic">{formatAngleDeg(el.i)}</Row>
                <Row label="Period">{formatPeriod(el.period)}</Row>
                <Row label="ω" title="Argument of periapsis (— for a circular orbit)">{formatAngleDeg(el.argPeri)}</Row>
                <Row label={el.e < 1e-6 ? 'u' : 'ν'} title={el.e < 1e-6 ? 'Argument of latitude' : 'True anomaly'}>
                  {formatAngleDeg(el.trueAnomaly)}
                </Row>
              </dl>
            ) : (
              <p className="panel-empty">No orbit: {massless ? 'test particles have no parent' : 'this body has no parent'}.</p>
            )}
          </section>
        </div>
      )}
      {!sheet && actions}
    </>
  );
}

/**
 * When the panel closes or switches body while it held the keyboard focus (Close, or Delete), the focused
 * element is gone and the focus would fall to <body>. Move it to the body's tree row if it is visible,
 * else to the canvas.
 */
function useFocusRestore(selectedId: number | null) {
  const asideRef = useRef<HTMLElement>(null);
  const focusInside = useRef(false);
  const prevSelected = useRef(selectedId);
  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      const aside = asideRef.current;
      focusInside.current = aside !== null && e.target instanceof Node && aside.contains(e.target);
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, []);
  useEffect(() => {
    const prev = prevSelected.current;
    prevSelected.current = selectedId;
    if (prev === null || prev === selectedId || !focusInside.current) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    focusInside.current = false;
    const row = document.querySelector<HTMLElement>(`.tree-row[data-id="${prev}"]`);
    if (row && row.offsetParent !== null) row.focus();
    else document.querySelector<HTMLElement>('canvas.viewport')?.focus();
  }, [selectedId]);
  return asideRef;
}

/** Right panel: live data and edits for the selected body. Hidden when nothing is selected. */
export function Inspector(props: InspectorProps) {
  const selectedId = useSim((s) => s.selectedId);
  const data = useSim((s) => s.inspect);
  // Kept across selections.
  const [collapsed, setCollapsed] = useState(false);
  const asideRef = useFocusRestore(selectedId);
  if (selectedId === null) return null;
  return (
    <aside ref={asideRef} className="panel inspector" aria-label="Inspector">
      <BodyPanel
        key={selectedId} id={selectedId} data={data} {...props}
        collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)}
      />
    </aside>
  );
}
