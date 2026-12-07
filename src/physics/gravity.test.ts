import { describe, expect, it } from 'vitest';
import { G } from './constants';
import { computeAccelerations } from './gravity';
import { mulberry32 } from './rng';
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

  it('a test particle at a lower index than a massive body still feels its pull', () => {
    const s = new BodyState();
    s.add(at(0, 0, Kind.Test));
    s.add(at(1e7, 1e24));
    computeAccelerations(s);
    expect(s.ax[0] / ((G * 1e24) / 1e14)).toBeCloseTo(1, 12);
    expect(s.ax[1]).toBe(0);
  });

  it('accelerations do not depend on the order of the bodies', () => {
    const bodies: BodyInit[] = [
      { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1e24, radius: 1 },
      { x: 1e7, y: 3e6, z: -2e6, vx: 0, vy: 0, vz: 0, mass: 5e22, radius: 1 },
      { x: -4e6, y: 8e6, z: 1e6, vx: 0, vy: 0, vz: 0, mass: 0, radius: 1, kind: Kind.Test },
      { x: 2e6, y: -9e6, z: 5e6, vx: 0, vy: 0, vz: 0, mass: 3e23, radius: 1 },
    ];
    const accByBody = (order: number[]) => {
      const s = new BodyState();
      const ids = new Map<number, number>();
      for (const k of order) ids.set(k, s.add(bodies[k]));
      computeAccelerations(s);
      return bodies.map((_, k) => {
        const i = s.indexOf(ids.get(k)!);
        return [s.ax[i], s.ay[i], s.az[i]];
      });
    };
    const a = accByBody([0, 1, 2, 3]);
    const b = accByBody([2, 3, 1, 0]);
    for (let k = 0; k < bodies.length; k++) {
      const scale = Math.hypot(...a[k]);
      expect(scale).toBeGreaterThan(0);
      for (let c = 0; c < 3; c++) expect((b[k][c] - a[k][c]) / scale).toBeCloseTo(0, 12);
    }
  });

  it('records the softening the accelerations were computed with', () => {
    const s = new BodyState();
    s.add(at(0, 1e24));
    computeAccelerations(s, 5);
    expect(s.accSoftening).toBe(5);
  });

  it('matches a direct sum for interleaved massive bodies and test particles, with the cache reused', () => {
    let seed = 5;
    // Park–Miller generator (exact in doubles); rng.ts comes later in the plan.
    const rng = { next: () => (seed = (seed * 16807) % 2147483647) / 2147483647 };
    const s = new BodyState();
    for (let k = 0; k < 60; k++) {
      const test = rng.next() < 0.6;
      s.add({
        x: (rng.next() - 0.5) * 1e9, y: (rng.next() - 0.5) * 1e9, z: (rng.next() - 0.5) * 1e8,
        vx: 0, vy: 0, vz: 0, mass: test ? 0 : 1e20 + rng.next() * 1e24, radius: 1,
        kind: test ? Kind.Test : Kind.Massive,
      });
    }
    const eps = 1e6;
    // Run twice with different counts so any reused scratch buffers are exercised.
    computeAccelerations(s, eps);
    s.removeAt(7);
    s.removeAt(3);
    computeAccelerations(s, eps);
    for (let i = 0; i < s.count; i++) {
      let ax = 0, ay = 0, az = 0;
      for (let j = 0; j < s.count; j++) {
        if (j === i || s.kind[j] !== Kind.Massive) continue;
        const dx = s.x[j] - s.x[i], dy = s.y[j] - s.y[i], dz = s.z[j] - s.z[i];
        const r2 = dx * dx + dy * dy + dz * dz + eps * eps;
        const f = (G * s.mass[j]) / (r2 * Math.sqrt(r2));
        ax += f * dx;
        ay += f * dy;
        az += f * dz;
      }
      const scale = Math.hypot(ax, ay, az);
      expect(scale).toBeGreaterThan(0);
      // Measured worst case 7.5e-16 (summation order only).
      expect(Math.hypot(s.ax[i] - ax, s.ay[i] - ay, s.az[i] - az) / scale).toBeLessThan(5e-15);
    }
  });
});

/**
 * The straightforward kernel (as before the contiguous scratch arrays), kept as the reference: the
 * optimized kernel must give bit-identical accelerations, so every trajectory and replay is unchanged.
 */
function referenceAccelerations(s: BodyState, softening = 0) {
  const n = s.count;
  const { x, y, z, mass, kind } = s;
  const eps2 = softening * softening;
  const ax = new Float64Array(n), ay = new Float64Array(n), az = new Float64Array(n);
  const m: number[] = [], t: number[] = [];
  for (let i = 0; i < n; i++) (kind[i] === Kind.Massive ? m : t).push(i);
  for (let a = 0; a < m.length; a++) {
    const i = m[a];
    const xi = x[i], yi = y[i], zi = z[i];
    const gmi = G * mass[i];
    let axi = 0, ayi = 0, azi = 0;
    for (let b = a + 1; b < m.length; b++) {
      const j = m[b];
      const dx = x[j] - xi, dy = y[j] - yi, dz = z[j] - zi;
      const r2 = dx * dx + dy * dy + dz * dz + eps2;
      const inv = 1 / (r2 * Math.sqrt(r2));
      const gmj = G * mass[j];
      axi += gmj * dx * inv;
      ayi += gmj * dy * inv;
      azi += gmj * dz * inv;
      ax[j] -= gmi * dx * inv;
      ay[j] -= gmi * dy * inv;
      az[j] -= gmi * dz * inv;
    }
    ax[i] += axi;
    ay[i] += ayi;
    az[i] += azi;
  }
  for (const i of t) {
    const xi = x[i], yi = y[i], zi = z[i];
    let axi = 0, ayi = 0, azi = 0;
    for (const j of m) {
      const dx = x[j] - xi, dy = y[j] - yi, dz = z[j] - zi;
      const r2 = dx * dx + dy * dy + dz * dz + eps2;
      const f = (G * mass[j]) / (r2 * Math.sqrt(r2));
      axi += f * dx;
      ayi += f * dy;
      azi += f * dz;
    }
    ax[i] = axi;
    ay[i] = ayi;
    az[i] = azi;
  }
  return { ax, ay, az };
}

describe('computeAccelerations (optimized kernel)', () => {
  it('is bit-identical to the reference kernel on random mixed scenes, with and without softening', () => {
    const rng = mulberry32(77);
    for (let k = 0; k < 40; k++) {
      const s = new BodyState(4);
      const n = 1 + Math.floor(rng.next() * 120);
      for (let i = 0; i < n; i++) {
        const test = rng.next() < 0.5;
        s.add({
          x: (rng.next() - 0.5) * 1e12, y: (rng.next() - 0.5) * 1e12, z: (rng.next() - 0.5) * 1e10,
          vx: 0, vy: 0, vz: 0, mass: test ? 0 : 10 ** (18 + 12 * rng.next()), radius: 1,
          kind: test ? Kind.Test : Kind.Massive,
        });
      }
      // Removals shuffle the index order, as debris expiry does.
      for (let r = 0; r < n / 4; r++) s.removeAt(Math.floor(rng.next() * s.count));
      const softening = k % 3 === 0 ? 1e9 : 0;
      const ref = referenceAccelerations(s, softening);
      computeAccelerations(s, softening);
      const c = s.count;
      expect(Array.from(s.ax.subarray(0, c))).toEqual(Array.from(ref.ax));
      expect(Array.from(s.ay.subarray(0, c))).toEqual(Array.from(ref.ay));
      expect(Array.from(s.az.subarray(0, c))).toEqual(Array.from(ref.az));
    }
  });
});
