import { computeParents } from '../physics/hill';
import type { BodyState } from '../physics/state';
import { hierarchyOf, inspectBody, sameHierarchy, type HierarchyEntry, type Parents } from './inspect';
import type { FromWorker } from './protocol';

export interface PublisherOptions {
  /** Wall-clock ms between hierarchy recomputations (O(n²) in massive bodies). Default 500. */
  hierarchyMs?: number;
  /** Wall-clock ms between inspect messages. Default 250. */
  inspectMs?: number;
}

/**
 * Decides which low-rate messages the worker posts: `hierarchy` (recomputed at most every `hierarchyMs`,
 * posted only when it changed) and `inspect` for the selected body (every `inspectMs` while the simulated
 * time moves). `invalidate()` after an edit makes the next publish recompute and post at once.
 */
export class LivePublisher {
  private selected: number | null = null;
  /** The selection changed: post inspect (possibly null) on the next publish. */
  private selectionChanged = false;
  private latestParents: Parents = new Map();
  private lastEntries: HierarchyEntry[] | null = null;
  private hierarchyAt = -Infinity;
  private inspectAt = -Infinity;
  private inspectSimTime = NaN;
  private forced = true;
  private readonly hierarchyMs: number;
  private readonly inspectMs: number;

  constructor(opts: PublisherOptions = {}) {
    this.hierarchyMs = opts.hierarchyMs ?? 500;
    this.inspectMs = opts.inspectMs ?? 250;
  }

  get selectedId(): number | null {
    return this.selected;
  }

  /** The parents from the last recomputation (empty before the first publish). */
  get parents(): Parents {
    return this.latestParents;
  }

  select(id: number | null): void {
    this.selected = id;
    this.selectionChanged = true;
  }

  /** The bodies were edited or removed: recompute and post on the next publish. */
  invalidate(): void {
    this.forced = true;
  }

  /** A new scenario: forget the selection and the last hierarchy posted. */
  reset(): void {
    this.selected = null;
    this.selectionChanged = false;
    this.latestParents = new Map();
    this.lastEntries = null;
    this.forced = true;
  }

  /** The messages due at wall time `now` (ms) for state `s` at simulated time `simTime`. */
  publish(s: BodyState, simTime: number, now: number): FromWorker[] {
    const out: FromWorker[] = [];
    if (this.forced || now - this.hierarchyAt >= this.hierarchyMs) {
      this.latestParents = computeParents(s);
      this.hierarchyAt = now;
      const entries = hierarchyOf(this.latestParents);
      if (!this.lastEntries || !sameHierarchy(entries, this.lastEntries)) {
        out.push({ type: 'hierarchy', entries });
        this.lastEntries = entries;
      }
    }
    const due = now - this.inspectAt >= this.inspectMs && simTime !== this.inspectSimTime;
    if (this.selectionChanged || (this.selected !== null && (this.forced || due))) {
      const data = this.selected === null ? null : inspectBody(s, this.latestParents, this.selected);
      out.push({ type: 'inspect', data });
      if (!data) this.selected = null;
      this.inspectAt = now;
      this.inspectSimTime = simTime;
    }
    this.selectionChanged = false;
    this.forced = false;
    return out;
  }
}
