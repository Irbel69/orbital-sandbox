import { describe, expect, it } from 'vitest';
import { resolveCollisions } from './collisions';
import { BodyState, Kind, type BodyInit } from './state';

const body = (p: Partial<BodyInit> & { mass: number; radius: number }): BodyInit => ({
  x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ...p,
});

describe('resolveCollisions', () => {
  it('merges overlapping bodies conserving mass and momentum and summing volumes', () => {
    const s = new BodyState();
    const big = s.add(body({ mass: 6e24, radius: 6.4e6 }));
    s.add(body({ x: 7e6, vx: -1e4, mass: 7e22, radius: 1.7e6 }));
    const events = resolveCollisions(s, 1);
    expect(events).toHaveLength(1);
    expect(s.count).toBe(1);
    const M = 6e24 + 7e22;
    expect(s.mass[0]).toBe(M);
    expect(s.vx[0] / ((7e22 * -1e4) / M)).toBeCloseTo(1, 12);
    expect(s.x[0] / ((7e22 * 7e6) / M)).toBeCloseTo(1, 12);
    expect(s.radius[0] / Math.cbrt(6.4e6 ** 3 + 1.7e6 ** 3)).toBeCloseTo(1, 12);
    const ev = events[0];
    expect(ev.survivorId).toBe(big);
    expect([ev.nx, ev.ny, ev.nz]).toEqual([1, 0, 0]);
    expect(ev.impactSpeed).toBeCloseTo(1e4, 6);
    const reduced = (6e24 * 7e22) / M;
    expect(ev.impactEnergy / (0.5 * reduced * 1e8)).toBeCloseTo(1, 12);
  });

  it('catches a fast projectile that would tunnel through in one step', () => {
    const s = new BodyState();
    s.add(body({ mass: 6e24, radius: 6.371e6 }));
    // 100 km/s and dt = 600 s: it moves 60,000 km per step, from -30,000 km to +30,000 km.
    s.add(body({ x: -3e7, vx: 1e5, mass: 1e3, radius: 1 }));
    expect(resolveCollisions(s, 600)).toHaveLength(1);
  });

  it('does not report a collision that happens after this step', () => {
    const s = new BodyState();
    s.add(body({ mass: 6e24, radius: 6.371e6 }));
    s.add(body({ x: -3e7, vx: 1e5, mass: 1e3, radius: 1 }));
    expect(resolveCollisions(s, 1)).toHaveLength(0);
    expect(s.count).toBe(2);
  });

  it('ignores a near miss', () => {
    const s = new BodyState();
    s.add(body({ mass: 6e24, radius: 6.371e6 }));
    s.add(body({ x: -3e7, y: 1e7, vx: 1e5, mass: 1e3, radius: 1 }));
    expect(resolveCollisions(s, 600)).toHaveLength(0);
  });

  it('removes a test particle that hits a massive body, with no event', () => {
    const s = new BodyState();
    const planet = s.add(body({ mass: 6e24, radius: 6.4e6 }));
    s.add(body({ x: 6e6, mass: 0, radius: 1, kind: Kind.Test }));
    expect(resolveCollisions(s, 1)).toHaveLength(0);
    expect(s.count).toBe(1);
    expect(s.id[0]).toBe(planet);
    expect(s.mass[0]).toBe(6e24);
  });

  it('removes a test particle at a lower index than the massive body it hits', () => {
    const s = new BodyState();
    const dust = s.add(body({ x: 6e6, mass: 0, radius: 1, kind: Kind.Test }));
    const planet = s.add(body({ mass: 6e24, radius: 6.4e6 }));
    expect(resolveCollisions(s, 1)).toHaveLength(0);
    expect(s.count).toBe(1);
    expect(s.indexOf(dust)).toBe(-1);
    expect(s.id[0]).toBe(planet);
    expect(s.mass[0]).toBe(6e24);
    expect(s.radius[0]).toBe(6.4e6);
  });

  it('chains merges in one step, conserving total mass and momentum', () => {
    // small (0) touches medium (1), medium touches big (2); medium absorbs small, then big absorbs medium.
    const s = new BodyState();
    const small = s.add(body({ x: -2e6, vx: 3e3, mass: 1e20, radius: 1.5e6 }));
    const medium = s.add(body({ vy: -2e3, mass: 1e22, radius: 1e6 }));
    const big = s.add(body({ x: 3e6, vz: 1e3, mass: 1e24, radius: 2.5e6 }));
    const M = 1e20 + 1e22 + 1e24;
    const events = resolveCollisions(s, 1);
    expect(events.map((e) => [e.survivorId, e.absorbedId])).toEqual([
      [medium, small],
      [big, medium],
    ]);
    expect(s.count).toBe(1);
    expect(s.id[0]).toBe(big);
    expect(s.mass[0] / M).toBeCloseTo(1, 15);
    expect((s.mass[0] * s.vx[0]) / (1e20 * 3e3)).toBeCloseTo(1, 12);
    expect((s.mass[0] * s.vy[0]) / (1e22 * -2e3)).toBeCloseTo(1, 12);
    expect((s.mass[0] * s.vz[0]) / (1e24 * 1e3)).toBeCloseTo(1, 12);
  });

  it('ignores overlapping test particles', () => {
    const s = new BodyState();
    s.add(body({ mass: 0, radius: 10, kind: Kind.Test }));
    s.add(body({ x: 1, mass: 0, radius: 10, kind: Kind.Test }));
    expect(resolveCollisions(s, 1)).toHaveLength(0);
    expect(s.count).toBe(2);
  });
});
