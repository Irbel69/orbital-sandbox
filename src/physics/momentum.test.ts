import { describe, expect, it } from 'vitest';
import { linearMomentum } from './diagnostics';
import { balanceMomentum } from './momentum';
import { BodyState, Kind } from './state';

function system(): BodyState {
  const s = new BodyState();
  s.add({ x: 0, y: 0, z: 0, vx: 3, vy: -1, vz: 0, mass: 2e30, radius: 7e8 });
  s.add({ x: 1.5e11, y: 0, z: 0, vx: 3, vy: 3e4, vz: 0, mass: 6e24, radius: 6.4e6 });
  s.add({ x: 1e11, y: 0, z: 0, vx: 7, vy: 0, vz: 0, mass: 0, radius: 1, kind: Kind.Test });
  return s;
}

const totalMass = (s: BodyState) => {
  let m = 0;
  for (let i = 0; i < s.count; i++) if (s.kind[i] === Kind.Massive && !s.locked[i]) m += s.mass[i];
  return m;
};

describe('balanceMomentum', () => {
  it('keeps the barycentre velocity of the whole system when a body is added', () => {
    const s = system();
    const M = totalMass(s);
    const P0 = linearMomentum(s);
    const V = P0.map((p) => p / M);
    const m = 2e30;
    const v = balanceMomentum(s, m, [0, 4e4, 1e3]);
    s.add({ x: 3e11, y: 0, z: 0, vx: v[0], vy: v[1], vz: v[2], mass: m, radius: 7e8 });
    const P = linearMomentum(s);
    for (let k = 0; k < 3; k++) {
      // Rounding only: |P| is ~1e35 kg·m/s, so a relative 1e-12 of the largest momentum.
      expect(Math.abs(P[k] - (M + m) * V[k])).toBeLessThan(1e-12 * m * 4e4);
    }
  });

  it('keeps the new body’s velocity relative to every other body, debris included', () => {
    const s = system();
    const before = [0, 1, 2].map((i) => [s.vx[i], s.vy[i], s.vz[i]]);
    const given: [number, number, number] = [0, 4e4, 1e3];
    const v = balanceMomentum(s, 2e30, given);
    for (let i = 0; i < 3; i++) {
      const relBefore = [given[0] - before[i][0], given[1] - before[i][1], given[2] - before[i][2]];
      const relAfter = [v[0] - s.vx[i], v[1] - s.vy[i], v[2] - s.vz[i]];
      for (let k = 0; k < 3; k++) expect(relAfter[k]).toBeCloseTo(relBefore[k], 6);
    }
  });

  it('leaves locked bodies at rest and out of the balance', () => {
    const s = system();
    s.setLocked(s.id[0], true);
    const v = balanceMomentum(s, 6e24, [0, 1e4, 0]);
    expect([s.vx[0], s.vy[0], s.vz[0]]).toEqual([0, 0, 0]);
    // Only the Earth is free: the new body and the Earth share the momentum like a two-body system.
    expect(6e24 * (v[1] - 3e4) + 6e24 * (s.vy[1] - 3e4)).toBeCloseTo(0, -10);
  });

  it('changes nothing without a free massive body', () => {
    const s = new BodyState();
    s.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1, radius: 1, locked: true });
    expect(balanceMomentum(s, 1, [1, 2, 3])).toEqual([1, 2, 3]);
  });
});
