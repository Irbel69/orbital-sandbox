import { Simulation } from '../physics/simulation';
import { loadScenario } from '../scenarios';
import { velocityForSpeed } from './inspect';
import { frameTransferables, packFrame, type BodyInfo, type FromWorker, type ToWorker } from './protocol';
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
    runner.sim.drainEvents();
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
