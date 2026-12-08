import { describe, expect, it } from 'vitest';
import { Simulation } from '../physics/simulation';
import { UndoStack } from './undo';

function sim3() {
  const sim = new Simulation({ dt: 60, seed: 1 });
  for (let k = 0; k < 3; k++) sim.state.add({ x: k * 1e9, y: 0, z: 0, vx: 0, vy: 1e3, vz: 0, mass: 1e24, radius: 1e6 });
  return sim;
}
const ids = (sim: Simulation) => Array.from(sim.state.id.subarray(0, sim.state.count));

describe('UndoStack', () => {
  it('undoes an edit to the state right before it, and redoes it', () => {
    const sim = sim3();
    const u = new UndoStack();
    sim.advance(3600);
    const t0 = sim.time;
    const removed = sim.state.id[1];
    u.record(sim);
    sim.state.removeById(removed);
    sim.advance(3600);
    expect(u.canUndo).toBe(true);
    expect(u.undo(sim)).toBe(true);
    expect(sim.time).toBe(t0);
    expect(ids(sim)).toContain(removed);
    expect(u.canRedo).toBe(true);
    expect(u.redo(sim)).toBe(true);
    expect(ids(sim)).not.toContain(removed);
    expect(sim.time).toBe(t0 + 3600);
    expect(u.redo(sim)).toBe(false);
  });

  it('keeps several edits at the same simulated time (paused), in order', () => {
    const sim = sim3();
    const u = new UndoStack();
    const [a, b] = ids(sim);
    u.record(sim);
    sim.state.removeById(a);
    u.record(sim);
    sim.state.removeById(b);
    expect(ids(sim)).toHaveLength(1);
    u.undo(sim);
    expect(ids(sim)).toHaveLength(2);
    u.undo(sim);
    expect(ids(sim)).toHaveLength(3);
    expect(u.undo(sim)).toBe(false);
    u.redo(sim);
    u.redo(sim);
    expect(ids(sim)).toHaveLength(1);
  });

  it('a new edit clears redo; the stack keeps at most 30 entries', () => {
    const sim = sim3();
    const u = new UndoStack();
    u.record(sim);
    sim.state.setMass(sim.state.id[0], 2e24);
    u.undo(sim);
    expect(u.canRedo).toBe(true);
    u.record(sim);
    expect(u.canRedo).toBe(false);
    const big = new UndoStack(30);
    for (let k = 0; k < 40; k++) big.record(sim);
    let n = 0;
    while (big.undo(sim)) n++;
    expect(n).toBe(30);
  });

  it('never reuses an id handed out after the snapshot', () => {
    const sim = sim3();
    const u = new UndoStack();
    u.record(sim);
    const added = sim.state.add({ x: 5e9, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1, radius: 1 });
    u.undo(sim);
    expect(ids(sim)).not.toContain(added);
    const next = sim.state.add({ x: 6e9, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1, radius: 1 });
    expect(next).toBeGreaterThan(added);
  });
});
