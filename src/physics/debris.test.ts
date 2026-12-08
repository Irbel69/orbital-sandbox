import { describe, expect, it } from 'vitest';
import type { CollisionEvent } from './collisions';
import { G } from './constants';
import { DEFAULT_DEBRIS, expireDebris, spawnDebris } from './debris';
import { mulberry32 } from './rng';
import { BodyState, Kind } from './state';

function setup() {
  const s = new BodyState();
  const id = s.add({ x: 0, y: 0, z: 0, vx: 1000, vy: 0, vz: 0, mass: 6e24, radius: 6.4e6 });
  const ev = (energy: number): CollisionEvent => ({
    survivorId: id, absorbedId: 999, nx: 1, ny: 0, nz: 0, impactSpeed: 1e4, impactEnergy: energy, x: 6.4e6, y: 0, z: 0,
  });
  return { s, ev };
}

describe('debris', () => {
  it('spawns nothing below the energy threshold', () => {
    const { s, ev } = setup();
    expect(spawnDebris(s, ev(DEFAULT_DEBRIS.energyThreshold / 2), 0, mulberry32(1))).toBe(0);
    expect(s.count).toBe(1);
  });

  it('spawns test particles in a cone at about escape speed', () => {
    const { s, ev } = setup();
    const n = spawnDebris(s, ev(DEFAULT_DEBRIS.energyThreshold * 100), 42, mulberry32(1));
    expect(n).toBe(64 * 3);
    expect(s.count).toBe(1 + n);
    const vesc = Math.sqrt((2 * G * 6e24) / 6.4e6);
    for (let i = 1; i < s.count; i++) {
      expect(s.kind[i]).toBe(Kind.Test);
      expect(s.mass[i]).toBe(0);
      expect(s.born[i]).toBe(42);
      const r = Math.hypot(s.x[i], s.y[i], s.z[i]);
      expect(Math.acos(s.x[i] / r)).toBeLessThanOrEqual(DEFAULT_DEBRIS.coneAngle + 1e-9);
      const speed = Math.hypot(s.vx[i] - 1000, s.vy[i], s.vz[i]) / vesc;
      expect(speed).toBeGreaterThanOrEqual(0.8 - 1e-12);
      expect(speed).toBeLessThanOrEqual(1.2 + 1e-12);
    }
  });

  it('spawns nothing from a survivor without a radius (escape speed would be infinite)', () => {
    const s = new BodyState();
    const id = s.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 6e24, radius: 0 });
    const ev: CollisionEvent = {
      survivorId: id, absorbedId: 999, nx: 1, ny: 0, nz: 0, impactSpeed: 1e4,
      impactEnergy: DEFAULT_DEBRIS.energyThreshold * 100, x: 0, y: 0, z: 0,
    };
    expect(spawnDebris(s, ev, 0, mulberry32(1))).toBe(0);
    expect(s.count).toBe(1);
  });

  it('respects the global particle cap', () => {
    const { s, ev } = setup();
    const opts = { ...DEFAULT_DEBRIS, maxParticles: 50 };
    expect(spawnDebris(s, ev(DEFAULT_DEBRIS.energyThreshold * 1e6), 0, mulberry32(1), opts)).toBe(50);
    expect(spawnDebris(s, ev(DEFAULT_DEBRIS.energyThreshold * 1e6), 0, mulberry32(2), opts)).toBe(0);
  });

  it('expires only test particles older than the lifetime', () => {
    const { s } = setup();
    s.add({ x: 1e8, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 0, radius: 1, kind: Kind.Test, born: 0 });
    const young = s.add({ x: 2e8, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 0, radius: 1, kind: Kind.Test, born: 50 });
    expireDebris(s, 100, 60);
    expect(s.count).toBe(2);
    expect(s.indexOf(young)).toBeGreaterThanOrEqual(0);
    expect(s.kind[0]).toBe(Kind.Massive);
  });
});
