import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { InspectData } from '../sim/inspect';
import {
  commitDraft, formatDensity, formatEccentricity, formatInputKm, formatInputKms, parseRadiusKm, parseSpeedKms,
} from './inspectorInput';
import { isNarrowScreen } from './layout';
import { simStore, useSim } from './store';
import {
  formatAngleDeg, formatDistance, formatMass, formatPeriod, MASS_UNITS, parseMass, type MassUnit,
} from './units';

/** A body edit: omitted fields are kept. Values are validated before this is called. */
export interface BodyEdit {
  mass?: number;
  radius?: number;
  speed?: number;
}

interface InspectorProps {
  onEdit: (id: number, edit: BodyEdit) => void;
  onDelete: (id: number) => void;
}

const { focus, select } = simStore.getState();
const UNITS = Object.keys(MASS_UNITS) as MassUnit[];
/** The second click on Delete must come within this many ms. */
const CONFIRM_MS = 3000;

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
}

/**
 * A number input over a live value. Focus freezes it (live updates would move the caret), Enter or blur
 * applies it, Escape reverts it. Invalid text stays, marked, with a message, and nothing is sent.
 */
function NumberField({ label, value, parse, onCommit, invalidText, disabled, title, after }: FieldProps) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [initial, setInitial] = useState('');
  const [invalid, setInvalid] = useState(false);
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
      <dt title={title}>{label}</dt>
      <dd className="num">{children}</dd>
    </>
  );
}

/** Delete with an inline confirmation: the second click within 3 s deletes. */
function DeleteButton({ onConfirm }: { onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), CONFIRM_MS);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      type="button" className={`danger${armed ? ' is-armed' : ''}`}
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
        } else setArmed(true);
      }}
      onBlur={() => setArmed(false)}
      title={armed ? 'Click again to delete this body' : 'Delete this body (asks for confirmation)'}
    >
      <span aria-live="polite">{armed ? 'Confirm delete' : 'Delete'}</span>
    </button>
  );
}

interface BodyPanelProps extends InspectorProps {
  id: number;
  data: InspectData | null;
  /** Only the header, the parent line and the actions are shown. */
  collapsed: boolean;
  onToggle: () => void;
}

/** The inspector content for one body; remounted (fresh field state) when the selection changes. */
function BodyPanel({ id, data, onEdit, onDelete, collapsed, onToggle }: BodyPanelProps) {
  const info = useSim((s) => s.bodies.get(id));
  const parent = useSim((s) => (data?.parentId == null ? undefined : s.bodies.get(data.parentId)));
  const focused = useSim((s) => s.focusId === id);
  const [unit, setUnit] = useState<MassUnit>(info?.star ? 'M☉' : 'M⊕');
  const name = info?.name ?? `Body ${id}`;
  const el = data?.elements ?? null;
  const massless = data !== null && data.mass === 0;
  const noParent = data !== null && data.parentId === null;
  const detailsId = useId();

  return (
    <>
      <header className="inspector-head">
        <span className={`dot${info?.star ? ' is-star' : ''}`} style={{ background: info?.color }} aria-hidden="true" />
        <h2>{name}</h2>
        <button
          type="button" className="icon" onClick={onToggle} aria-expanded={!collapsed} aria-controls={detailsId}
          aria-label="Details" title={collapsed ? 'Show details' : 'Hide details'}
        >
          {collapsed ? '▸' : '▾'}
        </button>
        <button type="button" className="icon" onClick={() => select(null)} aria-label="Close inspector" title="Close">
          ×
        </button>
      </header>
      <p className="inspector-sub">
        {data === null ? 'Waiting for data…' : parent ? `orbits ${parent.name}` : massless ? 'test particle' : 'no parent'}
      </p>
      {data && !collapsed && (
        <div id={detailsId}>
          <section aria-label="Body">
            <NumberField
              key={unit} label="Mass" value={formatMass(data.mass, unit)} parse={(t) => parseMass(t, unit)}
              onCommit={(mass) => onEdit(id, { mass })} invalidText="Enter a number greater than 0."
              disabled={massless} title={massless ? 'Test particles are massless' : undefined}
              after={
                <select value={unit} onChange={(e) => setUnit(e.target.value as MassUnit)} aria-label="Mass unit">
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              }
            />
            <NumberField
              label="Radius" value={formatInputKm(data.radius)} parse={parseRadiusKm}
              onCommit={(radius) => onEdit(id, { radius })} invalidText="Enter a number of km, 0 or more."
              after={<span className="field-unit">km</span>}
            />
            <dl className="readouts">
              <Row label="Density">{formatDensity(data.density)}</Row>
            </dl>
          </section>
          <section aria-label="Orbit">
            <h3>Orbit{parent ? ` around ${parent.name}` : ''}</h3>
            <NumberField
              label="Speed" value={formatInputKms(data.speedRelParent)} parse={parseSpeedKms}
              onCommit={(speed) => onEdit(id, { speed })} invalidText="Enter a number of km/s, 0 or more."
              disabled={noParent}
              title={noParent ? 'Speed is relative to the parent; this body has none' : 'Relative to the parent; keeps the direction'}
              after={<span className="field-unit">km/s</span>}
            />
            {el ? (
              <dl className="readouts">
                <Row label="Distance">{formatDistance(data.distanceToParent)}</Row>
                <Row label="a" title="Semi-major axis">{formatDistance(el.a)}</Row>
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
      <div className="inspector-actions">
        <button type="button" onClick={() => focus(id)} disabled={focused} title={focused ? 'Already the camera focus' : 'Fly to this body'}>
          {focused ? 'Focused' : 'Focus'}
        </button>
        <DeleteButton onConfirm={() => onDelete(id)} />
      </div>
    </>
  );
}

/** Right panel: live data and edits for the selected body. Hidden when nothing is selected. */
export function Inspector(props: InspectorProps) {
  const selectedId = useSim((s) => s.selectedId);
  const data = useSim((s) => s.inspect);
  // Kept across selections; collapsed from the start on a narrow screen.
  const [collapsed, setCollapsed] = useState(isNarrowScreen);
  if (selectedId === null) return null;
  return (
    <aside className="panel inspector" aria-label="Inspector">
      <BodyPanel
        key={selectedId} id={selectedId} data={data} {...props}
        collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)}
      />
    </aside>
  );
}
