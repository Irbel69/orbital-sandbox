import { G } from '../physics/constants';
import { predictTrajectory } from '../physics/predict';
import { Simulation } from '../physics/simulation';
import { Kind, type BodyState } from '../physics/state';
import { loadScenario } from '../scenarios';
import { nextName, templateById, type BodyTemplate, type TemplateId } from '../scenarios/templates';
import { circularVelocity, dominantBodyAt, velocityForSpeed } from './inspect';
import { orbitPeriod, predictionSettings } from './prediction';
import {
  frameTransferables, packFrame, type BodyInfo, type FromWorker, type ToWorker, type Vec3,
} from './protocol';
import { LivePublisher } from './publisher';
import { SimRunner } from './runner';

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
/** Every name given in this scenario, including bodies since removed, so new names are never reused. */
let names: string[] = [];

function requireTemplate(id: TemplateId): BodyTemplate {
  const t = templateById(id);
  if (!t) throw new RangeError(`unknown template ${String(id)}`);
  return t;
}

/** The new body's velocity: as given, or circular around the dominant body (from the published parents). */
function resolveVelocity(s: BodyState, t: BodyTemplate, p: Vec3, velocity: Vec3 | 'circular'): Vec3 {
  if (velocity !== 'circular') return [velocity[0], velocity[1], velocity[2]];
  const center = dominantBodyAt(s, publisher.parents, p[0], p[1], p[2]);
  const v = circularVelocity(s, publisher.parents, center, p[0], p[1], p[2], t.mass);
  return [v.vx, v.vy, v.vz];
}

/** The period of the new body around the dominant body at its position, or Infinity (unbound, none). */
function periodAround(s: BodyState, t: BodyTemplate, p: Vec3, v: Vec3): number {
  const center = dominantBodyAt(s, publisher.parents, p[0], p[1], p[2]);
  const c = center === null ? -1 : s.indexOf(center);
  if (c < 0) return Infinity;
  return orbitPeriod(
    G * (s.mass[c] + t.mass),
    [p[0] - s.x[c], p[1] - s.y[c], p[2] - s.z[c]],
    [v[0] - s.vx[c], v[1] - s.vy[c], v[2] - s.vz[c]],
  );
}

/** Reports an error to the main thread and stops the simulation, so a broken state is not stepped again. */
function fail(err: unknown): void {
  runner = null;
  const message = err instanceof Error ? err.message : String(err);
  scope.postMessage({ type: 'error', message });
}

function handle(msg: ToWorker): void {
  switch (msg.type) {
    case 'load': {
      const scenario = loadScenario(msg.scenario);
      const sim = new Simulation({ dt: scenario.dt, softening: scenario.softening });
      baseDt = scenario.dt;
      names = scenario.bodies.map((b) => b.name);
      const bodies: BodyInfo[] = scenario.bodies.map((b) => ({
        id: sim.state.add(b),
        name: b.name,
        color: b.color,
        radius: b.radius,
        star: b.star ?? false,
      }));
      runner = new SimRunner(sim, {
        budgetMs: STEP_BUDGET_MS, now: () => performance.now(), baseDt: scenario.dt, nominalTickS: TICK_MS / 1000,
      });
      runner.warp = warp;
      runner.paused = paused || hidden;
      publisher.reset();
      const focus = bodies.find((b) => b.name === scenario.initialView.focus) ?? bodies[0];
      scope.postMessage({
        type: 'loaded', bodies, initialFocusId: focus.id, initialDistance: scenario.initialView.distance,
      });
      break;
    }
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
    case 'setBody': {
      // Read sim.state each time: restore() replaces the object.
      const s = runner?.sim.state;
      // The body may be gone already (merged, or deleted while this edit was in flight).
      if (!s || s.indexOf(msg.id) < 0) break;
      // Each setter validates before writing. An invalid value is a UI bug and stops the simulation (fail),
      // so a mass applied before an invalid radius or speed throws does not matter.
      if (msg.mass !== undefined) s.setMass(msg.id, msg.mass);
      if (msg.radius !== undefined) s.setRadius(msg.id, msg.radius);
      // One parents computation per edit, after the mass change: the speed is relative to the same parent
      // that the hierarchy and inspect messages posted next will show (a velocity does not change parents).
      const parents = publisher.refresh(s);
      if (msg.speed !== undefined) {
        const v = velocityForSpeed(s, parents, msg.id, msg.speed);
        s.setVelocity(msg.id, v.vx, v.vy, v.vz);
      }
      break;
    }
    case 'removeBody':
      if (runner?.sim.state.removeById(msg.id)) {
        scope.postMessage({ type: 'bodyRemoved', id: msg.id });
        publisher.invalidate();
      }
      break;
    case 'addBody': {
      const t = requireTemplate(msg.template);
      if (!runner) break;
      const s = runner.sim.state;
      const p = msg.position;
      const v = resolveVelocity(s, t, p, msg.velocity);
      // add() validates: a non-finite position or velocity throws, which stops the simulation (a UI bug).
      const id = s.add({
        x: p[0], y: p[1], z: p[2], vx: v[0], vy: v[1], vz: v[2], mass: t.mass, radius: t.radius, kind: Kind.Massive,
      });
      const name = nextName(t.name, names);
      names.push(name);
      const info: BodyInfo = { id, name, color: t.color, radius: t.radius, star: t.star ?? false, style: t.style };
      scope.postMessage({ type: 'bodyAdded', info });
      publisher.invalidate();
      break;
    }
    case 'predict': {
      const t = requireTemplate(msg.template);
      const p = msg.position;
      if (!runner) {
        // Always answer, so the client's one-in-flight throttle never waits forever.
        const v: Vec3 = msg.velocity === 'circular' ? [0, 0, 0] : msg.velocity;
        scope.postMessage({ type: 'prediction', requestId: msg.requestId, velocity: v, points: new Float64Array(0), impactId: null });
        break;
      }
      const { sim } = runner;
      const s = sim.state;
      const v = resolveVelocity(s, t, p, msg.velocity);
      let massive = 0;
      for (let i = 0; i < s.count; i++) if (s.kind[i] === Kind.Massive) massive++;
      const settings = predictionSettings({ period: periodAround(s, t, p, v), baseDt, massiveCount: massive });
      const { points, impactId } = predictTrajectory(
        s,
        { x: p[0], y: p[1], z: p[2], vx: v[0], vy: v[1], vz: v[2], mass: t.mass, radius: t.radius },
        { ...settings, softening: sim.softening },
      );
      scope.postMessage(
        { type: 'prediction', requestId: msg.requestId, velocity: v, points, impactId },
        [points.buffer],
      );
      break;
    }
  }
}

/** Posts the hierarchy and inspection messages that are due (or forced by an edit). */
function publish(): void {
  if (!runner) return;
  for (const msg of publisher.publish(runner.sim.state, runner.sim.time, performance.now())) scope.postMessage(msg);
}

scope.onmessage = (event) => {
  dirty = true;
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
    const events = runner.sim.drainEvents();
    if (events.length > 0) {
      scope.postMessage({
        type: 'collisions',
        events: events.map((e) => ({
          x: e.x, y: e.y, z: e.z, energy: e.impactEnergy, survivorId: e.survivorId, absorbedId: e.absorbedId,
        })),
      });
    }
    publish();
    // Paused (or warp 0): nothing moved, so skip the copy and the post until the time or a setting changes.
    if (!dirty && runner.sim.time === lastPostedTime) return;
    dirty = false;
    lastPostedTime = runner.sim.time;
    const frame = packFrame(runner.sim.state, runner.sim.time, runner.achievedWarp);
    scope.postMessage({ type: 'frame', frame }, frameTransferables(frame));
  } catch (err) {
    fail(err);
  }
}, TICK_MS);
