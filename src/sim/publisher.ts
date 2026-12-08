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
  /** Simulated time of the last recomputation: while it stands still, positions have not moved. */
  private hierarchySimTime = NaN;
  /** Parents were computed (by publish or refresh) but not yet compared with what was posted. */
  private parentsUnposted = false;
  private inspectAt = -Infinity;
  private inspectSimTime = NaN;
  private forced = true;
  /** Post inspect on the next publish even if it is not due (after refresh). */
  private inspectForced = false;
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

  /**
   * Recomputes the parents now, for an edit that needs them (a speed relative to the parent). Call it after
   * every change to masses or positions of that edit. The next publish posts the hierarchy (if changed) and
   * the inspection from these same parents without computing them again.
   */
  refresh(s: BodyState): Parents {
    this.latestParents = computeParents(s);
    this.parentsUnposted = true;
    this.inspectForced = true;
    return this.latestParents;
  }

  /** A new scenario: forget the selection and the last hierarchy posted. */
  reset(): void {
    this.selected = null;
    this.selectionChanged = false;
    this.latestParents = new Map();
    this.lastEntries = null;
    this.parentsUnposted = false;
    this.inspectForced = false;
    this.forced = true;
  }

  /** The messages due at wall time `now` (ms) for state `s` at simulated time `simTime`. */
  publish(s: BodyState, simTime: number, now: number): FromWorker[] {
    const out: FromWorker[] = [];
    // Timed recomputes are skipped while paused or hidden: nothing moved. Forced ones (edits) still run.
    const timed = now - this.hierarchyAt >= this.hierarchyMs && simTime !== this.hierarchySimTime;
    const forceInspect = this.forced || this.inspectForced;
    if (this.forced || (timed && !this.parentsUnposted)) {
      this.latestParents = computeParents(s);
      this.parentsUnposted = true;
    }
    if (this.parentsUnposted) {
      this.hierarchyAt = now;
      this.hierarchySimTime = simTime;
      this.parentsUnposted = false;
      const entries = hierarchyOf(s, this.latestParents);
      if (!this.lastEntries || !sameHierarchy(entries, this.lastEntries)) {
        out.push({ type: 'hierarchy', entries });
        this.lastEntries = entries;
      }
    }
    const due = now - this.inspectAt >= this.inspectMs && simTime !== this.inspectSimTime;
    if (this.selectionChanged || (this.selected !== null && (forceInspect || due))) {
      const data = this.selected === null ? null : inspectBody(s, this.latestParents, this.selected);
      out.push({ type: 'inspect', data });
      if (!data) this.selected = null;
      this.inspectAt = now;
      this.inspectSimTime = simTime;
    }
    this.selectionChanged = false;
    this.forced = false;
    this.inspectForced = false;
    return out;
  }
}
