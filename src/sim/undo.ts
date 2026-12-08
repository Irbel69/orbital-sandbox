import type { Simulation } from '../physics/simulation';
import { packState, restoreState, type PackedState } from './rewind';

/** Undo depth. */
export const UNDO_LIMIT = 30;

/**
 * Undo and redo of user edits, as whole packed states (`packState`: massive bodies and clock, no debris).
 * `record` before every edit; `undo` restores the state right before the last edit (its simulated time
 * too) and keeps the current one for `redo`. A new edit clears the redo stack.
 */
export class UndoStack {
  private readonly undos: PackedState[] = [];
  private readonly redos: PackedState[] = [];

  constructor(readonly limit = UNDO_LIMIT) {}

  get canUndo(): boolean {
    return this.undos.length > 0;
  }

  get canRedo(): boolean {
    return this.redos.length > 0;
  }

  /** The state before an edit. */
  record(sim: Simulation): void {
    this.undos.push(packState(sim));
    if (this.undos.length > this.limit) this.undos.shift();
    this.redos.length = 0;
  }

  /** Restores the state before the last edit; false (nothing changed) if there is none. */
  undo(sim: Simulation): boolean {
    return this.move(sim, this.undos, this.redos);
  }

  /** Restores the state the last undo left; false (nothing changed) if there is none. */
  redo(sim: Simulation): boolean {
    return this.move(sim, this.redos, this.undos);
  }

  clear(): void {
    this.undos.length = 0;
    this.redos.length = 0;
  }

  private move(sim: Simulation, from: PackedState[], to: PackedState[]): boolean {
    const target = from.pop();
    if (!target) return false;
    to.push(packState(sim));
    if (to.length > this.limit) to.shift();
    restoreState(sim, target);
    return true;
  }
}
