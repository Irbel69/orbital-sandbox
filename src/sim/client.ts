import { alphaFor, interpolateFrames, type RenderFrame } from './interpolate';
import type { FrameSnapshot, FromWorker, LoadedMessage, ToWorker } from './protocol';

/** Main-thread side of the simulation worker: sends commands, keeps the last two frames and interpolates them. */
export class SimClient {
  onLoaded: ((msg: LoadedMessage) => void) | null = null;
  latest: FrameSnapshot | null = null;
  private prev: FrameSnapshot | null = null;
  private prevAt = 0;
  private latestAt = 0;
  private readonly worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

  constructor() {
    this.worker.onmessage = (event: MessageEvent<FromWorker>) => {
      const msg = event.data;
      if (msg.type === 'loaded') {
        this.prev = null;
        this.latest = null;
        this.onLoaded?.(msg);
        return;
      }
      this.prev = this.latest;
      this.prevAt = this.latestAt;
      this.latest = msg.frame;
      this.latestAt = performance.now();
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

  dispose(): void {
    this.worker.terminate();
  }
}
