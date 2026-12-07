import { describe, expect, it } from 'vitest';
import { G } from './constants';
import { computeAccelerations } from './gravity';
import { BodyState, Kind, type BodyInit } from './state';

const at = (x: number, mass: number, kind: BodyInit['kind'] = Kind.Massive): BodyInit => ({
  x, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass, radius: 1, kind,
});

describe('computeAccelerations', () => {
  it("matches Newton's law and the third law for two bodies", () => {
    const s = new BodyState();
    s.add(at(0, 1e24));
    s.add(at(1e7, 2e22));
    computeAccelerations(s);
    expect(s.ax[0] / ((G * 2e22) / 1e14)).toBeCloseTo(1, 12);
    expect(s.ax[1] / ((-G * 1e24) / 1e14)).toBeCloseTo(1, 12);
    expect(s.ay[0]).toBe(0);
    expect(s.az[1]).toBe(0);
    expect(Math.abs(1e24 * s.ax[0] + 2e22 * s.ax[1]) / (1e24 * s.ax[0])).toBeLessThan(1e-14);
    expect(s.accValid).toBe(true);
  });

  it('test particles feel gravity but exert none, and ignore each other', () => {
    const s = new BodyState();
    s.add(at(0, 1e24));
    s.add(at(1e7, 0, Kind.Test));
    s.add(at(2e7, 0, Kind.Test));
    computeAccelerations(s);
    expect(s.ax[0]).toBe(0);
    expect(s.ax[1] / ((-G * 1e24) / 1e14)).toBeCloseTo(1, 12);
    expect(s.ax[2] / ((-G * 1e24) / 4e14)).toBeCloseTo(1, 12);
  });

  it('softening caps the force at short range', () => {
    const s = new BodyState();
    s.add(at(0, 1e24));
    s.add(at(1e7, 1));
    const eps = 1e7;
    computeAccelerations(s, eps);
    const expected = (G * 1e24 * 1e7) / (1e14 + eps * eps) ** 1.5;
    expect(s.ax[1] / -expected).toBeCloseTo(1, 12);
  });
});
