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

  it('keeps a survivor with a position lock where it is, at rest', () => {
    const s = new BodyState();
    s.add(body({ x: 5, mass: 6e24, radius: 6.4e6, locked: true }));
    s.add(body({ x: 7e6, vx: -1e4, mass: 7e22, radius: 1.7e6 }));
    resolveCollisions(s, 1);
    expect(s.count).toBe(1);
    expect([s.x[0], s.vx[0], s.locked[0]]).toEqual([5, 0, 1]);
    expect(s.mass[0]).toBe(6e24 + 7e22);
  });

  it('keeps a lock held by the lighter body: the survivor takes its place, at rest, locked', () => {
    const s = new BodyState();
    const big = s.add(body({ x: 7e6, vx: -1e4, mass: 6e24, radius: 6.4e6 }));
    s.add(body({ x: 5, mass: 7e22, radius: 1.7e6, locked: true }));
    const [ev] = resolveCollisions(s, 1);
    expect(s.count).toBe(1);
    expect(ev.survivorId).toBe(big);
    expect([s.x[0], s.y[0], s.z[0]]).toEqual([5, 0, 0]);
    expect([s.vx[0], s.vy[0], s.vz[0], s.locked[0]]).toEqual([0, 0, 0, 1]);
    expect(s.mass[0]).toBe(6e24 + 7e22);
  });

  it('places each event at the impact site: the final survivor’s surface along the impact normal', () => {
    const s = new BodyState();
    s.add(body({ mass: 6e24, radius: 6.4e6 }));
    s.add(body({ x: 7e6, vx: -1e4, mass: 7e22, radius: 1.7e6 }));
    const [ev] = resolveCollisions(s, 1);
    expect([ev.x, ev.y, ev.z]).toEqual([s.x[0] + s.radius[0], s.y[0], s.z[0]]);

    // In a chain, every event is on the surface of the body that survives the pass.
    const c = new BodyState();
    c.add(body({ x: -2e6, vx: 3e3, mass: 1e20, radius: 1.5e6 }));
    c.add(body({ vy: -2e3, mass: 1e22, radius: 1e6 }));
    c.add(body({ x: 3e6, vz: 1e3, mass: 1e24, radius: 2.5e6 }));
    const events = resolveCollisions(c, 1);
    expect(events).toHaveLength(2);
    for (const e of events) {
      const d = Math.hypot(e.x - c.x[0], e.y - c.y[0], e.z - c.z[0]);
      expect(d / c.radius[0]).toBeCloseTo(1, 12);
      expect((e.x - c.x[0]) / d).toBeCloseTo(e.nx, 12);
      expect((e.y - c.y[0]) / d).toBeCloseTo(e.ny, 12);
      expect((e.z - c.z[0]) / d).toBeCloseTo(e.nz, 12);
    }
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

  it('finds a pair that closes the gap just before the end of the step (early-reject boundary)', () => {
    // Gap 8 m, closing at 8.000001 m/s with dt = 1: contact at t = 0.99999988 s.
    const s = new BodyState();
    s.add(body({ mass: 1, radius: 1 }));
    s.add(body({ x: 10, vx: -8.000001, mass: 1, radius: 1 }));
    expect(resolveCollisions(s, 1)).toHaveLength(1);
    // Closing at 7.999999 m/s, it touches only after the step.
    const t = new BodyState();
    t.add(body({ mass: 1, radius: 1 }));
    t.add(body({ x: 10, vx: -7.999999, mass: 1, radius: 1 }));
    expect(resolveCollisions(t, 1)).toHaveLength(0);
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
    // Both events name the final survivor, big: medium no longer exists after the pass.
    const s = new BodyState();
    const small = s.add(body({ x: -2e6, vx: 3e3, mass: 1e20, radius: 1.5e6 }));
    const medium = s.add(body({ vy: -2e3, mass: 1e22, radius: 1e6 }));
    const big = s.add(body({ x: 3e6, vz: 1e3, mass: 1e24, radius: 2.5e6 }));
    const M = 1e20 + 1e22 + 1e24;
    const events = resolveCollisions(s, 1);
    expect(events.map((e) => [e.survivorId, e.absorbedId])).toEqual([
      [big, small],
      [big, medium],
    ]);
    expect(s.count).toBe(1);
    expect(s.id[0]).toBe(big);
    expect(s.mass[0] / M).toBeCloseTo(1, 15);
    expect((s.mass[0] * s.vx[0]) / (1e20 * 3e3)).toBeCloseTo(1, 12);
    expect((s.mass[0] * s.vy[0]) / (1e22 * -2e3)).toBeCloseTo(1, 12);
    expect((s.mass[0] * s.vz[0]) / (1e24 * 1e3)).toBeCloseTo(1, 12);
  });

  it('reports the impact normal at first contact, not at detection', () => {
    // Projectile offset in y by 0.8·(R1 + R2) moving along +x: it grazes the planet where the
    // centre-to-centre direction is (-0.6, 0.8, 0). At detection it is 3e7 m away, nearly along -x.
    const R = 6.371e6 + 1;
    for (const planetFirst of [true, false]) {
      const s = new BodyState();
      const planet = body({ mass: 6e24, radius: 6.371e6 });
      const rock = body({ x: -3e7, y: 0.8 * R, vx: 1e5, mass: 1e3, radius: 1 });
      if (planetFirst) {
        s.add(planet);
        s.add(rock);
      } else {
        s.add(rock);
        s.add(planet);
      }
      const events = resolveCollisions(s, 600);
      expect(events).toHaveLength(1);
      const { nx, ny, nz } = events[0];
      expect(nx).toBeCloseTo(-0.6, 12);
      expect(ny).toBeCloseTo(0.8, 12);
      expect(Math.abs(nz)).toBe(0);
      expect(Math.abs(nx + 1)).toBeGreaterThan(0.3);
    }
  });

  it('processes the earliest contact first', () => {
    // B (index 1) reaches C (index 2) at t ≈ 89 s and A (index 0) at t = 890 s. In index order A would
    // swallow B first and C would survive the step; in contact order B absorbs C, then A absorbs B.
    const s = new BodyState();
    const a = s.add(body({ mass: 1e24, radius: 1e6 }));
    const b = s.add(body({ x: -1e7, vx: 1e4, mass: 1e22, radius: 1e5 }));
    const c = s.add(body({ x: -9e6, mass: 1e20, radius: 1e4 }));
    const events = resolveCollisions(s, 1000);
    // B absorbed C first, but B is absorbed in turn, so both events name the final survivor A.
    expect(events.map((e) => [e.survivorId, e.absorbedId])).toEqual([
      [a, c],
      [a, b],
    ]);
    expect(s.count).toBe(1);
    expect(s.mass[0]).toBe(1e24 + (1e22 + 1e20)); // C joins B first, then B joins A
  });

  it('merging two massive bodies whose masses were zeroed keeps one, with no event and no NaN', () => {
    const s = new BodyState();
    s.add(body({ mass: 1, radius: 10 }));
    s.add(body({ x: 1, mass: 1, radius: 10 }));
    s.mass[0] = 0;
    s.mass[1] = 0;
    expect(resolveCollisions(s, 1)).toHaveLength(0);
    expect(s.count).toBe(1);
    for (const f of [s.x, s.y, s.z, s.vx, s.vy, s.vz, s.radius]) expect(Number.isNaN(f[0])).toBe(false);
  });

  it('ignores overlapping test particles', () => {
    const s = new BodyState();
    s.add(body({ mass: 0, radius: 10, kind: Kind.Test }));
    s.add(body({ x: 1, mass: 0, radius: 10, kind: Kind.Test }));
    expect(resolveCollisions(s, 1)).toHaveLength(0);
    expect(s.count).toBe(2);
  });
});
