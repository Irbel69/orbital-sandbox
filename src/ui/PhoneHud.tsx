import { useCallback, useState } from 'react';
import type { ScenarioId } from '../scenarios/types';
import { templateById, type BodyTemplate, type TemplateId } from '../scenarios/templates';
import { BodyDot } from './BodyDot';
import { BodyTreeList } from './BodyTree';
import { Bracketed } from './Bracketed';
import { CatalogList } from './Catalog';
import type { CatalogTab } from './bodyCatalog';
import { formatDate, formatWarp } from './format';
import { useDisplaySwitches } from './Hud';
import {
  AddIcon, BodiesIcon, ChevronUp, CloseIcon, ExpandIcon, FasterIcon, HelpIcon, MenuIcon, PauseIcon, PlayIcon,
  RedoIcon, SlowerIcon, UndoIcon, ViewIcon,
} from './icons';
import { BodyPanel, type InspectorProps } from './Inspector';
import { phoneSheets, type PhoneSheet } from './layout';
import { aimStatus, usePlacementNoticeTimeout } from './Palette';
import { ScenarioList } from './ScenarioMenu';
import { SceneMenuBody, type SceneActions } from './SceneMenu';
import { Sheet } from './Sheet';
import type { SheetSnap } from './sheetSnap';
import { simStore, useSim } from './store';
import { RewindScrubber, WarpTrack } from './TimeBar';
import { Toast } from './Toast';
import { isLimited } from './warp';

const {
  setCatalog, startPlacement, stepWarp, togglePause, toggleUi, setHelp, select, cancelPlacement, toggleBalance,
} = simStore.getState();

export interface PhoneHudProps extends InspectorProps {
  onUndo: () => void;
  onRedo: () => void;
  onRewind: (index: number) => void;
  onCircular: () => void;
  onLoadScenario: (id: ScenarioId) => void;
  sceneActions: SceneActions;
}

/**
 * The phone layout (`PHONE_QUERY`): the scene takes the screen; a slim top bar (wordmark, undo, redo, menu),
 * a one-row time strip and a tab bar (Bodies, Add, View) at the bottom. Everything else is a bottom sheet:
 * one modal sheet at a time (the tabs, the menu, the time controls), and the inspector, which peeks over the
 * time strip while a body is selected. While placing, a pill above the strip says what a tap or drag does.
 */
export function PhoneHud(props: PhoneHudProps) {
  const { onUndo, onRedo } = props;
  const [tab, setTab] = useState<PhoneSheet | null>(null);
  const [snap, setSnap] = useState<SheetSnap>('half');
  const [inspectorSnap, setInspectorSnap] = useState<SheetSnap>('peek');
  const catalogOpen = useSim((s) => s.catalogOpen);
  const selectedId = useSim((s) => s.selectedId);
  const placing = useSim((s) => s.placement.mode !== 'idle');
  const { modal, inspector } = phoneSheets({ tab, catalogOpen, selected: selectedId !== null, placing });

  // A new selection peeks first.
  const [seenSelection, setSeenSelection] = useState(selectedId);
  if (selectedId !== seenSelection) {
    setSeenSelection(selectedId);
    setInspectorSnap('peek');
  }

  /** Opens a modal sheet (at its first snap), or closes it when it is the open one. */
  const toggle = (sheet: PhoneSheet) => {
    const closing = modal === sheet;
    setCatalog(sheet === 'add' && !closing);
    // A landscape phone has too little height for a useful half.
    setSnap(sheet === 'add' || window.innerHeight < SHORT_SCREEN_PX ? 'full' : 'half');
    setTab(closing ? null : sheet);
  };
  const close = useCallback(() => {
    setTab(null);
    setCatalog(false);
  }, []);

  return (
    <>
      <header className="m-top">
        <span className="m-wordmark">Orbital Sandbox</span>
        <div className="m-top-actions" role="group" aria-label="Actions">
          <button type="button" onClick={onUndo} aria-label="Undo"><UndoIcon /></button>
          <button type="button" onClick={onRedo} aria-label="Redo"><RedoIcon /></button>
          <button
            type="button" onClick={() => toggle('menu')} aria-label="Menu" aria-expanded={modal === 'menu'}
            aria-haspopup="dialog"
          >
            <MenuIcon />
          </button>
        </div>
      </header>

      <div className="m-dock">
        <div className="m-float">
          <Toast />
          <PlacementPill onCircular={props.onCircular} />
        </div>
        <TimeStrip onOpen={() => toggle('time')} open={modal === 'time'} />
        <TabBar active={modal} onTab={toggle} />
      </div>

      {inspector && selectedId !== null && (
        <InspectorSheet
          id={selectedId} snap={inspectorSnap} onSnap={setInspectorSnap} {...props}
        />
      )}
      {modal !== null && (
        <Sheet
          key={modal} label={SHEET_LABELS[modal]} modal snaps={['half', 'full']} snap={snap} onSnap={setSnap}
          onClose={close} className={`m-sheet-${modal}`} head={<SheetHead modal={modal} onClose={close} />}
        >
          {modal === 'bodies' && <BodyTreeList onPicked={close} />}
          {modal === 'add' && <AddSheet onPicked={close} onSearch={() => setSnap('full')} />}
          {modal === 'view' && <ViewSheet />}
          {modal === 'time' && <TimeSheet onRewind={props.onRewind} />}
          {modal === 'menu' && <MenuSheet {...props} close={close} />}
        </Sheet>
      )}
    </>
  );
}

/** Below this height (px) the modal sheets open at full height. */
const SHORT_SCREEN_PX = 560;

const SHEET_LABELS: Record<PhoneSheet, string> = {
  bodies: 'Bodies', add: 'Add a body', view: 'View', menu: 'Menu', time: 'Time',
};

/** The modal sheet's head: its label (with a count for Bodies) and a close button. */
function SheetHead({ modal, onClose }: { modal: PhoneSheet; onClose: () => void }) {
  const count = useSim((s) => s.hierarchy.length);
  return (
    <div className="m-sheet-head">
      <span className="micro"><Bracketed>{SHEET_LABELS[modal]}</Bracketed></span>
      {modal === 'bodies' && <span className="panel-count num">{count}</span>}
      <button type="button" className="m-sheet-close" onClick={onClose} aria-label={`Close ${SHEET_LABELS[modal]}`}>
        <CloseIcon />
      </button>
    </div>
  );
}

/** Play/pause, slower, faster, and the warp and date: a tap on them opens the time sheet. */
function TimeStrip({ onOpen, open }: { onOpen: () => void; open: boolean }) {
  const warp = useSim((s) => s.warp);
  const paused = useSim((s) => s.paused);
  const achieved = useSim((s) => s.achievedWarp);
  const time = useSim((s) => s.time);
  const limited = isLimited(warp, achieved, paused);
  return (
    <div className="m-time" role="group" aria-label="Time">
      <button type="button" onClick={() => stepWarp(-1)} aria-label="Slower"><SlowerIcon /></button>
      <button type="button" className="m-play" onClick={togglePause} aria-pressed={paused} aria-label="Pause">
        {paused ? <PlayIcon /> : <PauseIcon />}
      </button>
      <button type="button" onClick={() => stepWarp(1)} aria-label="Faster"><FasterIcon /></button>
      <button
        type="button" className={`m-readout${paused ? ' is-paused' : ''}`} onClick={onOpen} aria-expanded={open}
        aria-haspopup="dialog" aria-label={`Time controls: ${formatWarp(warp)}${paused ? ', paused' : ''}, ${formatDate(time)}`}
      >
        <span className="m-readout-warp num">
          {formatWarp(warp)}
          {paused && <span className="m-readout-state">paused</span>}
          {limited && <span className="m-readout-state is-warn">slowed</span>}
        </span>
        <span className="m-readout-date num">{formatDate(time)}</span>
        <span className="m-readout-chevron" aria-hidden="true"><ChevronUp /></span>
      </button>
    </div>
  );
}

const TABS: readonly { id: PhoneSheet; label: string; Icon: () => React.JSX.Element }[] = [
  { id: 'bodies', label: 'Bodies', Icon: BodiesIcon },
  { id: 'add', label: 'Add', Icon: AddIcon },
  { id: 'view', label: 'View', Icon: ViewIcon },
];

function TabBar({ active, onTab }: { active: PhoneSheet | null; onTab: (t: PhoneSheet) => void }) {
  const count = useSim((s) => s.hierarchy.length);
  return (
    <nav className="m-tabs" aria-label="Panels">
      {TABS.map(({ id, label, Icon }) => (
        <button
          key={id} type="button" className={`m-tab m-tab-${id}`} aria-expanded={active === id} aria-haspopup="dialog"
          onClick={() => onTab(id)}
        >
          <Icon />
          <span className="m-tab-label">
            {label}
            {id === 'bodies' && count > 0 && <span className="m-tab-count num">{count}</span>}
          </span>
        </button>
      ))}
    </nav>
  );
}

/** The placement's status and its buttons, above the time strip (the canvas takes the taps and drags). */
function PlacementPill({ onCircular }: { onCircular: () => void }) {
  const mode = useSim((s) => (s.placement.mode === 'placing' && s.placement.missed ? 'missed' : s.placement.mode));
  const template = useSim((s) => (s.placement.mode === 'idle' ? null : s.placement.template));
  const notice = useSim((s) => s.placementNotice);
  const aim = useSim(aimStatus);
  const balance = useSim((s) => s.balance);
  usePlacementNoticeTimeout(notice);
  const name = template ? (templateById(template)?.name ?? 'body') : '';
  const text = mode === 'aiming' ? `${aim ?? ''} · release to place`
    : mode === 'missed' ? "Can't place here: aim nearer the focus"
      : mode === 'placing' ? `Tap: ${name} on a circular orbit · drag: throw it`
        : (notice ?? '');
  return (
    <div className={`m-pill${mode === 'idle' && !notice ? ' is-empty' : ''}${mode === 'missed' || (mode === 'idle' && notice) ? ' is-warning' : ''}`}>
      <p className="m-pill-text" role="status">{text}</p>
      {mode !== 'idle' && (
        <div className="m-pill-actions" role="group" aria-label="Placing">
          <button type="button" onClick={onCircular}>Circular orbit</button>
          <button type="button" onClick={toggleBalance} aria-pressed={balance} title="Balance momentum (on for stars and black holes)">
            Balance
          </button>
          <button type="button" onClick={cancelPlacement}>Cancel</button>
        </div>
      )}
    </div>
  );
}

/** The quick picks (the pinned templates) over the searchable catalog; a pick starts placing. */
function AddSheet({ onPicked, onSearch }: { onPicked: () => void; onSearch: () => void }) {
  const quickBar = useSim((s) => s.quickBar);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<CatalogTab>('stars');
  const pinned = quickBar.map(templateById).filter((t): t is BodyTemplate => t !== undefined);
  const pick = (id: TemplateId) => {
    onPicked();
    startPlacement(id);
  };
  return (
    <div className="catalog m-catalog">
      <input
        type="search" className="catalog-search m-search" placeholder="Search: star, moon, Tesla…"
        aria-label="Search the catalog" value={query} onFocus={onSearch} onChange={(e) => setQuery(e.target.value)}
        enterKeyHint="go"
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
      {query.trim() === '' && pinned.length > 0 && (
        <section className="m-quick" aria-label="Quick picks">
          <h3 className="micro"><Bracketed>Quick picks</Bracketed></h3>
          <div className="m-quick-grid">
            {pinned.map((t) => (
              <button key={t.id} type="button" onClick={() => pick(t.id)}>
                <BodyDot color={t.color} star={t.star} style={t.style} />
                <span>{t.name}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      <CatalogList query={query} setQuery={setQuery} tab={tab} setTab={setTab} onPick={pick} />
    </div>
  );
}

/** The display toggles as big switches, each with a line on what it shows. */
function ViewSheet() {
  const switches = useDisplaySwitches();
  return (
    <div className="m-switches" role="group" aria-label="Display">
      {switches.map((s) => (
        <button
          key={s.k} type="button" className="m-switch" aria-pressed={s.on} disabled={s.disabled} onClick={s.onClick}
        >
          <span className="m-switch-top">
            <span className="led" aria-hidden="true" />
            <span className="m-switch-label">{s.label}</span>
            {s.value !== undefined && <span className="switch-value">{s.value}</span>}
          </span>
          <span className="m-switch-hint">{s.hint}</span>
        </button>
      ))}
    </div>
  );
}

/** The time controls in full: the warp readout and slider, the achieved warp, rewind and the date. */
function TimeSheet({ onRewind }: { onRewind: (index: number) => void }) {
  const warp = useSim((s) => s.warp);
  const paused = useSim((s) => s.paused);
  const achieved = useSim((s) => s.achievedWarp);
  const time = useSim((s) => s.time);
  const focusName = useSim((s) => (s.lockedId === null ? '' : (s.bodies.get(s.lockedId)?.name ?? '')));
  const [preview, setPreview] = useState<number | null>(null);
  const limited = isLimited(warp, achieved, paused);
  return (
    <div className="m-timesheet timebar">
      <section>
        <h3 className="micro"><Bracketed>Warp</Bracketed></h3>
        <div className="m-big-row">
          <p className={`m-big num${paused ? ' is-paused' : ''}`}>
            {formatWarp(warp)}
            <span className="m-big-unit">{paused ? 'paused' : 'simulated per second'}</span>
          </p>
          <button type="button" className="m-play" onClick={togglePause} aria-pressed={paused} aria-label="Pause">
            {paused ? <PlayIcon /> : <PauseIcon />}
          </button>
        </div>
        {limited && <p className="hud-warn">The simulation can only keep up with {formatWarp(achieved ?? 0)}</p>}
        <div className="m-warp-row">
          <button type="button" onClick={() => stepWarp(-1)} aria-label="Slower"><SlowerIcon /></button>
          <WarpTrack />
          <button type="button" onClick={() => stepWarp(1)} aria-label="Faster"><FasterIcon /></button>
        </div>
      </section>
      <section>
        <h3 className="micro"><Bracketed>Rewind</Bracketed></h3>
        <p className={`m-date num${preview === null ? '' : ' is-preview'}`}>{formatDate(preview ?? time)}</p>
        <RewindScrubber onRewind={onRewind} onPreview={setPreview} />
        <p className="m-note">Drag back to a snapshot and let go to rewind there. Undo brings you back.</p>
        {focusName && <p className="m-note">Camera on <span className="m-strong">{focusName}</span></p>}
      </section>
    </div>
  );
}

/** Scenarios, the scene's share/save/import/export, help, hiding the interface and the 2022 original. */
function MenuSheet({ onLoadScenario, sceneActions, close }: PhoneHudProps & { close: () => void }) {
  return (
    <div className="m-menu">
      <section aria-label="Scenarios">
        <h3 className="micro"><Bracketed>Scenarios</Bracketed></h3>
        <ScenarioList onLoad={onLoadScenario} close={close} />
      </section>
      <section aria-label="Scene">
        <h3 className="micro"><Bracketed>Scene</Bracketed></h3>
        <SceneMenuBody actions={sceneActions} close={close} />
      </section>
      <section aria-label="More" className="m-menu-more">
        <button
          type="button" onClick={() => {
            close();
            setHelp(true);
          }}
        >
          <HelpIcon /> Controls
        </button>
        <button
          type="button" onClick={() => {
            close();
            toggleUi();
          }}
        >
          <ExpandIcon /> Hide interface
        </button>
        <a href="./legacy/">Play the 2022 original school project</a>
      </section>
    </div>
  );
}

/** The inspector as a sheet over the time strip: name, parent and actions in the peek; drag up for the rest. */
function InspectorSheet({ id, snap, onSnap, onEdit, onDelete, onLand }: InspectorProps & {
  id: number; snap: SheetSnap; onSnap: (s: SheetSnap) => void;
}) {
  const data = useSim((s) => s.inspect);
  const name = useSim((s) => s.bodies.get(id)?.name ?? 'body');
  return (
    <Sheet
      label={`Inspector: ${name}`} snaps={['peek', 'half', 'full']} snap={snap} onSnap={onSnap}
      onClose={() => select(null)} className="m-sheet-inspector"
    >
      <div className="inspector m-inspector">
        <BodyPanel
          key={id} id={id} data={data} onEdit={onEdit} onDelete={onDelete} onLand={onLand} collapsed={false}
          onToggle={() => onSnap(snap === 'peek' ? 'full' : 'peek')} sheet={{ expanded: snap !== 'peek' }}
        />
      </div>
    </Sheet>
  );
}
