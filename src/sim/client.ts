import { alphaFor, interpolateFrames, type RenderFrame } from './interpolate';
import type { HierarchyEntry, InspectData } from './inspect';
import type { OrbitInfo } from './orbits';
import { PredictionThrottle } from './prediction';
import type { TemplateId } from '../scenarios/templates';
import type {
  BodyInfo, CollisionInfo, FrameSnapshot, FromWorker, LoadedMessage, RestoreAction, ToWorker, Vec3,
} from './protocol';
import type { RewindEntryInfo } from './rewind';
import type { SceneDoc, SceneView } from './sceneDoc';

type PredictRequest = Extract<ToWorker, { type: 'predict' }>;
type PathRequest = Extract<ToWorker, { type: 'predictPath' }>;
export type PredictionMessage = Extract<FromWorker, { type: 'prediction' }>;
export type PathMessage = Extract<FromWorker, { type: 'path' }>;

/**
 * Main-thread side of the simulation worker: sends commands, keeps the last two frames and interpolates
 * them, each body relative to its parent in the latest hierarchy.
 */
export class SimClient {
  onLoaded: ((msg: LoadedMessage) => void) | null = null;
  /** The worker reported an error, failed to load, or sent a message that could not be read. */
  onError: ((message: string) => void) | null = null;
  /** Every massive body and its parent; sent when the hierarchy changes. */
  onHierarchy: ((entries: HierarchyEntry[]) => void) | null = null;
  /** Data for the selected body, or null once it is gone (or after `select` null). */
  onInspect: ((data: InspectData | null) => void) | null = null;
  /** A body deleted by a removeBody command. */
  onBodyRemoved: ((id: number) => void) | null = null;
  /** A body created by an addBody command. */
  onBodyAdded: ((info: BodyInfo) => void) | null = null;
  /** A fresh prediction (stale ones, older than one delivered or than `cancelPrediction`, are dropped). */
  onPrediction: ((msg: PredictionMessage) => void) | null = null;
  /** A fresh predicted path of an existing body (stale ones are dropped). */
  onPath: ((msg: PathMessage) => void) | null = null;
  /** Merges since the last worker tick. */
  onCollisions: ((events: CollisionInfo[]) => void) | null = null;
  /** Masses and orbits of the massive bodies, while `watchOrbits` is on. */
  onOrbits: ((orbits: OrbitInfo[]) => void) | null = null;
  /**
   * The answer to undo, redo or a rewind (after which the worker is paused): the bodies that exist now, or
   * null if nothing changed.
   */
  onRestored: ((action: RestoreAction, bodies: BodyInfo[] | null) => void) | null = null;
  /** The rewind entries, oldest first (after a load, a rewind, and each snapshot). */
  onRewindList: ((entries: RewindEntryInfo[]) => void) | null = null;
  /** The trail points that came with a frame (see `FrameSnapshot.trail`), with their epoch. */
  onTrail: ((records: Float64Array, epoch: number) => void) | null = null;
  latest: FrameSnapshot | null = null;
  /** The state jumped (undo, redo): the next frame is not blended with the one before. */
  private jumped = false;
  private prev: FrameSnapshot | null = null;
  /** Body id → parent id from the latest hierarchy: frames are blended relative to the parent. */
  private parents = new Map<number, number | null>();
  private prevAt = 0;
  private latestAt = 0;
  /** performance.now() when `latest` arrived (0 before the first frame). */
  get latestReceivedAt(): number {
    return this.latestAt;
  }
  private readonly worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  /** At most one prediction in flight; the latest request waits for it. */
  private readonly predictions = new PredictionThrottle<PredictRequest>((req) => this.send(req));
  /** The same for the selected body's path, apart, so the two never hold each other up. */
  private readonly paths = new PredictionThrottle<PathRequest>((req) => this.send(req));
  /** `requestDoc` answers awaited, by request id. */
  private readonly docRequests = new Map<number, { resolve: (d: SceneDoc) => void; reject: (e: Error) => void }>();
  private nextDocRequest = 1;

  constructor() {
    this.worker.onmessage = (event: MessageEvent<FromWorker>) => {
      const msg = event.data;
      switch (msg.type) {
        case 'loaded':
          this.predictions.reset();
          this.paths.reset();
          this.prev = null;
          this.latest = null;
          this.parents = new Map();
          this.onLoaded?.(msg);
          break;
        case 'frame':
          this.prev = this.jumped ? null : this.latest;
          this.jumped = false;
          this.prevAt = this.latestAt;
          this.latest = msg.frame;
          this.latestAt = performance.now();
          if (msg.frame.trail.length > 0) this.onTrail?.(msg.frame.trail, msg.frame.trailEpoch);
          break;
        case 'hierarchy':
          this.parents = new Map(msg.entries);
          this.onHierarchy?.(msg.entries);
          break;
        case 'inspect':
          this.onInspect?.(msg.data);
          break;
        case 'bodyRemoved':
          this.onBodyRemoved?.(msg.id);
          break;
        case 'bodyAdded':
          this.onBodyAdded?.(msg.info);
          break;
        case 'prediction':
          if (this.predictions.receive(msg.requestId)) this.onPrediction?.(msg);
          break;
        case 'path':
          if (this.paths.receive(msg.requestId)) this.onPath?.(msg);
          break;
        case 'collisions':
          this.onCollisions?.(msg.events);
          break;
        case 'restored':
          if (msg.bodies) this.jumped = true;
          this.onRestored?.(msg.action, msg.bodies);
          break;
        case 'orbits':
          this.onOrbits?.(msg.orbits);
          break;
        case 'rewindList':
          this.onRewindList?.(msg.entries);
          break;
        case 'doc': {
          const pending = this.docRequests.get(msg.requestId);
          this.docRequests.delete(msg.requestId);
          if (msg.doc) pending?.resolve(msg.doc);
          else pending?.reject(new Error('No scene is loaded.'));
          break;
        }
        case 'error':
          // The simulation stopped; a prediction or document request in flight may never be answered.
          this.predictions.reset();
          this.paths.reset();
          this.rejectDocRequests(msg.message);
          this.onError?.(msg.message);
          break;
      }
    };
    this.worker.onerror = (event: ErrorEvent) => {
      event.preventDefault();
      this.onError?.(event.message || 'The simulation worker failed to start.');
    };
    this.worker.onmessageerror = () => {
      this.onError?.('A message from the simulation worker could not be read.');
    };
  }

  send(msg: ToWorker): void {
    this.worker.postMessage(msg);
  }

  /**
   * Requests a trajectory prediction for a body from `template` at `position` with `velocity`. Sent at once
   * if none is in flight, else held (replacing any held request). Returns the request id. With
   * `relativeTo`, position, velocity and the answer are relative to that body (see the protocol).
   */
  predict(
    template: TemplateId, position: Vec3, velocity: Vec3 | 'circular', relativeTo?: number, balance = false,
  ): number {
    return this.predictions.request((requestId) => ({
      type: 'predict', requestId, template, position, velocity, ...(relativeTo === undefined ? {} : { relativeTo }),
      ...(balance ? { balance: true } : {}),
    }));
  }

  /** Requests the predicted path of body `id` (one in flight; a newer request replaces a held one). */
  predictPath(id: number): void {
    this.paths.request((requestId) => ({ type: 'predictPath', requestId, id }));
  }

  /** The current scene as a document (massive bodies, no debris), with `view`. */
  requestDoc(view?: SceneView): Promise<SceneDoc> {
    const requestId = this.nextDocRequest++;
    return new Promise((resolve, reject) => {
      this.docRequests.set(requestId, { resolve, reject });
      this.send({ type: 'requestDoc', requestId, ...(view ? { view } : {}) });
    });
  }

  private rejectDocRequests(message: string): void {
    for (const r of this.docRequests.values()) r.reject(new Error(message));
    this.docRequests.clear();
  }

  /** Aiming ended: drop the held request and ignore answers to the requests made so far. */
  cancelPrediction(): void {
    this.predictions.cancel();
  }

  /** Positions to draw at wall time `now` (ms), or null before the first frame. */
  sample(now: number): RenderFrame | null {
    if (!this.latest) return null;
    return interpolateFrames(this.prev, this.latest, alphaFor(now, this.prevAt, this.latestAt), this.parents);
  }

  /** Terminates the worker; no callback fires afterwards. */
  dispose(): void {
    this.worker.onmessage = null;
    this.worker.onerror = null;
    this.worker.onmessageerror = null;
    this.onLoaded = null;
    this.onError = null;
    this.onHierarchy = null;
    this.onInspect = null;
    this.onBodyRemoved = null;
    this.onBodyAdded = null;
    this.onPrediction = null;
    this.onCollisions = null;
    this.onPath = null;
    this.onOrbits = null;
    this.onRestored = null;
    this.onRewindList = null;
    this.onTrail = null;
    this.rejectDocRequests('The simulation was closed.');
    this.worker.terminate();
  }
}
