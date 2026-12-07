import { alphaFor, interpolateFrames, type RenderFrame } from './interpolate';
import type { FrameSnapshot, FromWorker, LoadedMessage, ToWorker } from './protocol';

/** Main-thread side of the simulation worker: sends commands, keeps the last two frames and interpolates them. */
export class SimClient {
  onLoaded: ((msg: LoadedMessage) => void) | null = null;
  /** The worker reported an error, failed to load, or sent a message that could not be read. */
  onError: ((message: string) => void) | null = null;
  latest: FrameSnapshot | null = null;
  private prev: FrameSnapshot | null = null;
  private prevAt = 0;
  private latestAt = 0;
  private readonly worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

  constructor() {
    this.worker.onmessage = (event: MessageEvent<FromWorker>) => {
      const msg = event.data;
      switch (msg.type) {
        case 'loaded':
          this.prev = null;
          this.latest = null;
          this.onLoaded?.(msg);
          break;
        case 'frame':
          this.prev = this.latest;
          this.prevAt = this.latestAt;
          this.latest = msg.frame;
          this.latestAt = performance.now();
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
    return interpolateFrames(this.prev, this.latest, alphaFor(now, this.prevAt, this.latestAt));
  }

  /** Terminates the worker; no callback fires afterwards. */
  dispose(): void {
    this.worker.onmessage = null;
    this.worker.onerror = null;
    this.worker.onmessageerror = null;
    this.onLoaded = null;
    this.onError = null;
    this.worker.terminate();
  }
}
