import { alphaFor, interpolateFrames, type RenderFrame } from './interpolate';
import type { HierarchyEntry, InspectData } from './inspect';
import type { FrameSnapshot, FromWorker, LoadedMessage, ToWorker } from './protocol';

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
  latest: FrameSnapshot | null = null;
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

  constructor() {
    this.worker.onmessage = (event: MessageEvent<FromWorker>) => {
      const msg = event.data;
      switch (msg.type) {
        case 'loaded':
          this.prev = null;
          this.latest = null;
          this.parents = new Map();
          this.onLoaded?.(msg);
          break;
        case 'frame':
          this.prev = this.latest;
          this.prevAt = this.latestAt;
          this.latest = msg.frame;
          this.latestAt = performance.now();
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
        case 'error':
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
    this.worker.terminate();
  }
}
