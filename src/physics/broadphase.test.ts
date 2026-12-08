import { describe, expect, it } from 'vitest';
import { AU } from './constants';
import { sweepPairs } from './broadphase';
import { resolveCollisions, resolveCollisionsBruteForce } from './collisions';
import { mulberry32, type Rng } from './rng';
import { BodyState, Kind } from './state';

/**
 * A small, crowded random scene: massive bodies and test particles in a box a few radii wide, with
 * velocities that close most gaps within one step, so most scenes have merges, chains and removals.
 * Every fourth scene snaps positions to a coarse grid and every fifth has no velocity, to produce exact
 * ties in the sweep keys and exactly-touching pairs.
 */
function randomScene(rng: Rng, k: number): BodyState {
  const s = new BodyState();
  const n = 5 + Math.floor(rng.next() * 60);
  const box = 1e7;
  const snap = k % 4 === 0;
  const still = k % 5 === 0;
  const coord = () => {
    const v = (rng.next() - 0.5) * box;
    return snap ? Math.round(v / 1e6) * 1e6 : v;
  };
  for (let i = 0; i < n; i++) {
    const test = rng.next() < 0.4;
    const speed = still ? 0 : 1e4 * rng.next();
    s.add({
      x: coord(), y: coord(), z: snap ? 0 : coord() * 0.1,
      vx: (rng.next() - 0.5) * speed, vy: (rng.next() - 0.5) * speed, vz: (rng.next() - 0.5) * speed * 0.1,
      mass: test ? 0 : 10 ** (18 + 6 * rng.next()),
      radius: test ? 1e3 * rng.next() : snap ? 5e5 : 1e5 + 1e6 * rng.next(),
      kind: test ? Kind.Test : Kind.Massive,
    });
  }
  return s;
}

/** Every live value of the state, for exact comparisons. */
function dump(s: BodyState) {
  const n = s.count;
  const f = (a: Float64Array | Uint8Array | Uint32Array) => Array.from(a.subarray(0, n));
  return {
    count: n, id: f(s.id), kind: f(s.kind), x: f(s.x), y: f(s.y), z: f(s.z),
    vx: f(s.vx), vy: f(s.vy), vz: f(s.vz), mass: f(s.mass), radius: f(s.radius), born: f(s.born),
  };
}

describe('sweepPairs', () => {
  it('visits each candidate pair once, never a test–test pair, and every pair the narrow phase would hit', () => {
    const rng = mulberry32(11);
    let contacts = 0;
    // Problems are collected and asserted once: an expect() per pair makes the test ~10× slower.
    const problems: string[] = [];
    for (let k = 0; k < 200; k++) {
      const s = randomScene(rng, k);
      const seen = new Set<string>();
      for (const [a, b] of pairsOf(s, 60)) {
        const key = `${Math.min(a, b)},${Math.max(a, b)}`;
        if (a === b) problems.push(`scene ${k}: self pair ${a}`);
        if (s.kind[a] === Kind.Test && s.kind[b] === Kind.Test) problems.push(`scene ${k}: test pair ${key}`);
        if (seen.has(key)) problems.push(`scene ${k}: duplicate ${key}`);
        seen.add(key);
      }
      // Every pair that touches within the step must have been a candidate.
      for (let i = 0; i < s.count; i++) {
        for (let j = i + 1; j < s.count; j++) {
          if (s.kind[i] === Kind.Test && s.kind[j] === Kind.Test) continue;
          if (!touches(s, i, j, 60)) continue;
          contacts++;
          if (!seen.has(`${i},${j}`)) problems.push(`scene ${k}: missed ${i},${j}`);
        }
      }
    }
    expect(problems).toEqual([]);
    expect(contacts).toBeGreaterThan(200);
  });

  it('visits a test–massive pair whose intervals start at exactly the same x, once', () => {
    // Same x, vx and radius give identical interval keys: exactly one of the two merge passes must claim it.
    for (const massiveFirst of [true, false]) {
      const s = new BodyState();
      const massive = { x: 0, y: 0, z: 0, vx: 3, vy: 0, vz: 0, mass: 1, radius: 10 };
      const test = { ...massive, y: 5, mass: 0, kind: Kind.Test };
      if (massiveFirst) {
        s.add(massive);
        s.add(test);
      } else {
        s.add(test);
        s.add(massive);
      }
      expect(pairsOf(s, 1).map(([a, b]) => [Math.min(a, b), Math.max(a, b)])).toEqual([[0, 1]]);
    }
  });

  it('finds a fast pair whose x intervals overlap only because of the sweep', () => {
    // 100 km/s and dt = 600 s: the projectile crosses the planet within the step, starting 30,000 km away.
    const s = new BodyState();
    s.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 6e24, radius: 6.371e6 });
    s.add({ x: -3e7, y: 0, z: 0, vx: 1e5, vy: 0, vz: 0, mass: 1e3, radius: 1 });
    expect(pairsOf(s, 600)).toHaveLength(1);
    expect(pairsOf(s, 1)).toHaveLength(0);
  });

  it('gives a moving, changing state the same candidates as a fresh copy (the kept order is only a hint)', () => {
    // The test-particle order is kept between calls on the same state and re-sorted incrementally. A clone
    // has no kept order, so it is sorted from scratch: both must give the same candidate set every step,
    // while particles move (and overtake each other), expire, and are spawned.
    const rng = mulberry32(5);
    const s = new BodyState();
    for (let i = 0; i < 8; i++) {
      s.add({ x: 4e7 * i, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1e22, radius: 3e6 });
    }
    const spawn = (n: number) => {
      for (let p = 0; p < n; p++) {
        s.add({
          x: 3e8 * rng.next(), y: 1e7 * (rng.next() - 0.5), z: 1e7 * (rng.next() - 0.5),
          vx: 2e3 * (rng.next() - 0.5), vy: 0, vz: 0, mass: 0, radius: 1e5, kind: Kind.Test,
        });
      }
    };
    spawn(800);
    let total = 0;
    for (let step = 0; step < 40; step++) {
      // Step 20 reverses every particle's place along x: far too many inversions for insertion sort,
      // so the full-sort fallback runs.
      for (let i = 0; i < s.count; i++) {
        if (s.kind[i] !== Kind.Test) continue;
        s.x[i] = step === 20 ? 3e8 - s.x[i] : s.x[i] + s.vx[i] * 3600;
      }
      for (let r = 0; r < 20; r++) {
        const i = Math.floor(rng.next() * s.count);
        if (s.kind[i] === Kind.Test) s.removeAt(i);
      }
      spawn(15);
      const key = (p: [number, number][]) => p.map(([a, b]) => `${Math.min(a, b)},${Math.max(a, b)}`).sort();
      const kept = key(pairsOf(s, 3600));
      expect(kept).toEqual(key(pairsOf(s.clone(), 3600)));
      total += kept.length;
    }
    expect(total).toBeGreaterThan(1000);
  });

  it('keeps an order per state, so interleaved states do not disturb each other', () => {
    const rng = mulberry32(8);
    const a = randomScene(rng, 1), b = randomScene(rng, 2);
    const key = (p: [number, number][]) => p.map(([i, j]) => `${Math.min(i, j)},${Math.max(i, j)}`).sort();
    const expectA = key(pairsOf(a.clone(), 60)), expectB = key(pairsOf(b.clone(), 60));
    for (let k = 0; k < 3; k++) {
      expect(key(pairsOf(a, 60))).toEqual(expectA);
      expect(key(pairsOf(b, 60))).toEqual(expectB);
    }
  });
});

/** The candidate pairs of one sweep, copied out of the reused buffers. */
function pairsOf(s: BodyState, dt: number): [number, number][] {
  const list = sweepPairs(s, dt);
  const out: [number, number][] = [];
  for (let k = 0; k < list.count; k++) out.push([list.a[k], list.b[k]]);
  return out;
}

/** Straight-line relative motion: do i and j come closer than the sum of radii within [0, dt]? */
function touches(s: BodyState, i: number, j: number, dt: number): boolean {
  const rx = s.x[j] - s.x[i], ry = s.y[j] - s.y[i], rz = s.z[j] - s.z[i];
  const ux = s.vx[j] - s.vx[i], uy = s.vy[j] - s.vy[i], uz = s.vz[j] - s.vz[i];
  const uu = ux * ux + uy * uy + uz * uz;
  const t = uu > 0 ? Math.min(dt, Math.max(0, -(rx * ux + ry * uy + rz * uz) / uu)) : 0;
  const R = s.radius[i] + s.radius[j];
  return (rx + ux * t) ** 2 + (ry + uy * t) ** 2 + (rz + uz * t) ** 2 < R * R;
}

describe('resolveCollisions with the sort-and-sweep broadphase', () => {
  it('gives the same events and the same state as brute force on 200 random scenes', () => {
    const rng = mulberry32(2026);
    let events = 0, removed = 0, chained = 0;
    for (let k = 0; k < 200; k++) {
      const scene = randomScene(rng, k);
      const a = scene.clone(), b = scene.clone();
      const dt = 10 + 600 * rng.next();
      const fast = resolveCollisions(a, dt);
      const brute = resolveCollisionsBruteForce(b, dt);
      expect(fast).toEqual(brute);
      expect(dump(a)).toEqual(dump(b));
      events += brute.length;
      removed += scene.count - b.count - brute.length;
      const survivors = new Set(brute.map((e) => e.survivorId));
      if (survivors.size < brute.length) chained++;
    }
    // Not vacuous: plenty of merges, test-particle removals and multi-merge survivors.
    expect(events).toBeGreaterThan(500);
    expect(removed).toBeGreaterThan(100);
    expect(chained).toBeGreaterThan(20);
  });

  it('is at least 3× faster than brute force at 2000 massive bodies + 5000 test particles', () => {
    const s = bigScene();
    const dt = 3600;
    const time = (f: (s: BodyState, dt: number) => unknown) => {
      let best = Infinity;
      for (let r = 0; r < 3; r++) {
        const c = s.clone();
        const t0 = performance.now();
        f(c, dt);
        best = Math.min(best, performance.now() - t0);
      }
      return best;
    };
    const brute = time(resolveCollisionsBruteForce);
    const sweep = time(resolveCollisions);
    console.info(`collision pass, 2000 massive + 5000 test: brute ${brute.toFixed(1)} ms, sweep ${sweep.toFixed(2)} ms`);
    // A relative bound only, so a slow CI machine cannot make it flaky. Measured 37–49× (brute ~500 ms,
    // sweep 10–13 ms), so 3× leaves a margin above 10×.
    expect(brute / sweep).toBeGreaterThan(3);
  }, 30_000);
});

/**
 * 2000 massive bodies on near-circular orbits from 0.5 to 5 AU in a thin disc around a star, and 5000
 * debris particles in ten clouds of 500 around ten of the planets (the shape debris takes after impacts).
 */
function bigScene(): BodyState {
  const rng = mulberry32(99);
  const s = new BodyState(8192);
  const GM = 1.327e20;
  s.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1.989e30, radius: 6.96e8 });
  const planets: number[] = [];
  for (let i = 1; i < 2000; i++) {
    const r = (0.5 + 4.5 * rng.next()) * AU;
    const th = 2 * Math.PI * rng.next();
    const v = Math.sqrt(GM / r);
    planets.push(s.add({
      x: r * Math.cos(th), y: r * Math.sin(th), z: (rng.next() - 0.5) * 0.02 * r,
      vx: -v * Math.sin(th), vy: v * Math.cos(th), vz: 0,
      mass: 10 ** (20 + 5 * rng.next()), radius: 1e5 + 6e6 * rng.next(),
    }));
  }
  for (let c = 0; c < 10; c++) {
    const k = s.indexOf(planets[c * 37]);
    for (let p = 0; p < 500; p++) {
      const d = s.radius[k] * (1.05 + 50 * rng.next());
      const ux = rng.next() - 0.5, uy = rng.next() - 0.5, uz = rng.next() - 0.5;
      const l = Math.hypot(ux, uy, uz);
      s.add({
        x: s.x[k] + (d * ux) / l, y: s.y[k] + (d * uy) / l, z: s.z[k] + (d * uz) / l,
        vx: s.vx[k] + 3e3 * (rng.next() - 0.5), vy: s.vy[k] + 3e3 * (rng.next() - 0.5), vz: s.vz[k],
        mass: 0, radius: 3e4, kind: Kind.Test,
      });
    }
  }
  return s;
}
