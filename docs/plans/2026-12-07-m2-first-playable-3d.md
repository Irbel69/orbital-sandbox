# M2: First Playable 3D Build — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (or executing-plans) to implement this plan task-by-task.

**Goal:** The real Solar System at J2000 (Sun, 8 planets and the Moon) runs in a Web Worker and is drawn in 3D with Three.js. You can orbit, zoom, click a body to fly to it, and change or pause time.

**Architecture:**
- `src/scenarios/` builds the initial conditions: the M1 ephemeris, with the Earth–Moon barycentre split into Earth and the Moon.
- `src/sim/` holds:
  - a pure `SimRunner` that sizes `dt` from the warp (up to the scenario's `dt`), steps a `Simulation` within a wall-clock budget and reports the *achieved* warp;
  - a packed, transferable frame protocol;
  - the thin worker glue;
  - a main-thread client that interpolates between the last two frames.
- `src/render/` is a Three.js `SceneView`: log depth buffer, floating origin (positions are made relative to the focus in float64 on the CPU), minimum on-screen size, and a custom orbit controller with log-interpolated fly-to.
- `src/ui/` is a minimal React HUD: time controls, date, focus. The full UI comes in M4.

All math and protocol code is pure and unit-tested. The render and worker glue is checked with typecheck, build and a browser smoke test.

**Tech Stack:** Three.js, Vite module workers, React 19, Vitest.

**Read first:** `CLAUDE.md`, `docs/plans/2026-12-07-orbital-sandbox-design.md` §2–4, `docs/plans/review-followups.md` (M2 section), and the `src/physics/` API (`Simulation`, `BodyState`, `solarSystemJ2000`, `elementsToState`, `computeParents`).

**Rules:** TDD for every pure module: write the test, see it fail, implement, see it pass. Never loosen a tolerance. One commit per task with the given message. Keep this plan in sync if the code has to differ.

---

## Task 1: Dependencies and worker build config

**Files:** modify `package.json` (via npm) and `vite.config.ts`.

**Step 1:**

```bash
npm install three
npm install -D @types/three
```

**Step 2:** In `vite.config.ts`, add `worker: { format: 'es' }` to the config object, next to `plugins`. The default `iife` format breaks when the worker code is split into chunks.

**Step 3:** `npm run typecheck && npm run build` pass.

**Step 4: Commit:** `chore: add three.js and ES module worker build`

## Task 2: Formatting helpers (`src/ui/format.ts`)

**Step 1: Failing test** `src/ui/format.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { DAY, YEAR } from '../physics/constants';
import { formatDate, formatDuration, formatWarp, nextWarp, WARP_STEPS } from './format';

describe('format', () => {
  it('formats durations with the largest fitting unit', () => {
    expect(formatDuration(1)).toBe('1.0 s');
    expect(formatDuration(30)).toBe('30 s');
    expect(formatDuration(90)).toBe('1.5 min');
    expect(formatDuration(DAY)).toBe('1.0 d');
    expect(formatDuration(7 * DAY)).toBe('7.0 d');
    expect(formatDuration(YEAR)).toBe('1.0 yr');
    expect(formatDuration(0.5)).toBe('0.5 s');
  });

  it('picks the unit after rounding, so a value never shows as 60 s or 10.0 s', () => {
    expect(formatDuration(59.97)).toBe('1.0 min');
    expect(formatDuration(3599.9)).toBe('1.0 h');
    expect(formatDuration(9.97)).toBe('10 s');
    expect(formatDuration(57)).toBe('57 s');
    expect(formatDuration(NaN)).toBe('—');
    expect(formatWarp(Infinity)).toBe('—');
  });

  it('formats warp, with 0 as paused', () => {
    expect(formatWarp(DAY)).toBe('1.0 d/s');
    expect(formatWarp(0)).toBe('paused');
  });

  it('steps through the warp ladder and clamps at the ends', () => {
    expect(nextWarp(DAY, 1)).toBe(7 * DAY);
    expect(nextWarp(DAY, -1)).toBe(6 * 3600);
    expect(nextWarp(1, -1)).toBe(1);
    expect(nextWarp(WARP_STEPS[WARP_STEPS.length - 1], 1)).toBe(WARP_STEPS[WARP_STEPS.length - 1]);
    expect(nextWarp(5000, 1)).toBe(6 * 3600);
  });

  it('formats the simulated date from J2000', () => {
    expect(formatDate(0)).toBe('2000-01-01 12:00 UTC');
    expect(formatDate(DAY)).toBe('2000-01-02 12:00 UTC');
  });

  it('formats years past 9999 and before year 0, and gives up outside the Date range', () => {
    const J2000_MS = Date.UTC(2000, 0, 1, 12);
    const at = (ms: number) => (ms - J2000_MS) / 1000;
    expect(formatDate(at(Date.UTC(12000, 2, 1, 12, 5)))).toBe('12000-03-01 12:05 UTC');
    expect(formatDate(at(Date.UTC(-500, 0, 1, 12)))).toBe('-0500-01-01 12:00 UTC');
    expect(formatDate(NaN)).toBe('—');
    expect(formatDate(Infinity)).toBe('—');
    expect(formatDate(1e15)).toBe('—'); // ~3e7 years: beyond the ±8.64e15 ms that Date supports
  });
});
```

**Step 2:** Run it and see it fail.

**Step 3: Implement** `src/ui/format.ts`:

```ts
import { DAY, YEAR } from '../physics/constants';

const UNITS: readonly (readonly [number, string])[] = [
  [YEAR, 'yr'],
  [DAY, 'd'],
  [3600, 'h'],
  [60, 'min'],
  [1, 's'],
];

const fixed = (v: number) => (v < 9.95 ? v.toFixed(1) : v.toFixed(0));

/**
 * "1.5 min", "7.0 d", "30 s": the largest unit not exceeding the value, moved up when rounding reaches
 * the next unit (59.97 s is "1.0 min", not "60 s"). Non-finite values are "—".
 */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) return '—';
  let i = UNITS.findIndex(([s]) => seconds >= s);
  if (i < 0) i = UNITS.length - 1;
  while (i > 0 && Number(fixed(seconds / UNITS[i][0])) * UNITS[i][0] >= UNITS[i - 1][0]) i--;
  const [size, unit] = UNITS[i];
  return `${fixed(seconds / size)} ${unit}`;
}

/** Simulated seconds per real second. */
export function formatWarp(warp: number): string {
  if (!Number.isFinite(warp)) return '—';
  return warp <= 0 ? 'paused' : `${formatDuration(warp)}/s`;
}

export const WARP_STEPS: readonly number[] = [1, 60, 3600, 6 * 3600, DAY, 7 * DAY, 30 * DAY, YEAR, 10 * YEAR];

/** The next rung of the warp ladder in direction `dir`, from the highest rung not above `current`. */
export function nextWarp(current: number, dir: 1 | -1): number {
  let i = 0;
  for (let k = 0; k < WARP_STEPS.length; k++) if (WARP_STEPS[k] <= current) i = k;
  return WARP_STEPS[Math.min(WARP_STEPS.length - 1, Math.max(0, i + dir))];
}

const J2000_MS = Date.UTC(2000, 0, 1, 12, 0, 0);

/** The largest |ms| from the Unix epoch that a JavaScript Date can hold. */
const MAX_DATE_MS = 8.64e15;

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/**
 * Simulated time (s since J2000) as a calendar date, "YYYY-MM-DD hh:mm UTC". Years past 9999 get more
 * digits and years before 0 a minus sign. Times outside the Date range, or non-finite, are "—".
 * The ~64 s TDB−UTC offset is ignored.
 */
export function formatDate(t: number): string {
  const ms = J2000_MS + t * 1000;
  if (!(Math.abs(ms) <= MAX_DATE_MS)) return '—';
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const year = y < 0 ? `-${pad(-y, 4)}` : pad(y, 4);
  return `${year}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}
```

**Step 4:** Run it and see it pass. **Commit:** `feat(ui): time and warp formatting helpers`

## Task 3: Camera math (`src/render/cameraMath.ts`)

**Step 1: Failing test** `src/render/cameraMath.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  clampElevation, displayRadius, logLerp, MAX_ELEVATION, smoothstep, sphericalToCartesian, worldPerPixel, zoomDistance,
} from './cameraMath';

describe('cameraMath', () => {
  it('converts z-up spherical coordinates', () => {
    const [x, y, z] = sphericalToCartesian(2, 0, 0);
    expect([x, y, z]).toEqual([2, 0, 0]);
    const [, , z2] = sphericalToCartesian(1, 0.3, Math.PI / 2);
    expect(z2).toBeCloseTo(1, 12);
    const [x3, y3] = sphericalToCartesian(1, Math.PI / 2, 0);
    expect(x3).toBeCloseTo(0, 12);
    expect(y3).toBeCloseTo(1, 12);
  });

  it('clamps elevation just short of the poles', () => {
    expect(clampElevation(10)).toBe(MAX_ELEVATION);
    expect(clampElevation(-10)).toBe(-MAX_ELEVATION);
    expect(clampElevation(0.2)).toBe(0.2);
  });

  it('interpolates distances logarithmically', () => {
    expect(logLerp(1, 100, 0)).toBe(1);
    expect(logLerp(1, 100, 0.5)).toBeCloseTo(10, 12);
    expect(logLerp(1, 100, 1)).toBeCloseTo(100, 10);
  });

  it('smoothstep is clamped and symmetric', () => {
    expect(smoothstep(-1)).toBe(0);
    expect(smoothstep(0.5)).toBe(0.5);
    expect(smoothstep(2)).toBe(1);
  });

  it('zooms exponentially within limits', () => {
    expect(zoomDistance(100, 0, 1, 1e3)).toBe(100);
    expect(zoomDistance(100, 1000, 1, 1e3)).toBeGreaterThan(100);
    expect(zoomDistance(100, -1e6, 1, 1e3)).toBe(1);
    expect(zoomDistance(100, 1e6, 1, 1e3)).toBe(1e3);
  });

  it('keeps bodies at least minRadiusPx on screen', () => {
    // 90° vertical FOV, 2 px tall viewport, at distance 1: one pixel spans 1 world unit.
    expect(worldPerPixel(1, Math.PI / 2, 2)).toBeCloseTo(1, 12);
    expect(displayRadius(0.1, 1, Math.PI / 2, 2, 3)).toBeCloseTo(3, 12);
    expect(displayRadius(10, 1, Math.PI / 2, 2, 3)).toBe(10);
  });
});
```

**Step 2:** Run it and see it fail.

**Step 3: Implement** `src/render/cameraMath.ts`:

```ts
/** Camera position on a sphere around the origin. z is up (the ecliptic pole). */
export function sphericalToCartesian(distance: number, azimuth: number, elevation: number): [number, number, number] {
  const c = Math.cos(elevation);
  return [distance * c * Math.cos(azimuth), distance * c * Math.sin(azimuth), distance * Math.sin(elevation)];
}

export const MAX_ELEVATION = Math.PI / 2 - 1e-3;

export function clampElevation(elevation: number): number {
  return Math.max(-MAX_ELEVATION, Math.min(MAX_ELEVATION, elevation));
}

/** Interpolates on a log scale, so flying from 1e12 m to 1e7 m feels uniform. */
export function logLerp(a: number, b: number, t: number): number {
  return a * Math.pow(b / a, t);
}

export function smoothstep(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

const ZOOM_PER_WHEEL_UNIT = 0.0015;

export function zoomDistance(distance: number, wheelDeltaY: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, distance * Math.exp(wheelDeltaY * ZOOM_PER_WHEEL_UNIT)));
}

/** World units covered by one screen pixel at `distance` from a perspective camera. */
export function worldPerPixel(distance: number, fovY: number, viewportHeightPx: number): number {
  return (2 * distance * Math.tan(fovY / 2)) / viewportHeightPx;
}

/** The real radius, or the radius that spans `minRadiusPx` pixels, whichever is larger. */
export function displayRadius(
  realRadius: number, distance: number, fovY: number, viewportHeightPx: number, minRadiusPx: number,
): number {
  return Math.max(realRadius, minRadiusPx * worldPerPixel(distance, fovY, viewportHeightPx));
}
```

**Step 4:** Run it and see it pass. **Commit:** `feat(render): camera and on-screen scale math`

## Task 4: Solar System scenario with the Moon (`src/scenarios/`)

**Files:** create `src/scenarios/types.ts`, `src/scenarios/solarSystem.ts`, `src/scenarios/index.ts`, `src/scenarios/solarSystem.test.ts`.

**Step 1:** Create `src/scenarios/types.ts`:

```ts
import type { BodyInit } from '../physics/state';

export type ScenarioId = 'solar-system';

export interface ScenarioBody extends BodyInit {
  name: string;
  /** CSS colour used until textures arrive (M3). */
  color: string;
  /** Emits light and is drawn unlit. */
  star?: boolean;
}

export interface Scenario {
  id: ScenarioId;
  name: string;
  /** Fixed integration step (s). */
  dt: number;
  softening?: number;
  bodies: ScenarioBody[];
  initialView: { focus: string; distance: number };
}
```

**Step 2: Failing test** `src/scenarios/solarSystem.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { DAY, YEAR } from '../physics/constants';
import { solarSystemJ2000 } from '../physics/ephemeris';
import { computeParents } from '../physics/hill';
import { Simulation } from '../physics/simulation';
import { loadScenario } from './index';
import { solarSystemScenario } from './solarSystem';

const dist = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe('solarSystemScenario', () => {
  it('has the Sun, eight planets and the Moon, each with a colour', () => {
    const sc = solarSystemScenario();
    expect(sc.bodies.map((b) => b.name)).toEqual([
      'Sun', 'Mercury', 'Venus', 'Earth', 'Moon', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune',
    ]);
    for (const b of sc.bodies) expect(b.color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(sc.bodies.filter((b) => b.star).map((b) => b.name)).toEqual(['Sun']);
    expect(loadScenario('solar-system').bodies).toHaveLength(10);
  });

  it('splits the Earth–Moon barycentre without moving it', () => {
    const sc = solarSystemScenario();
    const emb = solarSystemJ2000().find((b) => b.name === 'Earth')!;
    const earth = sc.bodies.find((b) => b.name === 'Earth')!;
    const moon = sc.bodies.find((b) => b.name === 'Moon')!;
    const M = earth.mass + moon.mass;
    const com = {
      x: (earth.mass * earth.x + moon.mass * moon.x) / M,
      y: (earth.mass * earth.y + moon.mass * moon.y) / M,
      z: (earth.mass * earth.z + moon.mass * moon.z) / M,
    };
    expect(dist(com, emb)).toBeLessThan(1); // metres
    const comV = {
      x: (earth.mass * earth.vx + moon.mass * moon.vx) / M,
      y: (earth.mass * earth.vy + moon.mass * moon.vy) / M,
      z: (earth.mass * earth.vz + moon.mass * moon.vz) / M,
    };
    // Measured 3.6e-12 m/s: one ulp at the EMB's ~3e4 m/s. 1e-9 leaves a margin of about 275×.
    expect(dist(comV, { x: emb.vx, y: emb.vy, z: emb.vz })).toBeLessThan(1e-9);
    const d = dist(earth, moon);
    expect(d).toBeGreaterThan(3.56e8);
    expect(d).toBeLessThan(4.07e8);
  });

  it('puts the Moon in Earth’s Hill sphere and keeps it bound for a year', () => {
    const sc = solarSystemScenario();
    const sim = new Simulation({ dt: sc.dt, collisions: false });
    const ids = new Map(sc.bodies.map((b) => [b.name, sim.state.add(b)]));
    expect(computeParents(sim.state).get(ids.get('Moon')!)).toBe(ids.get('Earth'));
    const s = sim.state;
    let min = Infinity, max = 0;
    for (let day = 0; day < YEAR / DAY; day++) {
      sim.advance(DAY);
      const e = s.indexOf(ids.get('Earth')!), m = s.indexOf(ids.get('Moon')!);
      const d = Math.hypot(s.x[m] - s.x[e], s.y[m] - s.y[e], s.z[m] - s.z[e]);
      min = Math.min(min, d);
      max = Math.max(max, d);
    }
    // The real range is 3.56e8–4.07e8 m. Mean elements are approximate, so allow a little more.
    expect(min).toBeGreaterThan(3.5e8);
    expect(max).toBeLessThan(4.1e8);
  });
});
```

**Step 3:** Run it and see it fail.

**Step 4: Implement** `src/scenarios/solarSystem.ts`:

```ts
import { AU, DEG, G } from '../physics/constants';
import { solarSystemJ2000 } from '../physics/ephemeris';
import { elementsToState } from '../physics/kepler';
import type { Scenario, ScenarioBody } from './types';

const GM_EARTH = 3.986004418e14;
const GM_MOON = 4.9028000661e12;
const R_EARTH = 6.371e6;
const R_MOON = 1.7374e6;

/**
 * Mean lunar elements at J2000, relative to Earth, in the ecliptic J2000 frame:
 * L = 218.316°, ϖ = 83.353°, Ω = 125.044°. The phase is good to a few degrees.
 */
const MOON_J2000 = {
  a: 3.844e8,
  e: 0.0549,
  i: 5.145 * DEG,
  node: 125.044 * DEG,
  argPeri: (83.353 - 125.044 + 360) * DEG,
  meanAnomaly: (218.316 - 83.353) * DEG,
};

const COLORS: Record<string, string> = {
  Sun: '#ffd27a',
  Mercury: '#9e9e9e',
  Venus: '#e8cda2',
  Earth: '#3f7fd6',
  Moon: '#bfbfbf',
  Mars: '#c1440e',
  Jupiter: '#d8b48a',
  Saturn: '#e3cf9b',
  Uranus: '#9fd8e0',
  Neptune: '#4466dd',
};

/** Sun, planets and the Moon at J2000. The ephemeris gives the Earth–Moon barycentre, which is split here. */
export function solarSystemScenario(): Scenario {
  const bodies: ScenarioBody[] = [];
  for (const b of solarSystemJ2000()) {
    if (b.name !== 'Earth') {
      bodies.push({ ...b, color: COLORS[b.name], star: b.name === 'Sun' });
      continue;
    }
    const rel = elementsToState(MOON_J2000, GM_EARTH + GM_MOON);
    const fEarth = GM_MOON / (GM_EARTH + GM_MOON);
    const fMoon = GM_EARTH / (GM_EARTH + GM_MOON);
    bodies.push({
      name: 'Earth', color: COLORS.Earth,
      x: b.x - fEarth * rel.x, y: b.y - fEarth * rel.y, z: b.z - fEarth * rel.z,
      vx: b.vx - fEarth * rel.vx, vy: b.vy - fEarth * rel.vy, vz: b.vz - fEarth * rel.vz,
      mass: GM_EARTH / G, radius: R_EARTH,
    });
    bodies.push({
      name: 'Moon', color: COLORS.Moon,
      x: b.x + fMoon * rel.x, y: b.y + fMoon * rel.y, z: b.z + fMoon * rel.z,
      vx: b.vx + fMoon * rel.vx, vy: b.vy + fMoon * rel.vy, vz: b.vz + fMoon * rel.vz,
      mass: GM_MOON / G, radius: R_MOON,
    });
  }
  return {
    id: 'solar-system',
    name: 'Solar System (J2000)',
    dt: 3600,
    bodies,
    initialView: { focus: 'Sun', distance: 4 * AU },
  };
}
```

`src/scenarios/index.ts`:

```ts
import { solarSystemScenario } from './solarSystem';
import type { Scenario, ScenarioId } from './types';

const SCENARIOS: Record<ScenarioId, () => Scenario> = {
  'solar-system': solarSystemScenario,
};

export function loadScenario(id: ScenarioId): Scenario {
  return SCENARIOS[id]();
}
```

**Step 5:** Run it and see it pass. **Commit:** `feat(scenarios): J2000 Solar System with the Moon split from the EMB`

## Task 5: Frame protocol (`src/sim/protocol.ts`)

**Step 1: Failing test** `src/sim/protocol.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { BodyState, Kind } from '../physics/state';
import { frameTransferables, packFrame } from './protocol';

describe('packFrame', () => {
  it('packs exactly `count` bodies into independent, transferable arrays', () => {
    const s = new BodyState(16);
    const a = s.add({ x: 1, y: 2, z: 3, vx: 0, vy: 0, vz: 0, mass: 1, radius: 10 });
    const b = s.add({ x: 4, y: 5, z: 6, vx: 0, vy: 0, vz: 0, mass: 0, radius: 1, kind: Kind.Test });
    const c = s.add({ x: 7, y: 8, z: 9, vx: 0, vy: 0, vz: 0, mass: 2, radius: 20 });
    s.removeById(a);
    const f = packFrame(s, 123, 456);
    expect(f.count).toBe(2);
    expect(f.time).toBe(123);
    expect(f.achievedWarp).toBe(456);
    expect([...f.ids].sort()).toEqual([b, c].sort());
    const ic = [...f.ids].indexOf(c);
    expect([...f.positions.subarray(3 * ic, 3 * ic + 3)]).toEqual([7, 8, 9]);
    expect(f.radii[ic]).toBe(20);
    expect(f.kinds[[...f.ids].indexOf(b)]).toBe(Kind.Test);
    expect(f.positions.length).toBe(6);
    expect(f.ids.buffer.byteLength).toBe(2 * 4);

    s.x[s.indexOf(c)] = 99;
    expect(f.positions[3 * ic]).toBe(7);

    const buffers = frameTransferables(f);
    expect(buffers).toHaveLength(4);
    expect(new Set(buffers).size).toBe(4);
  });
});
```

**Step 2:** Run it and see it fail.

**Step 3: Implement** `src/sim/protocol.ts`:

```ts
import type { BodyState } from '../physics/state';
import type { ScenarioId } from '../scenarios/types';

/** Static, per-body data sent once when a scenario loads. */
export interface BodyInfo {
  id: number;
  name: string;
  color: string;
  radius: number;
  star: boolean;
}

/** One instant of the simulation, packed into exactly-sized arrays that can be transferred. */
export interface FrameSnapshot {
  /** Simulated seconds since the scenario epoch. */
  time: number;
  /** Simulated seconds per real second actually achieved. */
  achievedWarp: number;
  count: number;
  ids: Uint32Array;
  kinds: Uint8Array;
  radii: Float64Array;
  /** x0, y0, z0, x1, ... in metres. */
  positions: Float64Array;
}

export type ToWorker =
  | { type: 'load'; scenario: ScenarioId }
  | { type: 'setWarp'; warp: number }
  | { type: 'setPaused'; paused: boolean }
  /** The page is hidden: stop stepping without touching the user's paused setting. */
  | { type: 'setHidden'; hidden: boolean };

export interface LoadedMessage {
  type: 'loaded';
  bodies: BodyInfo[];
  initialFocusId: number;
  initialDistance: number;
}

export type FromWorker =
  | LoadedMessage
  | { type: 'frame'; frame: FrameSnapshot }
  /** Something in the worker threw; the simulation has stopped. */
  | { type: 'error'; message: string };

export function packFrame(s: BodyState, time: number, achievedWarp: number): FrameSnapshot {
  const n = s.count;
  const positions = new Float64Array(3 * n);
  for (let i = 0; i < n; i++) {
    positions[3 * i] = s.x[i];
    positions[3 * i + 1] = s.y[i];
    positions[3 * i + 2] = s.z[i];
  }
  return {
    time,
    achievedWarp,
    count: n,
    ids: s.id.slice(0, n),
    kinds: s.kind.slice(0, n),
    radii: s.radius.slice(0, n),
    positions,
  };
}

export function frameTransferables(f: FrameSnapshot): ArrayBuffer[] {
  return [f.ids.buffer, f.kinds.buffer, f.radii.buffer, f.positions.buffer] as ArrayBuffer[];
}
```

**Step 4:** Run it and see it pass. **Commit:** `feat(sim): packed transferable frame protocol`

## Task 6: Frame interpolation (`src/sim/interpolate.ts`)

**Step 1: Failing test** `src/sim/interpolate.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { alphaFor, interpolateFrames } from './interpolate';
import type { FrameSnapshot } from './protocol';

function frame(time: number, bodies: [id: number, x: number][]): FrameSnapshot {
  return {
    time,
    achievedWarp: 1,
    count: bodies.length,
    ids: Uint32Array.from(bodies.map(([id]) => id)),
    kinds: new Uint8Array(bodies.length),
    radii: new Float64Array(bodies.length).fill(1),
    positions: Float64Array.from(bodies.flatMap(([, x]) => [x, 0, 0])),
  };
}

describe('interpolation', () => {
  it('alphaFor is the fraction of one frame interval elapsed since the latest frame', () => {
    expect(alphaFor(100, 50, 100)).toBe(0);
    expect(alphaFor(125, 50, 100)).toBe(0.5);
    expect(alphaFor(500, 50, 100)).toBe(1);
    expect(alphaFor(100, 100, 100)).toBe(1);
  });

  it('matches bodies by id even when their order changed', () => {
    const prev = frame(0, [[1, 0], [2, 100]]);
    const curr = frame(10, [[2, 200], [1, 10]]);
    const out = interpolateFrames(prev, curr, 0.5);
    expect(out.time).toBe(5);
    expect(out.positions[0]).toBe(150); // id 2
    expect(out.positions[3]).toBe(5); // id 1
    expect([...out.ids]).toEqual([2, 1]);
  });

  it('uses the latest position for new bodies and when there is no previous frame', () => {
    const curr = frame(10, [[1, 10], [3, 30]]);
    expect(interpolateFrames(frame(0, [[1, 0]]), curr, 0.5).positions[3]).toBe(30);
    expect(interpolateFrames(null, curr, 0.5).positions[0]).toBe(10);
  });

  it('drops bodies removed since the previous frame and passes kinds through', () => {
    const prev = frame(0, [[1, 0], [2, 100], [3, 300]]);
    const curr = frame(10, [[3, 310], [1, 10]]);
    curr.kinds[0] = 1;
    const out = interpolateFrames(prev, curr, 0.5);
    expect(out.count).toBe(2);
    expect([...out.ids]).toEqual([3, 1]);
    expect([...out.positions]).toEqual([305, 0, 0, 5, 0, 0]);
    expect([...out.kinds]).toEqual([1, 0]);
  });

  it('does not modify its inputs', () => {
    const prev = frame(0, [[1, 0]]);
    const curr = frame(10, [[1, 10]]);
    interpolateFrames(prev, curr, 0.5);
    expect(curr.positions[0]).toBe(10);
  });
});
```

**Step 2:** Run it and see it fail.

**Step 3: Implement** `src/sim/interpolate.ts`:

```ts
import type { FrameSnapshot } from './protocol';

export interface RenderFrame {
  time: number;
  achievedWarp: number;
  count: number;
  ids: Uint32Array;
  kinds: Uint8Array;
  radii: Float64Array;
  positions: Float64Array;
}

/**
 * How far to blend from the previous frame to the latest one at wall time `now`. Display runs one frame
 * interval behind the worker, so the blend fraction goes from 0 to 1 over one interval after the latest
 * frame arrives.
 */
export function alphaFor(now: number, prevAt: number, currAt: number): number {
  if (currAt <= prevAt) return 1;
  return Math.min(1, Math.max(0, (now - currAt) / (currAt - prevAt)));
}

/**
 * Linear blend of positions between two frames, matched by id. Bodies absent from `curr` are dropped;
 * bodies new in `curr` use their latest position. Only `positions` is a new array: `ids`, `kinds` and
 * `radii` are the same arrays as in `curr`. The inputs are not modified.
 */
export function interpolateFrames(prev: FrameSnapshot | null, curr: FrameSnapshot, alpha: number): RenderFrame {
  const positions = new Float64Array(curr.positions);
  let time = curr.time;
  if (prev) {
    const a = Math.min(1, Math.max(0, alpha));
    time = prev.time + (curr.time - prev.time) * a;
    const prevIndex = new Map<number, number>();
    for (let i = 0; i < prev.count; i++) prevIndex.set(prev.ids[i], i);
    for (let i = 0; i < curr.count; i++) {
      const j = prevIndex.get(curr.ids[i]);
      if (j === undefined) continue;
      for (let k = 0; k < 3; k++) {
        const p0 = prev.positions[3 * j + k];
        positions[3 * i + k] = p0 + (curr.positions[3 * i + k] - p0) * a;
      }
    }
  }
  return { time, achievedWarp: curr.achievedWarp, count: curr.count, ids: curr.ids, kinds: curr.kinds, radii: curr.radii, positions };
}
```

**Step 4:** Run it and see it pass. **Commit:** `feat(sim): interpolate render frames between worker snapshots`

## Task 7: Budgeted runner (`src/sim/runner.ts`)

**Step 1: Failing test** `src/sim/runner.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { DAY } from '../physics/constants';
import { Simulation } from '../physics/simulation';
import { SimRunner } from './runner';

function makeSim(dt: number) {
  const sim = new Simulation({ dt });
  sim.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
  return sim;
}

function makeRunner(baseDt: number, now: () => number = () => 0) {
  return new SimRunner(makeSim(baseDt), { budgetMs: 8, now, baseDt });
}

describe('SimRunner', () => {
  it('steps the requested amount when within budget and reports the requested warp', () => {
    const runner = makeRunner(60);
    runner.warp = 3600;
    for (let k = 0; k < 60; k++) runner.tick(1 / 60);
    expect(runner.sim.steps).toBe(60);
    expect(runner.sim.time).toBeCloseTo(3600, 6);
    expect(runner.achievedWarp).toBe(3600);
  });

  it('carries fractions of a step between ticks', () => {
    const runner = makeRunner(60);
    runner.warp = 600; // dt = 600 / 60 = 10 s; half-length ticks advance 5 s, so one step every 2 ticks
    for (let k = 0; k < 60; k++) runner.tick(1 / 120);
    expect(runner.sim.dt).toBeCloseTo(10, 12);
    expect(runner.sim.steps).toBe(30);
    expect(runner.sim.time).toBeCloseTo(300, 9);
  });

  it('shrinks dt at low warp so every tick steps once', () => {
    const runner = makeRunner(3600);
    runner.warp = 60;
    for (let k = 0; k < 60; k++) runner.tick(1 / 60);
    expect(runner.sim.dt).toBeCloseTo(1, 12);
    expect(runner.sim.steps).toBe(60);
    expect(runner.sim.time).toBeCloseTo(60, 9);

    runner.warp = DAY;
    for (let k = 0; k < 60; k++) runner.tick(1 / 60);
    expect(runner.sim.dt).toBeCloseTo(1440, 9);
    expect(runner.sim.steps).toBe(120);
    expect(runner.sim.time).toBeCloseTo(60 + DAY, 6);
  });

  it('clamps dt to [minDt, baseDt]', () => {
    const runner = makeRunner(3600);
    runner.warp = 1e6;
    runner.tick(1 / 60);
    expect(runner.sim.dt).toBe(3600);
    runner.warp = 1e-3;
    runner.tick(1 / 60);
    expect(runner.sim.dt).toBe(1e-3);
  });

  it('caps the leftover fraction at one new step when dt changes, so a smaller dt does not replay it as a burst', () => {
    const runner = makeRunner(3600);
    runner.warp = 60; // dt = 1
    runner.tick(0.9 / 60); // carry 0.9 s, no step yet
    expect(runner.sim.steps).toBe(0);
    runner.warp = 6; // dt = 0.1: the 0.9 s carried would be a burst of 9 steps
    runner.tick(1e-4); // 0.0006 s on top of a carry capped just below 0.1 s: one step
    expect(runner.sim.dt).toBeCloseTo(0.1, 12);
    expect(runner.sim.steps).toBe(1);
    expect(runner.achievedWarp).toBe(6);
  });

  it('keeps time moving when the warp changes every tick', () => {
    const runner = makeRunner(3600);
    // A slider sending a new warp every tick: dt alternates between 1 and 1.1 s and each half-length tick
    // carries half a step. Dropping the carry on every dt change would never take a step.
    let expected = 0;
    for (let k = 0; k < 120; k++) {
      runner.warp = k % 2 === 0 ? 60 : 66;
      runner.tick(1 / 120);
      expected += runner.warp / 120;
    }
    expect(expected).toBeCloseTo(63, 9);
    // Each 1.1 s -> 1 s change caps a 1.05 s carry to 1 s, losing 0.05 s per two ticks (3 s in all), and the
    // final carry is under one step: 59 s of 63 s. Dropping the carry instead would give 0.
    expect(runner.sim.time).toBeGreaterThan(0.9 * expected);
    expect(runner.sim.time).toBeLessThanOrEqual(expected + 1e-6);
    expect(runner.achievedWarp).toBe(66);
  });

  it('stops at the wall-clock budget, reports the achieved warp and drops the backlog', () => {
    let clock = 0;
    const runner = makeRunner(1, () => (clock += 1)); // each step "costs" 1 ms
    runner.warp = 1e6;
    const advanced = runner.tick(0.1);
    expect(runner.sim.steps).toBeLessThan(10);
    expect(advanced).toBe(runner.sim.steps);
    expect(runner.achievedWarp).toBeCloseTo(advanced / 0.1, 9);
    runner.warp = 60; // dt stays at baseDt = 1
    const before = runner.sim.steps;
    runner.tick(1 / 120); // with the backlog dropped this is half a step: no step yet
    expect(runner.sim.steps).toBe(before);
  });

  it('does nothing while paused', () => {
    const runner = makeRunner(1);
    runner.warp = 100;
    runner.paused = true;
    expect(runner.tick(1)).toBe(0);
    expect(runner.sim.steps).toBe(0);
    expect(runner.achievedWarp).toBe(0);
  });

  it('ignores a non-finite or negative warp without losing the carried fraction', () => {
    const runner = makeRunner(3600);
    runner.warp = 60;
    runner.tick(1 / 120); // carry 0.5 s at dt = 1
    for (const bad of [NaN, Infinity, -5]) {
      runner.warp = bad;
      expect(runner.tick(1 / 60)).toBe(0);
      expect(runner.achievedWarp).toBe(0);
    }
    expect(runner.sim.dt).toBe(1);
    expect(runner.sim.steps).toBe(0);
    runner.warp = 60;
    runner.tick(1 / 120); // 0.5 + 0.5: one step
    expect(runner.sim.steps).toBe(1);
    expect(Number.isFinite(runner.sim.time)).toBe(true);
    expect(runner.achievedWarp).toBe(60);
  });

  it('treats a zero, negative or NaN realDt as a no-op while running', () => {
    const runner = makeRunner(3600);
    runner.warp = 60;
    runner.tick(1 / 120); // carry 0.5 s
    for (const bad of [0, -1, NaN]) {
      expect(runner.tick(bad)).toBe(0);
      expect(runner.achievedWarp).toBe(60);
    }
    runner.tick(1 / 120);
    expect(runner.sim.steps).toBe(1);
  });

  it('rejects a baseDt or minDt that is not finite and positive', () => {
    const sim = makeSim(1);
    expect(() => new SimRunner(sim, { budgetMs: 8, now: () => 0, baseDt: 0 })).toThrow(RangeError);
    expect(() => new SimRunner(sim, { budgetMs: 8, now: () => 0, baseDt: 1, minDt: NaN })).toThrow(RangeError);
    expect(() => new SimRunner(sim, { budgetMs: 8, now: () => 0, baseDt: 1, minDt: 2 })).toThrow(RangeError);
  });
});
```

**Step 2:** Run it and see it fail.

**Step 3: Implement** `src/sim/runner.ts`:

```ts
import type { Simulation } from '../physics/simulation';

export interface RunnerOptions {
  /**
   * Wall-clock milliseconds per tick after which stepping stops. Soft: the clock is checked after each
   * step, so a tick may overshoot by up to one step's cost (and always takes at least one step).
   */
  budgetMs: number;
  /** Clock in milliseconds; performance.now in the worker, a fake in tests. */
  now: () => number;
  /** The scenario's step (s): the largest dt the runner uses. */
  baseDt: number;
  /** The tick interval the runner is driven at (s); dt is sized so one tick takes one step. Default 1/60. */
  nominalTickS?: number;
  /** The smallest dt (s) the runner uses. Default 1e-3. */
  minDt?: number;
}

const STEP_SLACK = 1e-9;
const CARRY_CAP_SLACK = 1e-9;

function checkPositive(name: string, v: number): void {
  if (!(Number.isFinite(v) && v > 0)) throw new RangeError(`${name} must be finite and > 0, got ${v}`);
}

/**
 * Drives a Simulation at `warp` simulated seconds per real second without exceeding a per-tick time budget.
 *
 * The step is adapted to the warp: dt = clamp(warp · nominalTickS, minDt, baseDt), so at low warp every
 * tick still takes a step instead of one step per many ticks (judder) or per hour (frozen). dt depends on
 * the warp only, not on the jittery real tick length, so it changes only when the warp does; Simulation
 * keeps time continuous across dt changes.
 *
 * When the budget runs out, the backlog is dropped rather than accumulated, so the simulation never spirals,
 * and `achievedWarp` reports the real rate.
 */
export class SimRunner {
  /** Simulated seconds per real second. A non-finite or negative value is treated as 0. */
  warp = 1;
  paused = false;
  achievedWarp = 0;
  private carry = 0;
  private readonly baseDt: number;
  private readonly nominalTickS: number;
  private readonly minDt: number;

  /** Throws RangeError unless baseDt, nominalTickS and minDt are finite and positive, with minDt ≤ baseDt. */
  constructor(
    readonly sim: Simulation,
    private readonly opts: RunnerOptions,
  ) {
    this.baseDt = opts.baseDt;
    this.nominalTickS = opts.nominalTickS ?? 1 / 60;
    this.minDt = opts.minDt ?? 1e-3;
    checkPositive('baseDt', this.baseDt);
    checkPositive('nominalTickS', this.nominalTickS);
    checkPositive('minDt', this.minDt);
    if (this.minDt > this.baseDt) throw new RangeError(`minDt (${this.minDt}) must be <= baseDt (${this.baseDt})`);
  }

  /**
   * Advances for `realDt` seconds of wall time. Returns the simulated seconds actually advanced.
   * Paused: resets the carried fraction and reports 0. A realDt that is not positive is a no-op.
   */
  tick(realDt: number): number {
    if (this.paused) {
      this.carry = 0;
      this.achievedWarp = 0;
      return 0;
    }
    if (!(realDt > 0)) return 0;
    const warp = this.warp;
    if (!(Number.isFinite(warp) && warp > 0)) {
      this.achievedWarp = 0;
      return 0;
    }
    const dt = Math.min(this.baseDt, Math.max(this.minDt, warp * this.nominalTickS));
    if (dt !== this.sim.dt) {
      // The carried fraction was measured against the old dt. Replaying all of it with a smaller dt would be
      // a burst of steps, and dropping it would stall a warp that changes every tick (a dragged slider), so
      // keep at most just under one new step.
      this.sim.dt = dt;
      this.carry = Math.min(this.carry, dt * (1 - CARRY_CAP_SLACK));
    }
    this.carry += warp * realDt;
    const wanted = Math.floor(this.carry / dt + STEP_SLACK);
    const start = this.opts.now();
    let done = 0;
    while (done < wanted) {
      this.sim.step();
      done++;
      if (this.opts.now() - start >= this.opts.budgetMs) break;
    }
    const limited = done < wanted;
    this.carry = limited ? 0 : Math.max(0, this.carry - done * dt);
    this.achievedWarp = limited ? (done * dt) / realDt : warp;
    return done * dt;
  }
}
```

The test uses `runner.sim.steps`; `Simulation` exposes a read-only `steps` since the M1 fixes. If it doesn't, stop and report.

**Step 4:** Run it and see it pass. **Commit:** `feat(sim): budgeted runner with honest achieved warp`

## Task 8: Worker and main-thread client

**Files:** create `src/sim/worker.ts` and `src/sim/client.ts`. These are covered by typecheck and build plus the smoke test in Task 11; there are no unit tests.

**Step 1:** `src/sim/worker.ts`:

```ts
import { Simulation } from '../physics/simulation';
import { loadScenario } from '../scenarios';
import { frameTransferables, packFrame, type BodyInfo, type FromWorker, type ToWorker } from './protocol';
import { SimRunner } from './runner';

/** The subset of DedicatedWorkerGlobalScope this file uses (the project's lib is DOM, not WebWorker). */
interface WorkerScope {
  postMessage(message: FromWorker, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
}
const scope = self as unknown as WorkerScope;

const TICK_MS = 1000 / 60;
const STEP_BUDGET_MS = 8;
/** Longest wall-clock gap counted in one tick (for example after the tab was in the background). */
const MAX_TICK_S = 0.1;

let runner: SimRunner | null = null;
let warp = 86_400;
let paused = false;
/** The page is hidden: stepping stops, but the user's `paused` setting is kept. */
let hidden = false;
let last = performance.now();
/** Set by every message, so the next tick posts a frame even if the simulated time did not move. */
let dirty = true;
let lastPostedTime = NaN;

/** Reports an error to the main thread and stops the simulation, so a broken state is not stepped again. */
function fail(err: unknown): void {
  runner = null;
  const message = err instanceof Error ? err.message : String(err);
  scope.postMessage({ type: 'error', message });
}

function handle(msg: ToWorker): void {
  switch (msg.type) {
    case 'load': {
      const scenario = loadScenario(msg.scenario);
      const sim = new Simulation({ dt: scenario.dt, softening: scenario.softening });
      const bodies: BodyInfo[] = scenario.bodies.map((b) => ({
        id: sim.state.add(b),
        name: b.name,
        color: b.color,
        radius: b.radius,
        star: b.star ?? false,
      }));
      runner = new SimRunner(sim, {
        budgetMs: STEP_BUDGET_MS, now: () => performance.now(), baseDt: scenario.dt, nominalTickS: TICK_MS / 1000,
      });
      runner.warp = warp;
      runner.paused = paused || hidden;
      const focus = bodies.find((b) => b.name === scenario.initialView.focus) ?? bodies[0];
      scope.postMessage({
        type: 'loaded', bodies, initialFocusId: focus.id, initialDistance: scenario.initialView.distance,
      });
      break;
    }
    case 'setWarp':
      warp = msg.warp;
      if (runner) runner.warp = warp;
      break;
    case 'setPaused':
      paused = msg.paused;
      if (runner) runner.paused = paused || hidden;
      break;
    case 'setHidden':
      hidden = msg.hidden;
      if (runner) runner.paused = paused || hidden;
      break;
  }
}

scope.onmessage = (event) => {
  dirty = true;
  try {
    handle(event.data);
  } catch (err) {
    fail(err);
  }
};

setInterval(() => {
  const now = performance.now();
  const realDt = Math.min((now - last) / 1000, MAX_TICK_S);
  last = now;
  if (!runner) return;
  try {
    runner.tick(realDt);
    runner.sim.drainEvents();
    // Paused (or warp 0): nothing moved, so skip the copy and the post until the time or a setting changes.
    if (!dirty && runner.sim.time === lastPostedTime) return;
    dirty = false;
    lastPostedTime = runner.sim.time;
    const frame = packFrame(runner.sim.state, runner.sim.time, runner.achievedWarp);
    scope.postMessage({ type: 'frame', frame }, frameTransferables(frame));
  } catch (err) {
    fail(err);
  }
}, TICK_MS);
```

Collision events are not used until M5. `Simulation` caps nothing, so the worker drains them each tick to keep memory bounded. `SimRunner` sizes `dt` from the warp, with the scenario's `dt` as the maximum (`baseDt`), so `nominalTickS` must match the tick interval. While paused, no frames are posted; the client keeps showing the latest one.

**Step 2:** `src/sim/client.ts`:

```ts
import { alphaFor, interpolateFrames, type RenderFrame } from './interpolate';
import type { FrameSnapshot, FromWorker, LoadedMessage, ToWorker } from './protocol';

/** Main-thread side of the simulation worker: sends commands, keeps the last two frames and interpolates them. */
export class SimClient {
  onLoaded: ((msg: LoadedMessage) => void) | null = null;
  /** The worker reported an error, failed to load, or sent a message that could not be read. */
  onError: ((message: string) => void) | null = null;
  latest: FrameSnapshot | null = null;
  private prev: FrameSnapshot | null = null;
  private prevAt = 0;
  private latestAt = 0;
  private readonly worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

  constructor() {
    this.worker.onmessage = (event: MessageEvent<FromWorker>) => {
      const msg = event.data;
      switch (msg.type) {
        case 'loaded':
          this.prev = null;
          this.latest = null;
          this.onLoaded?.(msg);
          break;
        case 'frame':
          this.prev = this.latest;
          this.prevAt = this.latestAt;
          this.latest = msg.frame;
          this.latestAt = performance.now();
          break;
        case 'error':
          this.onError?.(msg.message);
          break;
      }
    };
    this.worker.onerror = (event: ErrorEvent) => {
      event.preventDefault();
      this.onError?.(event.message || 'The simulation worker failed to start.');
    };
    this.worker.onmessageerror = () => {
      this.onError?.('A message from the simulation worker could not be read.');
    };
  }

  send(msg: ToWorker): void {
    this.worker.postMessage(msg);
  }

  /** Positions to draw at wall time `now` (ms), or null before the first frame. */
  sample(now: number): RenderFrame | null {
    if (!this.latest) return null;
    return interpolateFrames(this.prev, this.latest, alphaFor(now, this.prevAt, this.latestAt));
  }

  /** Terminates the worker; no callback fires afterwards. */
  dispose(): void {
    this.worker.onmessage = null;
    this.worker.onerror = null;
    this.worker.onmessageerror = null;
    this.onLoaded = null;
    this.onError = null;
    this.worker.terminate();
  }
}
```

**Step 3:** `npm run lint && npm run typecheck && npm run build`. The build output must contain a separate worker chunk: `ls dist/assets` shows a `worker-*.js`. Nothing imports `client.ts` until Task 10, so Rollup drops it from this build; check the chunk with a temporary `import { SimClient } from './sim/client'; console.log(SimClient);` in `main.tsx` (then revert), and again after Task 10.

**Step 4: Commit:** `feat(sim): simulation web worker and interpolating client`

## Task 9: Orbit controller and scene view (`src/render/`)

**Files:** create `src/render/OrbitController.ts`, `src/render/picking.ts` (+ test), `src/render/focus.ts` (+ test) and `src/render/SceneView.ts`.

**Step 1:** `src/render/OrbitController.ts`:

```ts
import type { PerspectiveCamera } from 'three';
import { clampElevation, sphericalToCartesian, zoomDistance } from './cameraMath';

const ROTATE_PER_PX = 0.005;
const CLICK_SLOP_PX = 4;

/** Orbits the camera around the world origin (the focused body, thanks to the floating origin). z is up. */
export class OrbitController {
  distance = 1e11;
  azimuth = -Math.PI / 2;
  elevation = 0.4;
  minDistance = 1;
  maxDistance = 1e15;
  private pointerId: number | null = null;
  private lastX = 0;
  private lastY = 0;
  private moved = 0;

  constructor(
    private readonly el: HTMLElement,
    private readonly onClick: (clientX: number, clientY: number) => void,
    /** Called on every wheel zoom, so an animation that drives the distance can hand it back. */
    private readonly onZoom: () => void = () => {},
  ) {
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointercancel', this.onCancel);
    el.addEventListener('lostpointercapture', this.onCancel);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    el.addEventListener('contextmenu', this.onContextMenu);
  }

  applyTo(camera: PerspectiveCamera): void {
    const [x, y, z] = sphericalToCartesian(this.distance, this.azimuth, this.elevation);
    camera.position.set(x, y, z);
    camera.lookAt(0, 0, 0);
  }

  dispose(): void {
    this.el.removeEventListener('pointerdown', this.onDown);
    this.el.removeEventListener('pointermove', this.onMove);
    this.el.removeEventListener('pointerup', this.onUp);
    this.el.removeEventListener('pointercancel', this.onCancel);
    this.el.removeEventListener('lostpointercapture', this.onCancel);
    this.el.removeEventListener('wheel', this.onWheel);
    this.el.removeEventListener('contextmenu', this.onContextMenu);
  }

  private onDown = (e: PointerEvent): void => {
    // Primary button only, and one pointer at a time: a second finger or a right/middle click is ignored.
    if (e.button !== 0 || this.pointerId !== null) return;
    this.pointerId = e.pointerId;
    this.el.setPointerCapture(e.pointerId);
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.moved = 0;
  };

  private onMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.moved += Math.abs(dx) + Math.abs(dy);
    this.azimuth -= dx * ROTATE_PER_PX;
    this.elevation = clampElevation(this.elevation + dy * ROTATE_PER_PX);
  };

  private onUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    this.el.releasePointerCapture(e.pointerId);
    if (this.moved < CLICK_SLOP_PX) this.onClick(e.clientX, e.clientY);
  };

  /** The browser took the pointer away (touch turned into a gesture, capture lost): end the drag, no click. */
  private onCancel = (e: PointerEvent): void => {
    if (e.pointerId === this.pointerId) this.pointerId = null;
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.distance = zoomDistance(this.distance, e.deltaY, this.minDistance, this.maxDistance);
    this.onZoom();
  };

  private onContextMenu = (e: Event): void => {
    e.preventDefault();
  };
}
```

**Step 2:** `src/render/SceneView.ts`:

```ts
import * as THREE from 'three';
import type { RenderFrame } from '../sim/interpolate';
import type { BodyInfo } from '../sim/protocol';
import { displayRadius, logLerp, smoothstep, worldPerPixel } from './cameraMath';
import { fallbackFocus } from './focus';
import { OrbitController } from './OrbitController';
import { pickBody, type PickCandidate } from './picking';

/** Minimum on-screen radius in pixels ("visual" scale mode). */
const MIN_RADIUS_PX = 3;
const FLY_MS = 1500;
/** Camera distance after flying to a body, in body radii. */
const FOCUS_DISTANCE_RADII = 8;
const STAR_COUNT = 4000;

type Vec3 = [number, number, number];

interface Flight {
  fromOrigin: Vec3;
  start: number;
  d0: number;
  d1: number;
  /** Cleared when the user zooms during the flight: the distance is theirs again, the origin still blends. */
  zoom: boolean;
}

/**
 * Three.js view of the simulation. Positions arrive in float64 metres. Each frame the focus position is
 * subtracted on the CPU (floating origin), so the GPU only ever sees small coordinates. A logarithmic depth
 * buffer covers the range from planet surfaces to the outer Solar System.
 */
export class SceneView {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 1, 1e18);
  private readonly controller: OrbitController;
  private readonly sphere = new THREE.SphereGeometry(1, 64, 32);
  private readonly light = new THREE.PointLight(0xffffff, 3, 0, 0);
  private readonly stars = createStarfield(STAR_COUNT);
  private readonly meshes = new Map<number, THREE.Mesh>();
  private readonly infos = new Map<number, BodyInfo>();
  private origin: Vec3 = [0, 0, 0];
  private focusId: number | null = null;
  private flight: Flight | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.camera.up.set(0, 0, 1);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.05), this.light, this.stars);
    this.controller = new OrbitController(
      canvas,
      (x, y) => this.pickAndFocus(x, y),
      () => {
        if (this.flight) this.flight.zoom = false;
      },
    );
    this.resize();
  }

  setBodies(bodies: BodyInfo[]): void {
    for (const mesh of this.meshes.values()) {
      this.scene.remove(mesh);
      (mesh.material as THREE.Material).dispose();
    }
    this.meshes.clear();
    this.infos.clear();
    this.focusId = null;
    this.flight = null;
    for (const b of bodies) {
      const material = b.star
        ? new THREE.MeshBasicMaterial({ color: b.color })
        : new THREE.MeshStandardMaterial({ color: b.color, roughness: 0.9, metalness: 0 });
      const mesh = new THREE.Mesh(this.sphere, material);
      mesh.userData.id = b.id;
      mesh.visible = false;
      this.scene.add(mesh);
      this.meshes.set(b.id, mesh);
      this.infos.set(b.id, b);
    }
  }

  /** Jump (no animation) to a focus and distance, for example after loading a scenario. */
  setView(focusId: number, distance: number): void {
    this.focusId = focusId;
    this.flight = null;
    this.controller.distance = distance;
    this.controller.minDistance = 1.5 * (this.infos.get(focusId)?.radius ?? 1);
  }

  /** Fly to a body: the origin blends to it and the distance log-interpolates over FLY_MS. */
  focusOn(id: number): void {
    const info = this.infos.get(id);
    if (!info || id === this.focusId) return;
    this.flight = {
      fromOrigin: [...this.origin],
      start: performance.now(),
      d0: this.controller.distance,
      d1: FOCUS_DISTANCE_RADII * info.radius,
      zoom: true,
    };
    this.focusId = id;
    this.controller.minDistance = 1.5 * info.radius;
  }

  focusName(): string {
    return this.focusId === null ? '' : (this.infos.get(this.focusId)?.name ?? '');
  }

  render(frame: RenderFrame, now: number): void {
    const index = new Map<number, number>();
    for (let i = 0; i < frame.count; i++) index.set(frame.ids[i], i);
    const p = frame.positions;

    // The focused body vanished (merged or removed): fly to the largest body left.
    if (this.focusId !== null && !index.has(this.focusId)) {
      const next = fallbackFocus(frame, (id) => this.infos.has(id));
      if (next !== null) this.focusOn(next);
    }

    const fi = this.focusId === null ? undefined : index.get(this.focusId);
    let origin: Vec3 = fi === undefined ? this.origin : [p[3 * fi], p[3 * fi + 1], p[3 * fi + 2]];
    if (this.flight) {
      const t = smoothstep((now - this.flight.start) / FLY_MS);
      const from = this.flight.fromOrigin;
      origin = [
        from[0] + (origin[0] - from[0]) * t,
        from[1] + (origin[1] - from[1]) * t,
        from[2] + (origin[2] - from[2]) * t,
      ];
      if (this.flight.zoom) this.controller.distance = logLerp(this.flight.d0, this.flight.d1, t);
      if (t >= 1) this.flight = null;
    }
    this.origin = origin;
    this.controller.applyTo(this.camera);

    const fovY = THREE.MathUtils.degToRad(this.camera.fov);
    const heightPx = this.canvas.clientHeight || 1;
    for (const [id, mesh] of this.meshes) {
      const i = index.get(id);
      if (i === undefined) {
        mesh.visible = false;
        continue;
      }
      // float64 subtraction on the CPU: only the small relative offset reaches the GPU.
      mesh.position.set(p[3 * i] - origin[0], p[3 * i + 1] - origin[1], p[3 * i + 2] - origin[2]);
      const distance = mesh.position.distanceTo(this.camera.position);
      mesh.scale.setScalar(displayRadius(frame.radii[i], distance, fovY, heightPx, MIN_RADIUS_PX));
      mesh.visible = true;
      if (this.infos.get(id)?.star) this.light.position.copy(mesh.position);
    }
    this.stars.position.copy(this.camera.position);
    this.renderer.render(this.scene, this.camera);
  }

  resize(): void {
    const width = this.canvas.clientWidth || 1;
    const height = this.canvas.clientHeight || 1;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.controller.dispose();
    for (const mesh of this.meshes.values()) (mesh.material as THREE.Material).dispose();
    this.sphere.dispose();
    this.stars.geometry.dispose();
    (this.stars.material as THREE.Material).dispose();
    // No forceContextLoss(): React StrictMode unmounts and remounts the effect on the same canvas, and the
    // new renderer gets the same WebGL context back from getContext(). A lost context would stay lost.
    this.renderer.dispose();
  }

  /**
   * Picks in screen space rather than by ray casting: bodies are often only a few pixels across, so each
   * visible body's centre is projected to pixels and the nearest one within reach (its drawn radius, or
   * MIN_PICK_RADIUS_PX for tiny dots) wins.
   */
  private pickAndFocus(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const fovY = THREE.MathUtils.degToRad(this.camera.fov);
    const heightPx = rect.height || 1;
    const candidates: PickCandidate[] = [];
    const v = new THREE.Vector3();
    for (const [id, mesh] of this.meshes) {
      if (!mesh.visible) continue;
      v.copy(mesh.position).project(this.camera);
      if (v.z < -1 || v.z > 1) continue; // behind the camera or beyond the far plane
      const distance = mesh.position.distanceTo(this.camera.position);
      candidates.push({
        id,
        sx: ((v.x + 1) / 2) * rect.width,
        sy: ((1 - v.y) / 2) * rect.height,
        radiusPx: mesh.scale.x / worldPerPixel(distance, fovY, heightPx),
        depth: v.z,
      });
    }
    const id = pickBody(candidates, clientX - rect.left, clientY - rect.top);
    if (id !== null) this.focusOn(id);
  }
}

/** Background stars that move with the camera and are drawn first, behind everything. */
function createStarfield(count: number): THREE.Points {
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const u = Math.random() * 2 - 1;
    const phi = Math.random() * 2 * Math.PI;
    const s = Math.sqrt(1 - u * u);
    positions[3 * i] = 1000 * s * Math.cos(phi);
    positions[3 * i + 1] = 1000 * s * Math.sin(phi);
    positions[3 * i + 2] = 1000 * u;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  // Opaque on purpose: three.js draws every transparent object after the opaque ones, so a transparent
  // starfield without a depth test would be painted over the planets. 0xbfbfbf is white at 75 %.
  const material = new THREE.PointsMaterial({
    size: 1.5, sizeAttenuation: false, color: 0xbfbfbf, depthTest: false, depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  points.renderOrder = -1;
  points.frustumCulled = false;
  return points;
}
```

**Step 2a (TDD): Screen-space picking.** Ray casting against the meshes missed 3 px dots in the browser smoke test, so `SceneView.pickAndFocus` projects every visible body centre to CSS pixels and picks the nearest within max(drawn radius, 12 px). The pure selection is `src/render/picking.ts`, tested first in `src/render/picking.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { MIN_PICK_RADIUS_PX, pickBody, type PickCandidate } from './picking';

const c = (id: number, sx: number, sy: number, radiusPx = 3, depth = 1): PickCandidate => ({ id, sx, sy, radiusPx, depth });

describe('pickBody', () => {
  it('returns null when nothing is there', () => {
    expect(pickBody([], 10, 10)).toBeNull();
    expect(pickBody([c(1, 100, 100)], 10, 10)).toBeNull();
  });

  it('hits a tiny body within the minimum pick radius', () => {
    expect(pickBody([c(1, 100, 100, 3)], 100 + MIN_PICK_RADIUS_PX, 100)).toBe(1);
    expect(pickBody([c(1, 100, 100, 3)], 100 + MIN_PICK_RADIUS_PX + 0.5, 100)).toBeNull();
  });

  it('uses the on-screen radius when it is larger than the minimum', () => {
    expect(pickBody([c(1, 100, 100, 200)], 250, 100)).toBe(1);
    expect(pickBody([c(1, 100, 100, 200)], 301, 100)).toBeNull();
  });

  it('takes the nearest centre in pixels', () => {
    expect(pickBody([c(1, 100, 100), c(2, 108, 100)], 105, 100)).toBe(2);
    expect(pickBody([c(1, 100, 100), c(2, 108, 100)], 103, 100)).toBe(1);
  });

  it('prefers the nearer body to the camera on a pixel-distance tie', () => {
    expect(pickBody([c(1, 100, 100, 3, 0.9), c(2, 100, 100, 3, 0.5)], 100, 100)).toBe(2);
    expect(pickBody([c(2, 100, 100, 3, 0.5), c(1, 100, 100, 3, 0.9)], 100, 100)).toBe(2);
  });

  it('accepts a custom minimum radius', () => {
    expect(pickBody([c(1, 100, 100, 3)], 105, 100, 4)).toBeNull();
  });
});
```

```ts
/** A body projected to the screen, in CSS pixels relative to the canvas. */
export interface PickCandidate {
  id: number;
  sx: number;
  sy: number;
  /** Displayed radius on screen (px). */
  radiusPx: number;
  /** Normalized device depth (smaller is nearer); breaks ties between overlapping bodies. */
  depth: number;
}

/** Bodies drawn smaller than this still catch a click within this many pixels of their centre. */
export const MIN_PICK_RADIUS_PX = 12;

/**
 * The body whose centre is nearest to (x, y) in pixels, among those within max(radiusPx, minRadiusPx);
 * on a tie the one nearer the camera. Null when none is in reach.
 */
export function pickBody(
  candidates: readonly PickCandidate[], x: number, y: number, minRadiusPx = MIN_PICK_RADIUS_PX,
): number | null {
  let best: PickCandidate | null = null;
  let bestDist = Infinity;
  for (const cand of candidates) {
    const d = Math.hypot(cand.sx - x, cand.sy - y);
    if (d > Math.max(cand.radiusPx, minRadiusPx)) continue;
    if (d < bestDist || (d === bestDist && best !== null && cand.depth < best.depth)) {
      best = cand;
      bestDist = d;
    }
  }
  return best === null ? null : best.id;
}
```

**Step 2b (TDD): Fallback focus.** If the focused body vanishes from the frame (merged or removed), `SceneView.render` flies to the largest body left (frames carry no masses, so the largest radius stands in for the most massive). The pure choice is `src/render/focus.ts`, tested first in `src/render/focus.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { fallbackFocus } from './focus';

const frame = (ids: number[], radii: number[]) => ({
  count: ids.length, ids: Uint32Array.from(ids), radii: Float64Array.from(radii),
});

describe('fallbackFocus', () => {
  it('returns null for an empty frame', () => {
    expect(fallbackFocus(frame([], []))).toBeNull();
  });

  it('picks the body with the largest radius', () => {
    expect(fallbackFocus(frame([4, 7, 9], [6.4e6, 7e8, 7e7]))).toBe(7);
  });

  it('keeps the first of equal radii', () => {
    expect(fallbackFocus(frame([3, 5], [10, 10]))).toBe(3);
  });

  it('skips bodies that are not eligible', () => {
    expect(fallbackFocus(frame([4, 7, 9], [6.4e6, 7e8, 7e7]), (id) => id !== 7)).toBe(9);
    expect(fallbackFocus(frame([4], [1]), () => false)).toBeNull();
  });

  it('ignores only the count, not the capacity, of the arrays', () => {
    const f = { count: 1, ids: Uint32Array.from([2, 8]), radii: Float64Array.from([1, 100]) };
    expect(fallbackFocus(f)).toBe(2);
  });
});
```

```ts
import type { RenderFrame } from '../sim/interpolate';

/**
 * The body to focus when the focused one has vanished (merged or removed). Frames carry no masses, so the
 * largest radius present stands in for "most massive"; the first wins a tie. Null if no body is eligible.
 */
export function fallbackFocus(
  frame: Pick<RenderFrame, 'count' | 'ids' | 'radii'>, eligible: (id: number) => boolean = () => true,
): number | null {
  let best: number | null = null;
  let bestRadius = -Infinity;
  for (let i = 0; i < frame.count; i++) {
    const id = frame.ids[i];
    if (frame.radii[i] > bestRadius && eligible(id)) {
      best = id;
      bestRadius = frame.radii[i];
    }
  }
  return best;
}
```

**Step 3:** `npm run lint && npm run typecheck && npm run build` pass.

**Step 4: Commit:** `feat(render): Three.js scene with floating origin, log depth and orbit camera`

## Task 10: HUD and App wiring

**Files:** create `src/ui/Hud.tsx` and `src/styles.css`; replace `src/App.tsx`; modify `src/main.tsx` to import `./styles.css`.

**Step 1:** `src/styles.css`:

```css
html, body, #root { margin: 0; height: 100%; background: #000; overflow: hidden; }
canvas.viewport { display: block; width: 100vw; height: 100vh; touch-action: none; cursor: grab; }
canvas.viewport:active { cursor: grabbing; }
.hud { position: fixed; inset: 0; pointer-events: none; color: #dfe6f3;
  font: 13px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.hud a, .hud button { pointer-events: auto; }
.hud-top { position: absolute; top: 12px; left: 16px; letter-spacing: 0.04em; }
.hud-top a { color: #8fb3ff; }
.hud-bottom { position: absolute; bottom: 16px; left: 50%; transform: translateX(-50%);
  display: flex; gap: 12px; align-items: center; padding: 8px 14px; white-space: nowrap;
  background: rgba(12, 16, 26, 0.72); border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 10px; backdrop-filter: blur(6px); }
.hud-bottom button { background: rgba(255, 255, 255, 0.06); color: inherit; font: inherit; cursor: pointer;
  border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 6px; padding: 4px 10px; }
.hud-bottom button:hover { background: rgba(255, 255, 255, 0.14); }
.hud-warn { color: #ffb86b; }
.hud-hint { position: absolute; bottom: 66px; left: 50%; transform: translateX(-50%); opacity: 0.55; font-size: 12px; }
.error-overlay { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); max-width: min(480px, 90vw);
  padding: 14px 18px; color: #ffd2d2; background: rgba(40, 10, 14, 0.9); border: 1px solid rgba(255, 120, 120, 0.4);
  border-radius: 10px; font: 14px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; text-align: center; }
```

**Step 2:** `src/ui/Hud.tsx`:

```tsx
import { formatDate, formatWarp } from './format';

export interface HudState {
  time: number;
  warp: number;
  achievedWarp: number;
  paused: boolean;
  focusName: string;
}

interface HudProps {
  state: HudState;
  onSlower: () => void;
  onFaster: () => void;
  onTogglePause: () => void;
}

export function Hud({ state, onSlower, onFaster, onTogglePause }: HudProps) {
  const limited = !state.paused && state.achievedWarp > 0 && state.achievedWarp < state.warp * 0.95;
  return (
    <div className="hud">
      <div className="hud-top">
        ORBITAL SANDBOX · <a href="./legacy/">play the 2022 original</a>
      </div>
      <div className="hud-hint">click a body to fly to it · drag to orbit · scroll to zoom · space pause · , . speed</div>
      <div className="hud-bottom">
        <button type="button" onClick={onSlower} aria-label="Slower">«</button>
        <button type="button" onClick={onTogglePause} aria-label={state.paused ? 'Play' : 'Pause'}>
          {state.paused ? '▶' : '❚❚'}
        </button>
        <button type="button" onClick={onFaster} aria-label="Faster">»</button>
        <span>{formatWarp(state.paused ? 0 : state.warp)}</span>
        {limited && <span className="hud-warn">achieved {formatWarp(state.achievedWarp)}</span>}
        <span>{formatDate(state.time)}</span>
        <span>focus: {state.focusName}</span>
      </div>
    </div>
  );
}
```

**Step 3:** Replace `src/App.tsx`:

```tsx
import { useCallback, useEffect, useRef, useState } from 'react';
import { SceneView } from './render/SceneView';
import { SimClient } from './sim/client';
import { nextWarp } from './ui/format';
import { Hud, type HudState } from './ui/Hud';

const INITIAL_WARP = 86_400; // 1 day per second
const HUD_REFRESH_MS = 250;
const NO_WEBGL = 'WebGL is not available in this browser.';

/** three.js needs WebGL 2. Probed once, on a throwaway canvas, before the scene is built. */
function hasWebGL2(): boolean {
  try {
    return document.createElement('canvas').getContext('webgl2') !== null;
  } catch {
    return false;
  }
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const clientRef = useRef<SimClient | null>(null);
  const controlRef = useRef({ warp: INITIAL_WARP, paused: false });
  const [hud, setHud] = useState<HudState>({
    time: 0, warp: INITIAL_WARP, achievedWarp: 0, paused: false, focusName: '',
  });
  const [webgl] = useState(hasWebGL2);
  const [error, setError] = useState<string | null>(webgl ? null : NO_WEBGL);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !webgl) return;
    let view: SceneView;
    try {
      view = new SceneView(canvas);
    } catch (err) {
      // The probe passed but the renderer still failed (for example a blocklisted GPU). Reported from a
      // microtask: react-hooks/set-state-in-effect forbids a synchronous setState in the effect body.
      console.error(err);
      queueMicrotask(() => setError(NO_WEBGL));
      return;
    }
    // Set by the cleanup. A terminated worker can still have a message in flight, and StrictMode runs this
    // effect twice, so nothing below may touch the view after it was disposed.
    let disposed = false;
    const client = new SimClient();
    clientRef.current = client;
    client.onLoaded = (msg) => {
      if (disposed) return;
      view.setBodies(msg.bodies);
      view.setView(msg.initialFocusId, msg.initialDistance);
    };
    client.onError = (message) => {
      if (!disposed) setError(`Simulation error: ${message}`);
    };
    client.send({ type: 'load', scenario: 'solar-system' });
    client.send({ type: 'setWarp', warp: controlRef.current.warp });
    client.send({ type: 'setPaused', paused: controlRef.current.paused });
    client.send({ type: 'setHidden', hidden: document.hidden });

    let raf = 0;
    const loop = () => {
      if (disposed) return;
      const now = performance.now();
      const frame = client.sample(now);
      if (frame) view.render(frame, now);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const hudTimer = setInterval(() => {
      const latest = client.latest;
      setHud({
        time: latest?.time ?? 0,
        achievedWarp: latest?.achievedWarp ?? 0,
        warp: controlRef.current.warp,
        paused: controlRef.current.paused,
        focusName: view.focusName(),
      });
    }, HUD_REFRESH_MS);

    const onResize = () => view.resize();
    window.addEventListener('resize', onResize);
    // A hidden tab stops the simulation (rAF stops too, so nothing would be drawn) without changing Pause.
    const onVisibility = () => client.send({ type: 'setHidden', hidden: document.hidden });
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(hudTimer);
      window.removeEventListener('resize', onResize);
      client.dispose();
      view.dispose();
      clientRef.current = null;
    };
  }, [webgl]);

  const changeWarp = useCallback((dir: 1 | -1) => {
    const c = controlRef.current;
    c.warp = nextWarp(c.warp, dir);
    clientRef.current?.send({ type: 'setWarp', warp: c.warp });
    setHud((h) => ({ ...h, warp: c.warp }));
  }, []);

  const togglePause = useCallback(() => {
    const c = controlRef.current;
    c.paused = !c.paused;
    clientRef.current?.send({ type: 'setPaused', paused: c.paused });
    setHud((h) => ({ ...h, paused: c.paused }));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A focused control handles its own keys. Space on a HUD button (focused after a click) activates that
      // button natively, so toggling pause here too would fire twice, or pause when "Faster" was meant.
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (e.code === 'Space' && target?.closest('button')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePause();
      } else if (e.key === ',') changeWarp(-1);
      else if (e.key === '.') changeWarp(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [changeWarp, togglePause]);

  return (
    <>
      <canvas ref={canvasRef} className="viewport" />
      <Hud state={hud} onSlower={() => changeWarp(-1)} onFaster={() => changeWarp(1)} onTogglePause={togglePause} />
      {error && (
        <div className="error-overlay" role="alert">
          {error}
        </div>
      )}
    </>
  );
}
```

**Step 4:** In `src/main.tsx`, add `import './styles.css';` as the first import.

**Step 5:** `npm run lint && npm run typecheck && npm test && npm run build` pass. If the react-hooks v7 compiler rules complain, fix the code in the smallest way that keeps the behaviour, and record the change here. (They did not for the first version. The WebGL error overlay added after the final review tripped `react-hooks/set-state-in-effect`; the fix is a WebGL 2 probe in a lazy `useState` initializer, and the rarer failure inside `new SceneView` reports from a `queueMicrotask` callback. The build warns that the main chunk is over 500 kB, which is Three.js; code splitting can wait.)

**Step 6: Commit:** `feat(ui): first playable 3D Solar System with time controls`

## Task 11: Verification and docs

**Step 1:** `npm run lint && npm run typecheck && npm test && npm run build`.

**Step 2: Browser smoke test** (the controller does this with Playwright). Port 5173 is taken on this machine, so:

```bash
npx vite --port 5180 --strictPort   # run in background
```

Open `http://localhost:5180/` and check each of these:
- The console has no errors.
- After about 1 s the canvas shows the Sun and planets on a starfield.
- The HUD date advances.
- Clicking near Earth (or using the screenshot to find it) flies to Earth.
- `http://localhost:5180/legacy/index.html` still works.

Take screenshots for the record, then stop the server.

**Step 3:** In `CLAUDE.md` → Architecture, mark `src/sim/` and `src/render/` as implemented, and add `src/scenarios/` with this description: initial conditions, where `ScenarioBody` = `BodyInit` + name, colour and the star flag. In `docs/plans/review-followups.md`, mark these M2 items as done: worker transfer (`packFrame`), worker typing (a minimal scope cast plus `worker.format = 'es'`). Carry the rest over to M3/M4.

**Step 4: Commit:** `docs: M2 status in CLAUDE.md and follow-ups`
