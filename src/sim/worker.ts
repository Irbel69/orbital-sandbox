import { G } from '../physics/constants';
import { TrajectoryStepper, predictTrajectory } from '../physics/predict';
import { balanceMomentum } from '../physics/momentum';
import { Simulation } from '../physics/simulation';
import { Kind, type BodyInit, type BodyState } from '../physics/state';
import { loadScenario } from '../scenarios';
import type { Scenario, ScenarioId } from '../scenarios/types';
import { nextName, templateById, type BodyTemplate } from '../scenarios/templates';
import { circularVelocity, dominantBodyAt, velocityForSpeed, type Parents } from './inspect';
import { ParentHysteresis, computeOrbits, isBound } from './orbits';
import { PATH_SLICE_WORK, PATH_WORK_BUDGET, orbitPeriod, pairsPerStep, predictionSettings } from './prediction';
import {
  frameTransferables, packFrame, type BodyInfo, type FromWorker, type ToWorker, type Vec3,
} from './protocol';
import { LivePublisher } from './publisher';
import { RewindBuffer } from './rewind';
import { SimRunner } from './runner';
import { TrailSampler } from './trailSampler';
import { docFromState, validateDoc, type SceneView } from './sceneDoc';
import { UndoStack } from './undo';

/** The subset of DedicatedWorkerGlobalScope this file uses (the project's lib is DOM, not WebWorker). */
interface WorkerScope {
  postMessage(message: FromWorker, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
}
const scope = self as unknown as WorkerScope;

const TICK_MS = 1000 / 60;
const STEP_BUDGET_MS = 8;
/** Longest wall-clock gap counted in one tick (for example after the tab was in the background). */
const MAX_TICK_S = 0.1;

let runner: SimRunner | null = null;
let warp = 86_400;
let paused = false;
/** The page is hidden: stepping stops, but the user's `paused` setting is kept. */
let hidden = false;
let last = performance.now();
/** Set by every message, so the next tick posts a frame even if the simulated time did not move. */
let dirty = true;
let lastPostedTime = NaN;
/** Hierarchy and inspection messages for the selected body. */
const publisher = new LivePublisher();
/** The scenario's step (s), used for predictions. */
let baseDt = 3600;
/** Wall-clock ms between `orbits` messages while time moves. */
const ORBITS_MS = 500;
let orbitsOn = false;
/** Post `orbits` on the next publish (turned on, or a command changed the bodies). */
let orbitsForced = false;
let orbitsAt = -Infinity;
let orbitsTime = NaN;
/** The parents the orbit lines are drawn around: Hill parents with hysteresis, so chaos does not flicker. */
const orbitParents = new ParentHysteresis();
/**
 * The parents of the 'parent' trails: Hill parents with their own hysteresis (updated once per recomputation
 * of the Hill parents), so a parent that flaps in a chaotic system does not restart the trail every time.
 */
const trailParents = new ParentHysteresis();
/** The Hill parents `trailParents` last saw, and what it made of them. */
let trailRaw: Parents | null = null;
let trailSmoothed: Parents = new Map();
/** User edits of this scenario, for undo and redo. */
const undo = new UndoStack();
/** The info of every body of this scenario, including removed ones (an undo can bring them back). */
const infos = new Map<number, BodyInfo>();
/** Every name given in this scenario, including bodies since removed, so new names are never reused. */
let names: string[] = [];
/** The loaded scenario, or the base scenario of a loaded document (for `requestDoc`). */
let scenarioId: ScenarioId = 'solar-system';
/** Orbit trails, sampled after every step (point bodies have none). */
const trails = new TrailSampler({ exclude: (id) => infos.get(id)?.point === true });
/** Snapshots for rewinding: one at load, then one per REWIND_MS of wall time while time runs. */
const rewind = new RewindBuffer();
const REWIND_MS = 1000;
let rewindAt = -Infinity;

/** A body to start a scenario with: its initial state and its info (without the id). */
interface StartBody extends BodyInit {
  name: string;
  color: string;
  style?: string;
  star?: boolean;
  point?: boolean;
  locked?: boolean;
}

/** A checked addBody/predict request. */
interface CreateRequest {
  template: BodyTemplate;
  position: Vec3;
  velocity: Vec3 | 'circular';
  relativeTo: number | undefined;
}

/** A reference body's state (position, velocity), or zeros for none. */
interface RefState {
  p: Vec3;
  v: Vec3;
}

const isFiniteVec3 = (v: unknown): v is Vec3 =>
  Array.isArray(v) && v.length === 3 && v.every((c) => typeof c === 'number' && Number.isFinite(c));

/** Checks the template id, the position and the velocity of addBody/predict; throws RangeError naming the field. */
function checkCreate(
  msg: { template: unknown; position: unknown; velocity: unknown; relativeTo?: unknown },
): CreateRequest {
  const template = templateById(String(msg.template));
  if (!template) throw new RangeError(`unknown template ${JSON.stringify(msg.template)}`);
  if (!isFiniteVec3(msg.position)) throw new RangeError(`position must be 3 finite numbers, got ${JSON.stringify(msg.position)}`);
  const { velocity } = msg;
  if (velocity !== 'circular' && !isFiniteVec3(velocity)) {
    throw new RangeError(`velocity must be 'circular' or 3 finite numbers, got ${JSON.stringify(velocity)}`);
  }
  const { relativeTo } = msg;
  if (relativeTo !== undefined && !Number.isInteger(relativeTo)) {
    throw new RangeError(`relativeTo must be a body id, got ${JSON.stringify(relativeTo)}`);
  }
  return { template, position: msg.position, velocity, relativeTo: relativeTo as number | undefined };
}

/** The state of `req.relativeTo` (zeros without one), or null if that body is gone. */
function refState(s: BodyState, req: CreateRequest): RefState | null {
  if (req.relativeTo === undefined) return { p: [0, 0, 0], v: [0, 0, 0] };
  const r = s.indexOf(req.relativeTo);
  if (r < 0) return null;
  return { p: [s.x[r], s.y[r], s.z[r]], v: [s.vx[r], s.vy[r], s.vz[r]] };
}

/** The request in absolute coordinates: position and a velocity vector shifted by the reference state. */
function toAbsolute(req: CreateRequest, ref: RefState): CreateRequest {
  const { position: p, velocity: v } = req;
  return {
    ...req,
    position: [p[0] + ref.p[0], p[1] + ref.p[1], p[2] + ref.p[2]],
    velocity: v === 'circular' ? v : [v[0] + ref.v[0], v[1] + ref.v[1], v[2] + ref.v[2]],
    relativeTo: undefined,
  };
}

const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/**
 * The new body's velocity: as given, or circular around `center` (the dominant body at its position, from
 * the publisher's parents; those are recomputed right after every message, an addBody included, so a body
 * added by an earlier message can already be the centre).
 */
function resolveVelocity(s: BodyState, req: CreateRequest, center: number | null): Vec3 {
  const { velocity: v, position: p } = req;
  if (v !== 'circular') return [v[0], v[1], v[2]];
  const c = circularVelocity(s, publisher.parents, center, p[0], p[1], p[2], req.template.mass);
  return [c.vx, c.vy, c.vz];
}

/** The period of the new body around `center`, or Infinity (unbound, no centre). */
function periodAround(s: BodyState, req: CreateRequest, v: Vec3, center: number | null): number {
  const c = center === null ? -1 : s.indexOf(center);
  if (c < 0) return Infinity;
  const p = req.position;
  return orbitPeriod(
    G * (s.mass[c] + req.template.mass),
    [p[0] - s.x[c], p[1] - s.y[c], p[2] - s.z[c]],
    [v[0] - s.vx[c], v[1] - s.vy[c], v[2] - s.vz[c]],
  );
}

/** An empty answer to predict: no scenario, invalid input, or too expensive. */
function emptyPrediction(
  requestId: number, velocity: Vec3, centerVelocity: Vec3, tooExpensive: boolean, centerId: number | null = null,
  bound = false,
): void {
  scope.postMessage({
    type: 'prediction', requestId, velocity, centerVelocity, centerId, bound, points: new Float64Array(0),
    centerPoints: new Float64Array(0), impactId: null, tooExpensive,
  });
}

/** True if a body of `mass` at `p` with velocity `v` is on a bound two-body orbit around body index `c` of `s`. */
function boundAround(s: BodyState, c: number, mass: number, p: Vec3, v: Vec3): boolean {
  if (c < 0) return false;
  const r = Math.hypot(p[0] - s.x[c], p[1] - s.y[c], p[2] - s.z[c]);
  if (!(r > 0)) return false;
  const v2 = (v[0] - s.vx[c]) ** 2 + (v[1] - s.vy[c]) ** 2 + (v[2] - s.vz[c]) ** 2;
  return v2 / 2 - (G * (s.mass[c] + mass)) / r < 0;
}

/** Samples the trails after every step of `r` (reading `sim.state` each time: a restore replaces it). */
function attachTrails(r: SimRunner): void {
  trails.reset();
  r.afterStep = () => trails.sample(r.sim.state, r.sim.time, trailSmoothed);
}

/** Reports an error to the main thread and stops the simulation, so a broken state is not stepped again. */
function fail(err: unknown): void {
  runner = null;
  const message = err instanceof Error ? err.message : String(err);
  scope.postMessage({ type: 'error', message });
}

/** The rewind entries up to the current time (an undo can go back past some, which a redo brings back). */
function postRewindList(): void {
  scope.postMessage({ type: 'rewindList', entries: rewind.list(runner?.sim.time) });
}

/** The info of every body that exists now (for `restored`). */
function liveInfos(s: BodyState): BodyInfo[] {
  const bodies: BodyInfo[] = [];
  for (let i = 0; i < s.count; i++) {
    const info = infos.get(s.id[i]);
    if (info) bodies.push(info);
  }
  return bodies;
}

/**
 * Starts a new simulation with the settings of `base` (dt, softening, collisions), `bodies` and the clock at
 * `time`, and posts `loaded` and the (one-entry) rewind list. The focus is the first body named
 * `view.focus` (names need not be unique), else the base scenario's focus, else the first body; point
 * bodies are never the focus (the view has no visual for them), unless there is nothing else.
 */
function start(base: Scenario, bodies: StartBody[], time: number, view: SceneView): void {
  const sim = new Simulation({ dt: base.dt, softening: base.softening, collisions: base.collisions });
  sim.setTime(time);
  baseDt = base.dt;
  scenarioId = base.id;
  names = bodies.map((b) => b.name);
  const added: BodyInfo[] = bodies.map((b) => {
    const info: BodyInfo = {
      id: sim.state.add({
        x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, mass: b.mass, radius: b.radius, locked: b.locked,
      }),
      name: b.name,
      color: b.color,
      radius: b.radius,
      star: b.star ?? false,
    };
    if (b.style !== undefined) info.style = b.style;
    if (b.point) info.point = true;
    return info;
  });
  runner = new SimRunner(sim, {
    budgetMs: STEP_BUDGET_MS, now: () => performance.now(), baseDt: base.dt, nominalTickS: TICK_MS / 1000,
  });
  runner.warp = warp;
  runner.paused = paused || hidden;
  attachTrails(runner);
  publisher.reset();
  resetParentHysteresis();
  answerPathEmpty();
  undo.clear();
  infos.clear();
  for (const b of added) infos.set(b.id, b);
  const focusable = added.filter((b) => !b.point);
  const focus = focusable.find((b) => b.name === view.focus)
    ?? focusable.find((b) => b.name === base.initialView.focus) ?? focusable[0] ?? added[0];
  scope.postMessage({
    type: 'loaded', scenario: base.id, bodies: added, initialFocusId: focus.id,
    initialDistance: view.distance ?? base.initialView.distance,
  });
  rewind.clear();
  rewind.push(sim);
  rewindAt = performance.now();
  postRewindList();
}

function handle(msg: ToWorker): void {
  switch (msg.type) {
    case 'load': {
      const scenario = loadScenario(msg.scenario);
      start(scenario, scenario.bodies, scenario.startTime ?? 0, scenario.initialView);
      break;
    }
    case 'loadDoc': {
      // The UI validates first; this guards the worker against a document that skipped it.
      const doc = validateDoc(msg.doc);
      const bodies: StartBody[] = doc.bodies.map((b) => ({
        name: b.name, color: b.color, style: b.style, star: b.star, point: b.point, locked: b.locked,
        x: b.p[0], y: b.p[1], z: b.p[2], vx: b.v[0], vy: b.v[1], vz: b.v[2], mass: b.mass, radius: b.radius,
      }));
      start(loadScenario(doc.scenario), bodies, doc.time, doc.view ?? {});
      break;
    }
    case 'requestDoc': {
      const doc = runner
        ? docFromState(runner.sim.state, infos, scenarioId, runner.sim.time, msg.view)
        : null;
      scope.postMessage({ type: 'doc', requestId: msg.requestId, doc });
      break;
    }
    case 'rewindTo': {
      if (!runner || !rewind.has(msg.index)) break;
      // A rewind is undoable like an edit: Ctrl+Z returns to the moment it was made.
      undo.record(runner.sim);
      rewind.restore(runner.sim, msg.index);
      trails.reset();
      resetParentHysteresis();
      paused = true;
      runner.paused = true;
      rewindAt = performance.now();
      publisher.invalidate();
      scope.postMessage({ type: 'restored', action: 'rewind', bodies: liveInfos(runner.sim.state) });
      postRewindList();
      break;
    }
    case 'setTrails':
      trails.configure(msg.mode, msg.focusId, msg.epoch);
      break;
    case 'setWarp':
      warp = msg.warp;
      if (runner) runner.warp = warp;
      break;
    case 'setPaused':
      paused = msg.paused;
      if (runner) runner.paused = paused || hidden;
      break;
    case 'setHidden':
      hidden = msg.hidden;
      if (runner) runner.paused = paused || hidden;
      break;
    case 'select':
      publisher.select(msg.id);
      break;
    case 'watchOrbits':
      orbitsOn = msg.on;
      break;
    case 'setBody': {
      // Read sim.state each time: restore() replaces the object.
      const s = runner?.sim.state;
      // The body may be gone already (merged, or deleted while this edit was in flight).
      if (!s || !runner || s.indexOf(msg.id) < 0) break;
      undo.record(runner.sim);
      // Each setter validates before writing. An invalid value is a UI bug and stops the simulation (fail),
      // so a mass applied before an invalid radius or speed throws does not matter.
      if (msg.mass !== undefined) s.setMass(msg.id, msg.mass);
      if (msg.radius !== undefined) s.setRadius(msg.id, msg.radius);
      if (msg.locked !== undefined) s.setLocked(msg.id, msg.locked);
      // One parents computation per edit, after the mass change: the speed is relative to the same parent
      // that the hierarchy and inspect messages posted next will show (a velocity does not change parents).
      const parents = publisher.refresh(s);
      // A locked body stays at rest: its speed is not editable (the inspector disables the field).
      if (msg.speed !== undefined && s.locked[s.indexOf(msg.id)] !== 1) {
        const v = velocityForSpeed(s, parents, msg.id, msg.speed);
        s.setVelocity(msg.id, v.vx, v.vy, v.vz);
      }
      break;
    }
    case 'removeBody':
      if (!runner || runner.sim.state.indexOf(msg.id) < 0) break;
      undo.record(runner.sim);
      runner.sim.state.removeById(msg.id);
      scope.postMessage({ type: 'bodyRemoved', id: msg.id });
      publisher.invalidate();
      break;
    case 'undo':
    case 'redo': {
      if (!runner) break;
      const done = msg.type === 'undo' ? undo.undo(runner.sim) : undo.redo(runner.sim);
      let bodies: BodyInfo[] | null = null;
      if (done) {
        trails.reset();
        resetParentHysteresis();
        bodies = liveInfos(runner.sim.state);
        publisher.invalidate();
      }
      scope.postMessage({ type: 'restored', action: msg.type, bodies });
      if (done) postRewindList();
      break;
    }
    case 'addBody': {
      let req: CreateRequest;
      try {
        req = checkCreate(msg);
      } catch (err) {
        // A UI bug: stop the simulation (fail), with a message that says which command was wrong.
        throw new RangeError(`addBody: ${(err as Error).message}`, { cause: err });
      }
      if (!runner) break;
      const s = runner.sim.state;
      const ref = refState(s, req);
      // The reference body is gone (merged, deleted) since the command was sent: ignore it, like a stale id.
      if (!ref) break;
      req = toAbsolute(req, ref);
      const { template: t, position: p } = req;
      const center = dominantBodyAt(s, publisher.parents, p[0], p[1], p[2]);
      let v = resolveVelocity(s, req, center);
      undo.record(runner.sim);
      if (msg.balance === true) v = balanceMomentum(s, t.mass, v);
      const id = s.add({
        x: p[0], y: p[1], z: p[2], vx: v[0], vy: v[1], vz: v[2], mass: t.mass, radius: t.radius, kind: Kind.Massive,
      });
      const name = nextName(t.name, names);
      names.push(name);
      const info: BodyInfo = { id, name, color: t.color, radius: t.radius, star: t.star ?? false, style: t.style };
      infos.set(id, info);
      scope.postMessage({ type: 'bodyAdded', info });
      // The publish that follows every message recomputes the parents, so the new body can be the dominant
      // body for the very next predict or addBody.
      publisher.invalidate();
      break;
    }
    case 'predictPath': {
      startPath(msg.requestId, msg.id);
      break;
    }
    case 'predict': {
      // Predictions are frequent and advisory: invalid input gets an empty answer, not a stopped simulation,
      // and every request is answered so the client's one-in-flight throttle never waits forever.
      let req: CreateRequest;
      try {
        req = checkCreate(msg);
      } catch {
        emptyPrediction(msg.requestId, [0, 0, 0], [0, 0, 0], false);
        break;
      }
      const given: Vec3 = req.velocity === 'circular' ? [0, 0, 0] : req.velocity;
      const ref = runner ? refState(runner.sim.state, req) : null;
      if (!runner || !ref) {
        emptyPrediction(msg.requestId, given, [0, 0, 0], false);
        break;
      }
      const { sim } = runner;
      const s = sim.state;
      req = toAbsolute(req, ref);
      const p = req.position, t = req.template;
      const center = dominantBodyAt(s, publisher.parents, p[0], p[1], p[2]);
      const v = resolveVelocity(s, req, center);
      const c = center === null ? -1 : s.indexOf(center);
      const centerVelocity: Vec3 = c < 0 ? [0, 0, 0] : [s.vx[c], s.vy[c], s.vz[c]];
      let massive = 0;
      for (let i = 0; i < s.count; i++) if (s.kind[i] === Kind.Massive) massive++;
      const settings = predictionSettings({ period: periodAround(s, req, v, center), baseDt, massiveCount: massive });
      if (settings.tooExpensive) {
        emptyPrediction(
          msg.requestId, minus(v, ref.v), minus(centerVelocity, ref.v), true, c < 0 ? null : center, boundAround(s, c, t.mass, p, v),
        );
        break;
      }
      // With balance, on a copy that takes the opposite momentum, as addBody will.
      const base = msg.balance === true ? s.clone() : s;
      const vb = msg.balance === true ? balanceMomentum(base, t.mass, v) : v;
      const bound = boundAround(base, c, t.mass, p, vb);
      const { points, impactId, tracked } = predictTrajectory(
        base,
        { x: p[0], y: p[1], z: p[2], vx: vb[0], vy: vb[1], vz: vb[2], mass: t.mass, radius: t.radius },
        {
          dt: settings.dt, steps: settings.steps, sampleEvery: settings.sampleEvery, softening: sim.softening,
          ...(c < 0 ? {} : { trackId: center! }),
        },
      );
      const centerPoints = tracked ?? new Float64Array(0);
      // Relative to the reference body's state now (a no-op without one).
      if (msg.relativeTo !== undefined) {
        for (const arr of [points, centerPoints]) {
          for (let i = 0; i < arr.length; i += 3) {
            arr[i] -= ref.p[0];
            arr[i + 1] -= ref.p[1];
            arr[i + 2] -= ref.p[2];
          }
        }
      }
      scope.postMessage(
        {
          type: 'prediction', requestId: msg.requestId, velocity: minus(v, ref.v), centerVelocity: minus(centerVelocity, ref.v),
          centerId: c < 0 ? null : center, bound, points, centerPoints, impactId, tooExpensive: false,
        },
        [points.buffer, centerPoints.buffer],
      );
      break;
    }
  }
}

/** The selected body's path being integrated, a slice per tick (see `predictPath`). */
interface PathJob {
  requestId: number;
  id: number;
  parentId: number | null;
  /** The parent's position when the request came: the points are relative to it. */
  parent: Vec3;
  stepper: TrajectoryStepper;
  stepsPerSlice: number;
}
let pathJob: PathJob | null = null;

const postEmptyPath = (requestId: number, id: number) => scope.postMessage({
  type: 'path', requestId, id, parentId: null, points: new Float64Array(0), impactId: null,
});

/** Answers the path in progress, if any, with an empty one (superseded, or the scenario changed). */
function answerPathEmpty(): void {
  if (pathJob) postEmptyPath(pathJob.requestId, pathJob.id);
  pathJob = null;
}

/** Starts answering `predictPath` (see the protocol): the first slice now, the rest in the next ticks. */
function startPath(requestId: number, id: number): void {
  answerPathEmpty();
  const s = runner?.sim.state;
  const i = s ? s.indexOf(id) : -1;
  // A position-locked body has no path: it stays where it is.
  if (!runner || !s || i < 0 || s.kind[i] !== Kind.Massive || s.locked[i] === 1) {
    postEmptyPath(requestId, id);
    return;
  }
  const pid = publisher.parents.get(id) ?? null;
  const p = pid === null ? -1 : s.indexOf(pid);
  const period = p < 0 ? Infinity : orbitPeriod(
    G * (s.mass[i] + s.mass[p]),
    [s.x[i] - s.x[p], s.y[i] - s.y[p], s.z[i] - s.z[p]],
    [s.vx[i] - s.vx[p], s.vy[i] - s.vy[p], s.vz[i] - s.vz[p]],
  );
  let others = 0;
  for (let k = 0; k < s.count; k++) if (s.kind[k] === Kind.Massive && k !== i) others++;
  const settings = predictionSettings({ period, baseDt, massiveCount: others, budget: PATH_WORK_BUDGET, periodDt: true });
  if (settings.tooExpensive) {
    postEmptyPath(requestId, id);
    return;
  }
  const rest = s.clone();
  rest.removeById(id);
  const stepper = new TrajectoryStepper(
    rest,
    {
      x: s.x[i], y: s.y[i], z: s.z[i], vx: s.vx[i], vy: s.vy[i], vz: s.vz[i], mass: s.mass[i], radius: s.radius[i],
    },
    { dt: settings.dt, steps: settings.steps, sampleEvery: settings.sampleEvery, softening: runner.sim.softening },
  );
  pathJob = {
    requestId, id, parentId: p < 0 ? null : pid, parent: p < 0 ? [0, 0, 0] : [s.x[p], s.y[p], s.z[p]], stepper,
    stepsPerSlice: Math.max(1, Math.floor(PATH_SLICE_WORK / pairsPerStep(others))),
  };
  advancePath();
}

/** Integrates one slice of the path in progress (at most PATH_SLICE_WORK pairs); posts it once done. */
function advancePath(): void {
  const job = pathJob;
  if (!job || !job.stepper.advance(job.stepsPerSlice)) return;
  pathJob = null;
  const { points, impactId } = job.stepper.result();
  const [px, py, pz] = job.parent;
  for (let k = 0; k < points.length; k += 3) {
    points[k] -= px;
    points[k + 1] -= py;
    points[k + 2] -= pz;
  }
  scope.postMessage(
    { type: 'path', requestId: job.requestId, id: job.id, parentId: job.parentId, points, impactId }, [points.buffer],
  );
}

/** `bound(id, parentId)` for ParentHysteresis over `state`. */
const boundIn = (state: BodyState) => (id: number, pid: number) => isBound(state, state.indexOf(id), state.indexOf(pid));

/** The state jumped (load, undo, redo, rewind): the parents of the orbit lines and the trails start over. */
function resetParentHysteresis(): void {
  orbitParents.reset();
  trailParents.reset();
  trailRaw = null;
  trailSmoothed = new Map();
}

/** Posts the hierarchy and inspection messages that are due (or forced by an edit). */
function publish(): void {
  if (!runner) return;
  const now = performance.now();
  const { state, time } = runner.sim;
  for (const msg of publisher.publish(state, time, now)) scope.postMessage(msg);
  if (publisher.parents !== trailRaw) {
    // A new recomputation of the Hill parents (publish or an edit's refresh).
    trailRaw = publisher.parents;
    trailSmoothed = trailParents.update(trailRaw, (id) => state.indexOf(id) >= 0, boundIn(state));
  }
  if (orbitsOn && (orbitsForced || (now - orbitsAt >= ORBITS_MS && time !== orbitsTime))) {
    // The parents of the publish just above: at most ORBITS_MS old.
    const shown = orbitParents.update(publisher.parents, (id) => state.indexOf(id) >= 0, boundIn(state));
    scope.postMessage({ type: 'orbits', orbits: computeOrbits(state, shown) });
    orbitsAt = now;
    orbitsTime = time;
  }
  orbitsForced = false;
}

scope.onmessage = (event) => {
  // A prediction changes nothing in the simulation, so it does not force a frame.
  const advisory = event.data.type === 'predict' || event.data.type === 'predictPath';
  if (!advisory) dirty = true;
  if (!advisory && event.data.type !== 'select') orbitsForced = true;
  try {
    handle(event.data);
    publish();
  } catch (err) {
    fail(err);
  }
};

setInterval(() => {
  const now = performance.now();
  const realDt = Math.min((now - last) / 1000, MAX_TICK_S);
  last = now;
  if (!runner) return;
  try {
    runner.tick(realDt);
    trails.endTick();
    advancePath();
    // A snapshot per second of wall time while time runs (not paused or hidden); none at the same instant.
    if (!runner.paused && now - rewindAt >= REWIND_MS) {
      rewindAt = now;
      if (rewind.push(runner.sim)) postRewindList();
    }
    const events = runner.sim.drainEvents();
    if (events.length > 0) {
      scope.postMessage({
        type: 'collisions',
        events: events.map((e) => ({
          x: e.x, y: e.y, z: e.z, nx: e.nx, ny: e.ny, nz: e.nz, energy: e.impactEnergy, impactSpeed: e.impactSpeed,
          survivorId: e.survivorId, absorbedId: e.absorbedId,
        })),
      });
    }
    publish();
    // Paused (or warp 0): nothing moved, so skip the copy and the post until the time or a setting changes.
    if (!dirty && runner.sim.time === lastPostedTime) return;
    dirty = false;
    lastPostedTime = runner.sim.time;
    const frame = packFrame(runner.sim.state, runner.sim.time, runner.achievedWarp, trails.take(), trails.epoch);
    scope.postMessage({ type: 'frame', frame }, frameTransferables(frame));
  } catch (err) {
    fail(err);
  }
}, TICK_MS);
