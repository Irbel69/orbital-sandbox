# M0 + M1: Foundation and Physics Engine — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Preserve the 2022 simulator in `legacy/`, scaffold the Orbital Sandbox app (Vite + TS + React, CI, Pages), and build the fully tested N-body physics engine in `src/physics/`.

**Architecture:** `src/physics/` is a pure TypeScript library: no DOM, no Three.js, SI units. The state is a structure of arrays (`BodyState`), the integrator is Yoshida-4 composed of leapfrog KDK, collisions use a swept test and merge, and debris is massless test particles. A `Simulation` class wraps it all with fixed-step advancing and snapshots. Later milestones (worker, render, UI) consume this API. See `docs/plans/2026-12-07-orbital-sandbox-design.md`.

**Tech Stack:** Node 22, Vite, TypeScript (strict), React 19, Vitest, ESLint (flat config, typescript-eslint), GitHub Actions + Pages.

**Scope:** M0 and M1 only. M2–M7 get their own plans once this API exists.

**Verified up front:** the J2000 ephemeris conversion was checked against JPL Horizons. The error is 1.3e-5 AU at the epoch and 4.6e-5 AU after one year with Yoshida-4 at dt = 6 h. Yoshida-4 at dt = T/200 drifts in energy by 4e-11 over 1,000 orbits at e = 0.3, and its phase error is 5.7e-4 rad after 100 circular orbits. The test tolerances below are based on these numbers. **Never loosen a tolerance to make a test pass: investigate instead.**

---

## Task 0: Feature branch

**Step 1:** Create the branch.

```bash
cd C:/Coding/basic-planetary-simulator
git checkout -b feat/orbital-sandbox
```

---

# M0 — Foundation

## Task 1: Tag the original

**Step 1:** Tag the last original commit, not the docs commit.

```bash
git tag -a v1-legacy bb52187 -m "Original 2D simulator (high school, 2022-2023)"
git show v1-legacy --stat | head -5
```

Expected: the tag points to `bb52187 Timestep shown in seconds per day`.

## Task 2: Move the original into `legacy/`

**Files:**
- Move: `app.js frameCounter.js generalFunction.js index.html menu.js panelStyles.css styles.css` → `legacy/`
- Create: `legacy/README.md`

**Step 1:** Move the files with history.

```bash
mkdir legacy
git mv app.js frameCounter.js generalFunction.js index.html menu.js panelStyles.css styles.css legacy/
```

**Step 2:** Create `legacy/README.md`:

```markdown
# Legacy: the original 2D simulator (2022–2023)

This folder holds the planetary simulator I wrote in high school, before AI coding tools existed. It is kept exactly as it was: same code, same quirks. The tag `v1-legacy` marks the last original commit, and `git log --follow legacy/app.js` shows its full history.

**Play it:** open `index.html` in a browser, or visit `/legacy/` on the live site.

**What it does:** 2D Newtonian gravity for the Sun and the eight planets. You can edit each planet's mass (in kg or in other planets' masses) and speed, change the time speed, pan and zoom, and turn on collisions and real-size radii.

Its successor, **Orbital Sandbox**, lives at the root of this repo.
```

**Step 3:** Verify that nothing inside the files changed. Only the paths moved.

```bash
git diff --cached -M --stat
```

Expected: 7 renames at 100% similarity, plus 1 new file.

**Step 4:** Open `legacy/index.html` in a browser. The planets orbit as before; it uses only relative paths.

**Step 5: Commit**

```bash
git add legacy/README.md
git commit -m "chore: move original 2D simulator into legacy/"
```

## Task 3: Scaffold Vite + TypeScript + React

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.tsx`, `src/App.tsx`, `.gitignore`

**Step 1:** Create `package.json`:

```json
{
  "name": "orbital-sandbox",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview",
    "test": "vitest run",
    "test:watch": "vitest",
    "lint": "eslint .",
    "typecheck": "tsc --noEmit"
  }
}
```

**Step 2:** Install the dependencies. Let npm resolve the current versions.

```bash
npm install react react-dom
npm install -D vite @vitejs/plugin-react typescript vitest @types/react @types/react-dom eslint @eslint/js typescript-eslint globals eslint-plugin-react-hooks
```

**Step 3:** Create `.gitignore`:

```
node_modules/
dist/
coverage/
test-results/
playwright-report/
*.log
.DS_Store
```

**Step 4:** Create `tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noFallthroughCasesInSwitch": true,
    "isolatedModules": true,
    "resolveJsonModule": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": ["vite/client"]
  },
  "include": ["src"]
}
```

**Step 5:** Create `vite.config.ts`. The `copyLegacy` plugin ships `legacy/` untouched into `dist/legacy/`. `base: './'` makes the build work under the GitHub Pages subpath.

```ts
import { cpSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

function copyLegacy(): Plugin {
  let root = process.cwd();
  let outDir = 'dist';
  return {
    name: 'copy-legacy',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      cpSync(resolve(root, 'legacy'), resolve(outDir, 'legacy'), { recursive: true });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), copyLegacy()],
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    passWithNoTests: true,
  },
});
```

**Step 6:** Create `index.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Orbital Sandbox</title>
    <style>html, body { margin: 0; background: #05060a; }</style>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

**Step 7:** Create `src/main.tsx`:

```tsx
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
```

**Step 8:** Create `src/App.tsx`. This is a placeholder until M2.

```tsx
export function App() {
  return (
    <main
      style={{
        fontFamily: 'system-ui, sans-serif',
        color: '#e6e8ef',
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
      }}
    >
      <div style={{ textAlign: 'center' }}>
        <h1>Orbital Sandbox</h1>
        <p>A 3D Newtonian gravity sandbox, under construction.</p>
        <p>
          <a href="./legacy/" style={{ color: '#7aa2ff' }}>
            Play the original 2D simulator (2022)
          </a>
        </p>
      </div>
    </main>
  );
}
```

**Step 9:** Verify.

```bash
npm run typecheck
npm test
npm run build
ls dist dist/legacy
```

Expected: typecheck passes; vitest reports "No test files found" and exits 0; the build succeeds; `dist/legacy/` contains the 7 original files and `README.md`.

**Step 10:** Run `npm run dev`. `http://localhost:5173/` shows the placeholder page, and `http://localhost:5173/legacy/index.html` shows the original simulator working.

**Step 11: Commit**

```bash
git add package.json package-lock.json tsconfig.json vite.config.ts index.html src .gitignore
git commit -m "chore: scaffold Vite + React + TypeScript app"
```

## Task 4: ESLint

**Files:** Create `eslint.config.js`

**Step 1:**

```js
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

const physicsPurity = 'src/physics must stay pure (see CLAUDE.md)';

export default defineConfig(
  { ignores: ['dist', 'legacy', 'node_modules'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommended,
      reactHooks.configs.flat['recommended-latest'],
    ],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
  },
  {
    files: ['*.config.{ts,js}'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['src/physics/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { regex: '^(\\.\\./)+(sim|render|ui)(/|$)', message: physicsPurity },
            { regex: '^(three|react|react-dom)(/|$)', message: physicsPurity },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'window', message: physicsPurity },
        { name: 'document', message: physicsPurity },
      ],
    },
  },
);
```

**Step 2:** Run `npm run lint`. Expected: no errors. `legacy/` is ignored on purpose.

**Step 3: Commit**

```bash
git add eslint.config.js
git commit -m "chore: add ESLint flat config"
```

## Task 5: CI and GitHub Pages workflow

**Files:** Create `.github/workflows/ci.yml`

**Step 1:**

```yaml
name: CI

on:
  push:
    branches: [master]
  pull_request:

permissions:
  contents: read

concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm run typecheck
      - run: npm test
      - run: npm run build
      - uses: actions/upload-pages-artifact@v3
        if: github.event_name == 'push' && github.ref == 'refs/heads/master'
        with:
          path: dist

  deploy:
    needs: check
    if: github.event_name == 'push' && github.ref == 'refs/heads/master'
    runs-on: ubuntu-latest
    permissions:
      pages: write
      id-token: write
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
```

**Step 2: Commit**

```bash
git add .github/workflows/ci.yml
git commit -m "ci: lint, typecheck, test, build and deploy to GitHub Pages"
```

**Manual step for the owner, done after the first push and not by Claude:** go to GitHub → Settings → Pages → Source: **GitHub Actions**. Rename the repo to `orbital-sandbox` there as well.

## Task 6: Root README and CLAUDE.md

**Files:** Create `README.md`. Rewrite `CLAUDE.md`.

**Step 1:** Create `README.md`. It is a placeholder; M7 writes the full version.

````markdown
# Orbital Sandbox

A 3D Newtonian gravity sandbox for the browser, in the spirit of Universe Sandbox. **Work in progress.**

## Origin

This project started in 2022 as a 2D Solar System simulator I wrote in high school, before AI coding tools existed. That original is kept, untouched, in [`legacy/`](legacy/) and is playable at `/legacy/` on the live site. The design for the 3D rewrite is in [`docs/plans/`](docs/plans/).

## Development

```bash
npm install
npm run dev     # http://localhost:5173
npm test
npm run build
```
````

**Step 2:** Replace `CLAUDE.md` with:

````markdown
# CLAUDE.md

## What this is

**Orbital Sandbox** is a 3D Newtonian gravity sandbox for the browser, in the spirit of Universe Sandbox. It is being rebuilt from a 2D simulator that the owner wrote in high school (2022–2023, before AI tools).

- `legacy/` holds the original 2D simulator. **Never modify anything in it.** It is a historical artifact (tag `v1-legacy`), deployed as is at `/legacy/`.
- Everything else is the new app. The design is in `docs/plans/2026-12-07-orbital-sandbox-design.md`, with one plan per milestone in `docs/plans/`.

## Commands

```bash
npm run dev         # Vite dev server; /legacy/index.html also works
npm test            # Vitest, run once
npm run test:watch
npm run lint
npm run typecheck
npm run build       # tsc + vite build; copies legacy/ to dist/legacy/
```

## Architecture

- `src/physics/`: pure TypeScript N-body engine. It **must not import** DOM, Three.js, React, or anything from `sim/`, `render/` or `ui/`.
  - SI units (m, kg, s); the frame is ecliptic J2000 with z up.
  - `BodyState`: a float64 structure of arrays. Indices change on removal; ids are stable.
  - `Simulation`: fixed `dt`; each step resolves collisions, then spawns or expires debris, then runs one Yoshida-4 step.
  - Debris is massless `Kind.Test` particles.
- `src/sim/` (M2): Web Worker that owns a `Simulation` and streams snapshots.
- `src/render/` (M2+): Three.js with a floating origin and a log depth buffer.
- `src/ui/` (M4+): React; never touches the scene per frame.

## Conventions

- Physics is built with TDD, and the tests assert physical invariants: energy, momentum, Kepler, and JPL Horizons fixtures. Every tolerance is justified by a measurement. Never loosen one to make a test pass.
- Commit or push only when asked. Work on feature branches; `master` is the default branch.
- The UI and the docs for users are in English.
````

**Step 3: Commit**

```bash
git add README.md CLAUDE.md
git commit -m "docs: root README and CLAUDE.md for Orbital Sandbox"
```

---

# M1 — Physics engine (`src/physics/`)

Every task follows the same loop: write the test, watch it fail, implement, watch it pass, commit. Run a single file with `npx vitest run src/physics/<file>.test.ts`.

## Task 7: Constants and BodyState

**Files:**
- Create: `src/physics/constants.ts`, `src/physics/state.ts`
- Test: `src/physics/state.test.ts`

**Step 1:** Create `src/physics/constants.ts`. It has no test, because it contains only data.

```ts
/** Newtonian constant of gravitation, CODATA 2018 (m³ kg⁻¹ s⁻²). */
export const G = 6.6743e-11;
/** Astronomical unit (m), IAU 2012. */
export const AU = 1.495978707e11;
export const DAY = 86_400;
/** Julian year (s). */
export const YEAR = 365.25 * DAY;
export const DEG = Math.PI / 180;
```

**Step 2: Write the failing test** `src/physics/state.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { BodyState, Kind } from './state';

const body = (x: number, mass = 1) => ({ x, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass, radius: 1 });

describe('BodyState', () => {
  it('assigns unique ids and stores fields', () => {
    const s = new BodyState(2);
    const a = s.add(body(1));
    const b = s.add(body(2, 5));
    expect(a).not.toBe(b);
    expect(s.count).toBe(2);
    expect(s.x[s.indexOf(b)]).toBe(2);
    expect(s.mass[s.indexOf(b)]).toBe(5);
    expect(s.kind[s.indexOf(a)]).toBe(Kind.Massive);
  });

  it('grows past its initial capacity without losing data', () => {
    const s = new BodyState(1);
    for (let i = 0; i < 100; i++) s.add(body(i));
    expect(s.count).toBe(100);
    for (let i = 0; i < 100; i++) expect(s.x[i]).toBe(i);
  });

  it('removeAt moves the last body into the freed slot', () => {
    const s = new BodyState();
    const a = s.add(body(1));
    s.add(body(2));
    const c = s.add(body(3));
    s.removeAt(s.indexOf(a));
    expect(s.count).toBe(2);
    expect(s.indexOf(a)).toBe(-1);
    expect(s.indexOf(c)).toBe(0);
    expect(s.x[0]).toBe(3);
  });

  it('never reuses ids', () => {
    const s = new BodyState();
    const a = s.add(body(1));
    s.removeById(a);
    expect(s.add(body(2))).toBeGreaterThan(a);
  });

  it('marks accelerations stale when membership changes', () => {
    const s = new BodyState();
    s.add(body(1));
    s.accValid = true;
    s.add(body(2));
    expect(s.accValid).toBe(false);
  });

  it('clone is a deep, independent copy that keeps the id counter', () => {
    const s = new BodyState();
    const a = s.add(body(1));
    const c = s.clone();
    c.x[0] = 99;
    const b = c.add(body(2));
    expect(s.x[0]).toBe(1);
    expect(s.count).toBe(1);
    expect(c.count).toBe(2);
    expect(b).toBeGreaterThan(a);
  });

  it('removeAt rejects out-of-range indices', () => {
    const s = new BodyState();
    s.add(body(1));
    expect(() => s.removeAt(-1)).toThrow(RangeError);
    expect(() => s.removeAt(1)).toThrow(RangeError);
    expect(s.count).toBe(1);
  });

  it('invalidate marks accelerations stale', () => {
    const s = new BodyState();
    s.add(body(1));
    s.accValid = true;
    s.invalidate();
    expect(s.accValid).toBe(false);
  });

  it('clone keeps the softening of the cached accelerations', () => {
    const s = new BodyState();
    s.add(body(1));
    s.accSoftening = 7;
    expect(s.clone().accSoftening).toBe(7);
  });

  it('add rejects a massive body without positive finite mass', () => {
    const s = new BodyState();
    for (const mass of [0, -1, NaN, Infinity]) expect(() => s.add(body(0, mass))).toThrow(RangeError);
    expect(s.count).toBe(0);
  });

  it('add accepts a massless test particle but rejects negative or non-finite test mass', () => {
    const s = new BodyState();
    s.add({ ...body(0, 0), kind: Kind.Test });
    expect(s.count).toBe(1);
    for (const mass of [-1, NaN]) expect(() => s.add({ ...body(0, mass), kind: Kind.Test })).toThrow(RangeError);
    expect(s.count).toBe(1);
  });

  it('add rejects negative or non-finite radius and non-finite position or velocity', () => {
    const s = new BodyState();
    expect(() => s.add({ ...body(0), radius: -1 })).toThrow(RangeError);
    expect(() => s.add({ ...body(0), radius: NaN })).toThrow(RangeError);
    for (const f of ['x', 'y', 'z', 'vx', 'vy', 'vz'] as const) {
      expect(() => s.add({ ...body(0), [f]: NaN })).toThrow(RangeError);
      expect(() => s.add({ ...body(0), [f]: Infinity })).toThrow(RangeError);
    }
    expect(s.count).toBe(0);
    s.add({ ...body(0), radius: 0 });
    expect(s.count).toBe(1);
  });
});
```

**Step 3:** Run `npx vitest run src/physics/state.test.ts`. Expected: FAIL, cannot resolve `./state`.

**Step 4: Implement** `src/physics/state.ts`:

```ts
export const Kind = {
  /** Attracts and is attracted. */
  Massive: 0,
  /** Feels gravity from massive bodies but exerts none (debris, tracers). */
  Test: 1,
} as const;
export type Kind = (typeof Kind)[keyof typeof Kind];

export interface BodyInit {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  mass: number;
  radius: number;
  kind?: Kind;
  /** Simulation time (s) when the body was created; used to expire debris. */
  born?: number;
}

const F64_FIELDS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'ax', 'ay', 'az', 'mass', 'radius', 'born'] as const;

/**
 * Structure-of-arrays storage for all bodies, in SI units.
 * Indices are dense (0..count-1) and change when bodies are removed; ids are stable and never reused.
 */
export class BodyState {
  count = 0;
  /** False whenever ax/ay/az no longer match the positions and masses. */
  accValid = false;
  /** Softening (m) that the cached ax/ay/az were computed with. */
  accSoftening = 0;
  x!: Float64Array;
  y!: Float64Array;
  z!: Float64Array;
  vx!: Float64Array;
  vy!: Float64Array;
  vz!: Float64Array;
  ax!: Float64Array;
  ay!: Float64Array;
  az!: Float64Array;
  mass!: Float64Array;
  radius!: Float64Array;
  born!: Float64Array;
  kind!: Uint8Array;
  id!: Uint32Array;
  private capacity = 0;
  private nextId = 1;

  constructor(initialCapacity = 16) {
    this.grow(Math.max(1, initialCapacity));
  }

  /**
   * Appends a body and returns its id.
   * Throws RangeError for non-finite position or velocity, a negative or non-finite radius or mass,
   * or a massive body whose mass is not positive (it would make merges and Hill radii divide by zero).
   */
  add(b: BodyInit): number {
    for (const f of ['x', 'y', 'z', 'vx', 'vy', 'vz'] as const) {
      if (!Number.isFinite(b[f])) throw new RangeError(`${f} must be finite, got ${b[f]}`);
    }
    if (!(Number.isFinite(b.radius) && b.radius >= 0)) {
      throw new RangeError(`radius must be finite and >= 0, got ${b.radius}`);
    }
    const kind = b.kind ?? Kind.Massive;
    if (!(Number.isFinite(b.mass) && b.mass >= 0)) throw new RangeError(`mass must be finite and >= 0, got ${b.mass}`);
    if (kind === Kind.Massive && b.mass === 0) throw new RangeError('a massive body needs mass > 0');
    if (this.count === this.capacity) this.grow(this.capacity * 2);
    const i = this.count++;
    this.x[i] = b.x;
    this.y[i] = b.y;
    this.z[i] = b.z;
    this.vx[i] = b.vx;
    this.vy[i] = b.vy;
    this.vz[i] = b.vz;
    this.ax[i] = 0;
    this.ay[i] = 0;
    this.az[i] = 0;
    this.mass[i] = b.mass;
    this.radius[i] = b.radius;
    this.born[i] = b.born ?? 0;
    this.kind[i] = kind;
    const id = this.nextId++;
    this.id[i] = id;
    this.accValid = false;
    return id;
  }

  indexOf(id: number): number {
    for (let i = 0; i < this.count; i++) if (this.id[i] === id) return i;
    return -1;
  }

  /** Marks the cached accelerations stale. Call after writing positions, masses or kinds directly. */
  invalidate(): void {
    this.accValid = false;
  }

  /**
   * Removes body `i` by moving the last body into its slot.
   * Callers removing several bodies must iterate from high index to low.
   */
  removeAt(i: number): void {
    if (i < 0 || i >= this.count) throw new RangeError(`index ${i} out of range [0, ${this.count})`);
    const last = --this.count;
    if (i !== last) {
      for (const f of F64_FIELDS) this[f][i] = this[f][last];
      this.kind[i] = this.kind[last];
      this.id[i] = this.id[last];
    }
    this.accValid = false;
  }

  removeById(id: number): boolean {
    const i = this.indexOf(id);
    if (i < 0) return false;
    this.removeAt(i);
    return true;
  }

  clone(): BodyState {
    const c = new BodyState(this.count);
    for (const f of F64_FIELDS) c[f].set(this[f].subarray(0, this.count));
    c.kind.set(this.kind.subarray(0, this.count));
    c.id.set(this.id.subarray(0, this.count));
    c.count = this.count;
    c.nextId = this.nextId;
    c.accValid = this.accValid;
    c.accSoftening = this.accSoftening;
    return c;
  }

  private grow(capacity: number): void {
    for (const f of F64_FIELDS) {
      const next = new Float64Array(capacity);
      const prev = this[f] as Float64Array | undefined;
      if (prev) next.set(prev.subarray(0, this.count));
      this[f] = next;
    }
    const kind = new Uint8Array(capacity);
    const id = new Uint32Array(capacity);
    if (this.kind) kind.set(this.kind.subarray(0, this.count));
    if (this.id) id.set(this.id.subarray(0, this.count));
    this.kind = kind;
    this.id = id;
    this.capacity = capacity;
  }
}
```

**Step 5:** Run the test again. Expected: PASS (12 tests).

**Step 6: Commit**

```bash
git add src/physics/constants.ts src/physics/state.ts src/physics/state.test.ts
git commit -m "feat(physics): constants and structure-of-arrays BodyState"
```

## Task 8: Gravity

**Files:**
- Create: `src/physics/gravity.ts`
- Test: `src/physics/gravity.test.ts`

**Step 1: Write the failing test**

```ts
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
```

**Step 2:** Run it. Expected: FAIL, the module is missing.

**Step 3: Implement** `src/physics/gravity.ts`:

```ts
import { G } from './constants';
import { BodyState, Kind } from './state';

// Scratch index lists, reused across calls and grown as needed, so a step allocates nothing.
let massiveIdx = new Int32Array(64);
let testIdx = new Int32Array(64);

/**
 * Fills ax/ay/az with the gravitational acceleration on every body, in O(M² + N·M) for M massive
 * bodies and N test particles.
 * Massive pairs are visited once and contribute ±F, which keeps momentum conservation exact.
 * Test particles then feel every massive body one way; pairs of two test particles are never visited.
 * The result does not depend on the order of the bodies (up to rounding).
 * Records `softening` in `s.accSoftening` so integrators can tell whether the cache matches.
 * `softening` (m) replaces r² with r² + ε² for collisionless systems such as galaxies.
 */
export function computeAccelerations(s: BodyState, softening = 0): void {
  const n = s.count;
  const { x, y, z, ax, ay, az, mass, kind } = s;
  const eps2 = softening * softening;
  if (massiveIdx.length < n) {
    const cap = Math.max(n, 2 * massiveIdx.length);
    massiveIdx = new Int32Array(cap);
    testIdx = new Int32Array(cap);
  }
  const mIdx = massiveIdx, tIdx = testIdx;
  let nm = 0, nt = 0;
  for (let i = 0; i < n; i++) {
    if (kind[i] === Kind.Massive) mIdx[nm++] = i;
    else tIdx[nt++] = i;
  }
  ax.fill(0, 0, n);
  ay.fill(0, 0, n);
  az.fill(0, 0, n);

  // Massive × massive: each pair once, equal and opposite.
  for (let a = 0; a < nm; a++) {
    const i = mIdx[a];
    const xi = x[i], yi = y[i], zi = z[i];
    const gmi = G * mass[i];
    let axi = 0, ayi = 0, azi = 0;
    for (let b = a + 1; b < nm; b++) {
      const j = mIdx[b];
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

  // Massive → test, one way.
  for (let t = 0; t < nt; t++) {
    const i = tIdx[t];
    const xi = x[i], yi = y[i], zi = z[i];
    let axi = 0, ayi = 0, azi = 0;
    for (let b = 0; b < nm; b++) {
      const j = mIdx[b];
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
  s.accValid = true;
  s.accSoftening = softening;
}
```

Note: bodies are first split into massive and test index lists, so a test particle feels every massive body whatever its index (indices change on swap-removal), and pairs of two test particles are never visited. The scratch lists are module-level and only grow, so a step allocates nothing.

**Step 4:** Run it. Expected: PASS (7 tests).

**Step 5: Commit**

```bash
git add src/physics/gravity.ts src/physics/gravity.test.ts
git commit -m "feat(physics): pairwise gravity with test particles and softening"
```

## Task 9: Test helper and integrators (KDK + Yoshida-4)

**Files:**
- Create: `src/physics/testUtils.ts`, `src/physics/integrator.ts`
- Test: `src/physics/integrator.test.ts`

**Step 1:** Create `src/physics/testUtils.ts`:

```ts
import { G } from './constants';
import { BodyState } from './state';

export const M_SUN = 1.989e30;
export const M_EARTH = 5.972e24;
export const M_MOON = 7.342e22;

/** Two bodies in their centre-of-mass frame, starting at periapsis along +x and moving in +y. */
export function twoBody(M: number, m: number, a: number, e: number) {
  const mu = G * (M + m);
  const rp = a * (1 - e);
  const vp = Math.sqrt((mu * (1 + e)) / rp);
  const state = new BodyState();
  const f = m / (M + m), F = M / (M + m);
  state.add({ x: -rp * f, y: 0, z: 0, vx: 0, vy: -vp * f, vz: 0, mass: M, radius: 1 });
  state.add({ x: rp * F, y: 0, z: 0, vx: 0, vy: vp * F, vz: 0, mass: m, radius: 1 });
  return { state, period: 2 * Math.PI * Math.sqrt(a ** 3 / mu), rp, mu };
}

/** Angle of body 1 around body 0 in the xy-plane, in (-π, π]. */
export function relativeAngle(s: BodyState): number {
  return Math.atan2(s.y[1] - s.y[0], s.x[1] - s.x[0]);
}
```

**Step 2: Write the failing test** `src/physics/integrator.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { AU, G } from './constants';
import { linearMomentum, totalEnergy } from './diagnostics';
import { computeAccelerations } from './gravity';
import { kdk, yoshida4 } from './integrator';
import { BodyState, Kind } from './state';
import { M_EARTH, M_MOON, M_SUN, relativeAngle, twoBody } from './testUtils';

describe('integrators', () => {
  it('move a free body in a straight line', () => {
    for (const step of [kdk, yoshida4]) {
      const s = new BodyState();
      s.add({ x: 0, y: 0, z: 0, vx: 10, vy: -2, vz: 1, mass: 1, radius: 1 });
      step(s, 5);
      expect(s.x[0]).toBeCloseTo(50, 9);
      expect(s.y[0]).toBeCloseTo(-10, 9);
      expect(s.z[0]).toBeCloseTo(5, 9);
    }
  });

  it('yoshida4 keeps a circular orbit in phase for 100 orbits at dt = T/200', () => {
    const { state, period } = twoBody(M_SUN, M_EARTH, AU, 0);
    const dt = period / 200;
    for (let k = 0; k < 100 * 200; k++) yoshida4(state, dt);
    // Measured at 5.7e-4 rad, which is a relative period error of about 9e-7.
    expect(Math.abs(relativeAngle(state))).toBeLessThan(1e-3);
    const r = Math.hypot(state.x[1] - state.x[0], state.y[1] - state.y[0]);
    expect(Math.abs(r / AU - 1)).toBeLessThan(1e-6);
  });

  it('yoshida4 bounds energy drift below 1e-8 over 1000 eccentric orbits', () => {
    const { state, period } = twoBody(M_SUN, M_EARTH, AU, 0.3);
    const dt = period / 200;
    const e0 = totalEnergy(state);
    let maxDrift = 0;
    for (let orbit = 0; orbit < 1000; orbit++) {
      for (let k = 0; k < 200; k++) yoshida4(state, dt);
      maxDrift = Math.max(maxDrift, Math.abs((totalEnergy(state) - e0) / e0));
    }
    // Measured at 4e-11.
    expect(maxDrift).toBeLessThan(1e-8);
  });

  it('yoshida4 is far more accurate than kdk at the same dt', () => {
    const phaseError = (step: typeof kdk) => {
      const { state, period } = twoBody(M_SUN, M_EARTH, AU, 0.3);
      const dt = period / 100;
      for (let k = 0; k < 10 * 100; k++) step(state, dt);
      return Math.abs(relativeAngle(state));
    };
    expect(phaseError(yoshida4)).toBeLessThan(phaseError(kdk) / 10);
  });

  it('kdk recomputes cached accelerations computed with a different softening', () => {
    const eps = 1e7;
    const make = () => {
      const s = new BodyState();
      s.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1e24, radius: 1 });
      s.add({ x: 1e7, y: 0, z: 0, vx: 0, vy: 2e3, vz: 0, mass: 1, radius: 1 });
      return s;
    };
    const cached = make();
    computeAccelerations(cached, 0);
    kdk(cached, 60, eps);
    const fresh = make();
    kdk(fresh, 60, eps);
    for (const f of ['x', 'y', 'vx', 'vy'] as const) expect(cached[f][1]).toBe(fresh[f][1]);
  });

  it('yoshida4 conserves momentum and energy for Sun–Earth–Moon plus a test particle', () => {
    const s = new BodyState();
    const vEarth = Math.sqrt((G * M_SUN) / AU);
    const dMoon = 3.844e8;
    const vMoon = Math.sqrt((G * M_EARTH) / dMoon);
    // The test particle sits at index 0, below the massive bodies.
    s.add({ x: 1.5 * AU, y: 0, z: 0, vx: 0, vy: 2.4e4, vz: 0, mass: 0, radius: 1, kind: Kind.Test });
    s.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: M_SUN, radius: 1 });
    s.add({ x: AU, y: 0, z: 0, vx: 0, vy: vEarth, vz: 0, mass: M_EARTH, radius: 1 });
    s.add({ x: AU + dMoon, y: 0, z: 0, vx: 0, vy: vEarth + vMoon, vz: 0, mass: M_MOON, radius: 1 });
    const p0 = linearMomentum(s);
    const e0 = totalEnergy(s);
    const v0 = [s.vx[0], s.vy[0]];
    const dt = 3600;
    for (let k = 0; k < 30 * 24; k++) yoshida4(s, dt);
    const p = linearMomentum(s);
    const dp = Math.hypot(p[0] - p0[0], p[1] - p0[1], p[2] - p0[2]) / (M_EARTH * 3e4);
    const drift = Math.abs((totalEnergy(s) - e0) / e0);
    // Measured at 1.8e-15 (momentum) and 2.2e-16 (energy): round-off level.
    expect(dp).toBeLessThan(1e-13);
    expect(drift).toBeLessThan(1e-14);
    // About 0.28 rad around the Sun at 24 km/s turns the velocity by roughly 6.7 km/s.
    expect(Math.hypot(s.vx[0] - v0[0], s.vy[0] - v0[1])).toBeGreaterThan(1e3);
  });
});
```

This test imports `totalEnergy` from `./diagnostics`, and Task 10's test imports `./testUtils` from Step 1 above. So create `testUtils.ts` (Step 1), then do all of Task 10 (its commit carries `testUtils.ts`), then come back to this step.

**Step 3:** Run it. Expected: FAIL, `./integrator` is missing.

**Step 4: Implement** `src/physics/integrator.ts`:

```ts
import { computeAccelerations } from './gravity';
import { BodyState } from './state';

/**
 * Leapfrog kick-drift-kick: 2nd order, symplectic, time-reversible.
 * Reuses the accelerations left by the previous step when they are still valid
 * and were computed with the same softening.
 */
export function kdk(s: BodyState, dt: number, softening = 0): void {
  if (!s.accValid || s.accSoftening !== softening) computeAccelerations(s, softening);
  const n = s.count;
  const h = dt / 2;
  const { x, y, z, vx, vy, vz, ax, ay, az } = s;
  for (let i = 0; i < n; i++) {
    vx[i] += ax[i] * h;
    vy[i] += ay[i] * h;
    vz[i] += az[i] * h;
    x[i] += vx[i] * dt;
    y[i] += vy[i] * dt;
    z[i] += vz[i] * dt;
  }
  computeAccelerations(s, softening);
  for (let i = 0; i < n; i++) {
    vx[i] += ax[i] * h;
    vy[i] += ay[i] * h;
    vz[i] += az[i] * h;
  }
}

const CBRT2 = Math.cbrt(2);
const W1 = 1 / (2 - CBRT2);
const W0 = -CBRT2 / (2 - CBRT2);

/** Yoshida 4th-order composition of three KDK steps (3 force evaluations per step). */
export function yoshida4(s: BodyState, dt: number, softening = 0): void {
  kdk(s, W1 * dt, softening);
  kdk(s, W0 * dt, softening);
  kdk(s, W1 * dt, softening);
}
```

**Step 5:** Run it. Expected: PASS (6 tests, well under a second).

**Step 6: Commit**

```bash
git add src/physics/integrator.ts src/physics/integrator.test.ts
git commit -m "feat(physics): leapfrog KDK and Yoshida-4 integrators"
```

## Task 10: Diagnostics

**Files:**
- Create: `src/physics/diagnostics.ts` (plus `src/physics/testUtils.ts` from Task 9, Step 1)
- Test: `src/physics/diagnostics.test.ts`

**Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { AU, G } from './constants';
import { angularMomentum, centerOfMass, linearMomentum, totalEnergy } from './diagnostics';
import { BodyState, Kind } from './state';
import { M_EARTH, M_SUN, twoBody } from './testUtils';

describe('diagnostics', () => {
  it('two-body energy is -GMm/2a', () => {
    const { state } = twoBody(M_SUN, M_EARTH, AU, 0.3);
    const expected = (-G * M_SUN * M_EARTH) / (2 * AU);
    expect(totalEnergy(state) / expected).toBeCloseTo(1, 10);
  });

  it('centre-of-mass frame has zero momentum and COM at the origin', () => {
    const { state } = twoBody(M_SUN, M_EARTH, AU, 0.3);
    const p = linearMomentum(state);
    const pScale = M_EARTH * 3e4;
    expect(Math.hypot(...p) / pScale).toBeLessThan(1e-12);
    const com = centerOfMass(state);
    expect(Math.hypot(com.x, com.y, com.z) / AU).toBeLessThan(1e-12);
    expect(com.mass).toBe(M_SUN + M_EARTH);
  });

  it('angular momentum is μ·sqrt(GM a (1-e²)) along +z', () => {
    const e = 0.3;
    const { state, mu } = twoBody(M_SUN, M_EARTH, AU, e);
    const reduced = (M_SUN * M_EARTH) / (M_SUN + M_EARTH);
    const [lx, ly, lz] = angularMomentum(state);
    expect(lz / (reduced * Math.sqrt(mu * AU * (1 - e * e)))).toBeCloseTo(1, 10);
    expect(Math.abs(lx) + Math.abs(ly)).toBe(0);
  });

  it('ignores test particles', () => {
    const { state } = twoBody(M_SUN, M_EARTH, AU, 0);
    const e0 = totalEnergy(state);
    state.add({ x: 2 * AU, y: 0, z: 0, vx: 0, vy: 1e4, vz: 0, mass: 0, radius: 1, kind: Kind.Test });
    expect(totalEnergy(state)).toBe(e0);
  });

  it('centre of mass of a massless system is all zeros, not NaN', () => {
    const s = new BodyState();
    s.add({ x: 5, y: 6, z: 7, vx: 1, vy: 2, vz: 3, mass: 0, radius: 1, kind: Kind.Test });
    expect(centerOfMass(s)).toEqual({ mass: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });
  });
});
```

**Step 2:** Run it. Expected: FAIL.

**Step 3: Implement** `src/physics/diagnostics.ts`:

```ts
import { G } from './constants';
import { BodyState, Kind } from './state';

type Vec3 = [number, number, number];

/** Kinetic + (softened) potential energy of massive bodies (J). */
export function totalEnergy(s: BodyState, softening = 0): number {
  const { x, y, z, vx, vy, vz, mass, kind, count: n } = s;
  const eps2 = softening * softening;
  let kinetic = 0;
  let potential = 0;
  for (let i = 0; i < n; i++) {
    if (kind[i] !== Kind.Massive) continue;
    kinetic += 0.5 * mass[i] * (vx[i] ** 2 + vy[i] ** 2 + vz[i] ** 2);
    for (let j = i + 1; j < n; j++) {
      if (kind[j] !== Kind.Massive) continue;
      const r = Math.sqrt((x[j] - x[i]) ** 2 + (y[j] - y[i]) ** 2 + (z[j] - z[i]) ** 2 + eps2);
      potential -= (G * mass[i] * mass[j]) / r;
    }
  }
  return kinetic + potential;
}

export function linearMomentum(s: BodyState): Vec3 {
  const p: Vec3 = [0, 0, 0];
  for (let i = 0; i < s.count; i++) {
    if (s.kind[i] !== Kind.Massive) continue;
    p[0] += s.mass[i] * s.vx[i];
    p[1] += s.mass[i] * s.vy[i];
    p[2] += s.mass[i] * s.vz[i];
  }
  return p;
}

/** Total angular momentum about the origin. */
export function angularMomentum(s: BodyState): Vec3 {
  const l: Vec3 = [0, 0, 0];
  for (let i = 0; i < s.count; i++) {
    if (s.kind[i] !== Kind.Massive) continue;
    const m = s.mass[i];
    l[0] += m * (s.y[i] * s.vz[i] - s.z[i] * s.vy[i]);
    l[1] += m * (s.z[i] * s.vx[i] - s.x[i] * s.vz[i]);
    l[2] += m * (s.x[i] * s.vy[i] - s.y[i] * s.vx[i]);
  }
  return l;
}

export function centerOfMass(s: BodyState) {
  let mass = 0, x = 0, y = 0, z = 0, vx = 0, vy = 0, vz = 0;
  for (let i = 0; i < s.count; i++) {
    if (s.kind[i] !== Kind.Massive) continue;
    const m = s.mass[i];
    mass += m;
    x += m * s.x[i];
    y += m * s.y[i];
    z += m * s.z[i];
    vx += m * s.vx[i];
    vy += m * s.vy[i];
    vz += m * s.vz[i];
  }
  if (mass === 0) return { mass: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  return { mass, x: x / mass, y: y / mass, z: z / mass, vx: vx / mass, vy: vy / mass, vz: vz / mass };
}
```

**Step 4:** Run it. Expected: PASS (5 tests). Then run Task 9's test if it is still pending.

**Step 5: Commit**

```bash
git add src/physics/testUtils.ts src/physics/diagnostics.ts src/physics/diagnostics.test.ts
git commit -m "feat(physics): energy, momentum and centre-of-mass diagnostics"
```

## Task 11: Kepler (orbital elements ↔ state vectors)

**Files:**
- Create: `src/physics/kepler.ts`
- Test: `src/physics/kepler.test.ts`

**Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { elementsToState, solveKepler, stateToElements } from './kepler';

const MU = 1.32712440041e20;
const angleDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

describe('kepler', () => {
  it('solveKepler satisfies E - e·sinE = M', () => {
    for (const e of [0, 0.1, 0.5, 0.9, 0.99]) {
      for (const M of [-3, -1, 0, 0.5, 2, 3.1, 10]) {
        const E = solveKepler(M, e);
        expect(angleDiff(E - e * Math.sin(E), M)).toBeLessThan(1e-12);
      }
    }
  });

  it('solveKepler converges for e just below 1 and a tiny mean anomaly', () => {
    const e = 1 - 1e-9, M = 1e-9;
    const E = solveKepler(M, e);
    expect(Math.abs(E - e * Math.sin(E) - M)).toBeLessThan(1e-12);
  });

  it('circular orbit has |r| = a and |v| = sqrt(mu/a)', () => {
    const a = 1e11;
    const s = elementsToState({ a, e: 0, i: 0.2, node: 1, argPeri: 0, meanAnomaly: 0.7 }, MU);
    expect(Math.hypot(s.x, s.y, s.z) / a).toBeCloseTo(1, 12);
    expect(Math.hypot(s.vx, s.vy, s.vz) / Math.sqrt(MU / a)).toBeCloseTo(1, 12);
  });

  it('round-trips a generic elliptic orbit', () => {
    const el = { a: 1.5e11, e: 0.3, i: 0.4, node: 1.0, argPeri: 2.0, meanAnomaly: 0.5 };
    const s = elementsToState(el, MU);
    const back = stateToElements(s.x, s.y, s.z, s.vx, s.vy, s.vz, MU);
    expect(back.a / el.a).toBeCloseTo(1, 10);
    expect(back.e).toBeCloseTo(el.e, 10);
    expect(back.i).toBeCloseTo(el.i, 10);
    expect(angleDiff(back.node, el.node)).toBeLessThan(1e-9);
    expect(angleDiff(back.argPeri, el.argPeri)).toBeLessThan(1e-9);
    expect(angleDiff(back.meanAnomaly, el.meanAnomaly)).toBeLessThan(1e-9);
    expect(back.period).toBeCloseTo(2 * Math.PI * Math.sqrt(el.a ** 3 / MU), 0);
  });

  it('round-trips a retrograde inclined orbit', () => {
    const el = { a: 2e11, e: 0.2, i: 2.5, node: 4.0, argPeri: 5.5, meanAnomaly: 3.0 };
    const s = elementsToState(el, MU);
    const back = stateToElements(s.x, s.y, s.z, s.vx, s.vy, s.vz, MU);
    expect(back.a / el.a).toBeCloseTo(1, 10);
    expect(back.e).toBeCloseTo(el.e, 10);
    expect(back.i).toBeCloseTo(el.i, 10);
    expect(angleDiff(back.node, el.node)).toBeLessThan(1e-9);
    expect(angleDiff(back.argPeri, el.argPeri)).toBeLessThan(1e-9);
    expect(angleDiff(back.meanAnomaly, el.meanAnomaly)).toBeLessThan(1e-9);
  });

  it('reports hyperbolic orbits with a < 0, e > 1 and infinite period', () => {
    const r = 1e11;
    const vEscape = Math.sqrt((2 * MU) / r);
    const el = stateToElements(r, 0, 0, 0, 1.5 * vEscape, 0, MU);
    expect(el.a).toBeLessThan(0);
    expect(el.e).toBeGreaterThan(1);
    expect(el.period).toBe(Infinity);
  });

  it('handles equatorial circular orbits without NaN', () => {
    const el = stateToElements(1e11, 0, 0, 0, Math.sqrt(MU / 1e11), 0, MU);
    for (const v of Object.values(el)) expect(Number.isNaN(v)).toBe(false);
    expect(el.i).toBeCloseTo(0, 12);
  });

  it('handles radial (zero angular momentum) states without NaN in the geometry', () => {
    // A body released at rest falls straight in: h = 0, e = 1, the plane is undefined.
    const el = stateToElements(1e11, 2e10, 3e10, 0, 0, 0, MU);
    for (const k of ['a', 'e', 'i', 'node', 'argPeri', 'trueAnomaly', 'period'] as const) {
      expect(Number.isNaN(el[k])).toBe(false);
    }
    expect(el.e).toBeCloseTo(1, 12);
    expect(el.a).toBeCloseTo(Math.hypot(1e11, 2e10, 3e10) / 2, 0);
  });
});
```

**Step 2:** Run it. Expected: FAIL.

**Step 3: Implement** `src/physics/kepler.ts`:

```ts
const TAU = 2 * Math.PI;
const wrap = (a: number) => ((a % TAU) + TAU) % TAU;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Classical elements. Lengths in m, angles in rad. */
export interface OrbitalElements {
  a: number;
  e: number;
  i: number;
  /** Longitude of the ascending node Ω. */
  node: number;
  /** Argument of periapsis ω. */
  argPeri: number;
  meanAnomaly: number;
}

export interface StateVector {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

/**
 * Eccentric anomaly E in [-π, π] for mean anomaly M (elliptic, e < 1), by Newton's method.
 * Solves for |M| in [0, π] and restores the sign: there f(E) = E - e·sinE - |M| is increasing and
 * convex, so Newton started from π converges monotonically even for e close to 1.
 */
export function solveKepler(M: number, e: number): number {
  const m = Math.atan2(Math.sin(M), Math.cos(M));
  const am = Math.abs(m);
  let E = e < 0.8 ? am : Math.PI;
  for (let k = 0; k < 50; k++) {
    const d = (E - e * Math.sin(E) - am) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-15) break;
  }
  return m < 0 ? -E : E;
}

/** Elliptic elements → state relative to the central body. `mu` = G(M + m). */
export function elementsToState(el: OrbitalElements, mu: number): StateVector {
  const { a, e, i, node, argPeri } = el;
  const E = solveKepler(el.meanAnomaly, e);
  const cE = Math.cos(E), sE = Math.sin(E), q = Math.sqrt(1 - e * e);
  const xp = a * (cE - e);
  const yp = a * q * sE;
  const r = a * (1 - e * cE);
  const k = Math.sqrt(mu * a) / r;
  const vxp = -k * sE;
  const vyp = k * q * cE;
  const cO = Math.cos(node), sO = Math.sin(node);
  const cw = Math.cos(argPeri), sw = Math.sin(argPeri);
  const ci = Math.cos(i), si = Math.sin(i);
  const r11 = cO * cw - sO * sw * ci, r12 = -cO * sw - sO * cw * ci;
  const r21 = sO * cw + cO * sw * ci, r22 = -sO * sw + cO * cw * ci;
  const r31 = sw * si, r32 = cw * si;
  return {
    x: r11 * xp + r12 * yp,
    y: r21 * xp + r22 * yp,
    z: r31 * xp + r32 * yp,
    vx: r11 * vxp + r12 * vyp,
    vy: r21 * vxp + r22 * vyp,
    vz: r31 * vxp + r32 * vyp,
  };
}

/**
 * State relative to the central body → elements.
 * Equatorial orbits get node = 0 and angles measured from +x; circular orbits get argPeri = 0.
 * Hyperbolic orbits return a < 0, meanAnomaly = NaN and period = Infinity.
 * Radial states (zero angular momentum, e.g. a body released at rest) have no orbital plane: they
 * are treated as equatorial (i = 0, ĥ = +z), and with e = 1 their meanAnomaly is NaN.
 */
export function stateToElements(
  rx: number, ry: number, rz: number,
  vx: number, vy: number, vz: number,
  mu: number,
): OrbitalElements & { trueAnomaly: number; period: number } {
  const EPS = 1e-11;
  const r = Math.hypot(rx, ry, rz);
  const v2 = vx * vx + vy * vy + vz * vz;
  const rv = rx * vx + ry * vy + rz * vz;
  const hx = ry * vz - rz * vy, hy = rz * vx - rx * vz, hz = rx * vy - ry * vx;
  const h = Math.hypot(hx, hy, hz);
  const ex = ((v2 - mu / r) * rx - rv * vx) / mu;
  const ey = ((v2 - mu / r) * ry - rv * vy) / mu;
  const ez = ((v2 - mu / r) * rz - rv * vz) / mu;
  const e = Math.hypot(ex, ey, ez);
  const a = -mu / (2 * (v2 / 2 - mu / r));
  const radial = h === 0;
  const i = radial ? 0 : Math.acos(clamp(hz / h, -1, 1));

  // In-plane reference direction p: the node line, or +x for an equatorial orbit.
  // q = ĥ × p is 90° ahead of p in the direction of motion.
  const nx = -hy, ny = hx, nLen = Math.hypot(nx, ny);
  const inclined = !radial && nLen > EPS * h;
  const node = inclined ? wrap(Math.atan2(ny, nx)) : 0;
  const px = inclined ? nx / nLen : 1, py = inclined ? ny / nLen : 0;
  const hxu = radial ? 0 : hx / h, hyu = radial ? 0 : hy / h, hzu = radial ? 1 : hz / h;
  const qx = -hzu * py, qy = hzu * px, qz = hxu * py - hyu * px;
  const inPlaneAngle = (ux: number, uy: number, uz: number) =>
    wrap(Math.atan2(ux * qx + uy * qy + uz * qz, ux * px + uy * py));

  const argPeri = e > EPS ? inPlaneAngle(ex, ey, ez) : 0;
  const trueAnomaly = wrap(inPlaneAngle(rx, ry, rz) - argPeri);
  let meanAnomaly = NaN;
  if (e < 1) {
    const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(trueAnomaly / 2), Math.sqrt(1 + e) * Math.cos(trueAnomaly / 2));
    meanAnomaly = wrap(E - e * Math.sin(E));
  }
  const period = a > 0 ? TAU * Math.sqrt(a ** 3 / mu) : Infinity;
  return { a, e, i, node, argPeri, meanAnomaly, trueAnomaly, period };
}
```

**Step 4:** Run it. Expected: PASS (8 tests). The equatorial test checks `Object.values` for NaN; `period` is finite and `meanAnomaly` is defined because e < 1. Two traps the tests guard: Newton started at E = +π for a negative M with e near 1 (e = 0.99, M = -3) steps to E ≈ 0.06, where f' ≈ 0.01, and diverges, so `solveKepler` solves for |M| and restores the sign; and a radial state (h = 0) would give i = acos(0/0) = NaN, so it is treated as equatorial.

**Step 5: Commit**

```bash
git add src/physics/kepler.ts src/physics/kepler.test.ts
git commit -m "feat(physics): Kepler solver and element/state conversions"
```

## Task 12: Hill-sphere hierarchy

**Files:**
- Create: `src/physics/hill.ts`
- Test: `src/physics/hill.test.ts`

**Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { AU } from './constants';
import { computeParents } from './hill';
import { BodyState, Kind, type BodyInit } from './state';
import { M_EARTH, M_MOON, M_SUN } from './testUtils';

const at = (x: number, mass: number, kind: BodyInit['kind'] = Kind.Massive): BodyInit => ({
  x, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass, radius: 1, kind,
});

describe('computeParents', () => {
  it('Moon belongs to Earth, Earth to Sun, Sun to nothing', () => {
    const s = new BodyState();
    const sun = s.add(at(0, M_SUN));
    const moon = s.add(at(AU + 3.844e8, M_MOON));
    const earth = s.add(at(AU, M_EARTH));
    const p = computeParents(s);
    expect(p.get(sun)).toBeNull();
    expect(p.get(earth)).toBe(sun);
    expect(p.get(moon)).toBe(earth);
  });

  it('a body outside every Hill sphere falls back to the most massive body', () => {
    const s = new BodyState();
    const sun = s.add(at(0, M_SUN));
    s.add(at(AU, M_EARTH));
    const far = s.add(at(1.1 * AU, M_MOON));
    expect(computeParents(s).get(far)).toBe(sun);
  });

  it('skips test particles', () => {
    const s = new BodyState();
    s.add(at(0, M_SUN));
    const dust = s.add(at(AU, 0, Kind.Test));
    expect(computeParents(s).has(dust)).toBe(false);
  });
});
```

**Step 2:** Run it. Expected: FAIL.

**Step 3: Implement** `src/physics/hill.ts`:

```ts
import { BodyState, Kind } from './state';

/**
 * Gravitational parent of every massive body (id → parent id, or null for the root).
 * Bodies are processed from heaviest to lightest. A body's parent is the heavier body with the
 * smallest Hill sphere that contains it, r_H = d(parent) · ∛(m / 3M_parent). The root's sphere is
 * infinite, so the root is the fallback.
 */
export function computeParents(s: BodyState): Map<number, number | null> {
  const order: number[] = [];
  for (let i = 0; i < s.count; i++) if (s.kind[i] === Kind.Massive) order.push(i);
  order.sort((a, b) => s.mass[b] - s.mass[a]);

  const parents = new Map<number, number | null>();
  const hill = new Float64Array(s.count);
  const dist = (i: number, j: number) => Math.hypot(s.x[i] - s.x[j], s.y[i] - s.y[j], s.z[i] - s.z[j]);

  order.forEach((i, rank) => {
    if (rank === 0) {
      parents.set(s.id[i], null);
      hill[i] = Infinity;
      return;
    }
    let best = order[0];
    for (let r = 1; r < rank; r++) {
      const j = order[r];
      if (dist(i, j) < hill[j] && hill[j] < hill[best]) best = j;
    }
    parents.set(s.id[i], s.id[best]);
    hill[i] = dist(i, best) * Math.cbrt(s.mass[i] / (3 * s.mass[best]));
  });
  return parents;
}
```

**Step 4:** Run it. Expected: PASS (3 tests).

**Step 5: Commit**

```bash
git add src/physics/hill.ts src/physics/hill.test.ts
git commit -m "feat(physics): Hill-sphere parent hierarchy"
```

## Task 13: Collisions (swept detection and merge)

**Files:**
- Create: `src/physics/collisions.ts`
- Test: `src/physics/collisions.test.ts`

**Step 1: Write the failing test**

```ts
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
    expect(events.map((e) => [e.survivorId, e.absorbedId])).toEqual([
      [b, c],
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
```

**Step 2:** Run it. Expected: FAIL.

**Step 3: Implement** `src/physics/collisions.ts`:

```ts
import { BodyState, Kind } from './state';

export interface CollisionEvent {
  survivorId: number;
  absorbedId: number;
  /** Unit vector from the survivor's centre towards the absorbed body, at the moment of first contact. */
  nx: number;
  ny: number;
  nz: number;
  impactSpeed: number;
  /** Kinetic energy of the relative motion, ½·μ·v² (J). */
  impactEnergy: number;
}

/** A touching pair (i < j) and the time of first contact within the step. */
interface Contact {
  i: number;
  j: number;
  tc: number;
}

/**
 * Finds every pair that touches during the coming step of length `dt`, assuming straight-line
 * relative motion (a swept test, so fast bodies cannot tunnel through each other).
 * Massive + massive pairs merge; a test particle that touches a massive body is removed.
 * Pairs are processed in order of first contact, so the earliest contacts merge first.
 * Returns one event per merge.
 *
 * The merged body is placed at the pair's centre of mass at the start of the step, which can be up
 * to `dt` before the bodies visibly touch. This is intentional: it conserves the centre of mass and
 * the momentum exactly.
 */
export function resolveCollisions(s: BodyState, dt: number): CollisionEvent[] {
  const n = s.count;
  const { kind } = s;
  const contacts: Contact[] = [];

  // Test–test pairs never interact, so only massive × massive and test × massive pairs are visited.
  const massive: number[] = [];
  const other: number[] = [];
  for (let i = 0; i < n; i++) (kind[i] === Kind.Massive ? massive : other).push(i);
  for (let a = 0; a < massive.length; a++) {
    const i = massive[a];
    for (let b = a + 1; b < massive.length; b++) {
      const j = massive[b];
      const tc = contactTime(s, i, j, dt);
      if (tc >= 0) contacts.push({ i, j, tc });
    }
  }
  for (const t of other) {
    for (const m of massive) {
      const i = Math.min(t, m), j = Math.max(t, m);
      const tc = contactTime(s, i, j, dt);
      if (tc >= 0) contacts.push({ i, j, tc });
    }
  }
  if (contacts.length === 0) return [];
  contacts.sort((p, q) => p.tc - q.tc || p.i - q.i || p.j - q.j);

  const dead = new Uint8Array(n);
  const events: CollisionEvent[] = [];
  for (const { i, j, tc } of contacts) {
    if (dead[i] || dead[j]) continue;
    if (kind[i] === Kind.Test) dead[i] = 1;
    else if (kind[j] === Kind.Test) dead[j] = 1;
    else {
      const { event, absorbed } = merge(s, i, j, tc);
      dead[absorbed] = 1;
      if (event) events.push(event);
    }
  }
  // Remove from the highest index down, so swap-removal never moves a body that is still to be removed.
  for (let i = n - 1; i >= 0; i--) if (dead[i]) s.removeAt(i);
  return events;
}

/**
 * Merges massive bodies i and j into the heavier one and returns the index to remove.
 * `tc` is the time of first contact, used for the impact normal. Two bodies of zero total mass
 * (only possible if masses were zeroed after `add`) cannot be merged meaningfully: the lighter is
 * dropped with no event.
 */
function merge(
  s: BodyState,
  i: number,
  j: number,
  tc: number,
): { event: CollisionEvent | null; absorbed: number } {
  const big = s.mass[i] >= s.mass[j] ? i : j;
  const small = big === i ? j : i;
  const m1 = s.mass[big], m2 = s.mass[small], M = m1 + m2;
  if (M === 0) return { event: null, absorbed: small };

  // Separation at first contact, oriented from big to small.
  const sign = big === i ? 1 : -1;
  let nx = sign * (s.x[j] - s.x[i] + (s.vx[j] - s.vx[i]) * tc);
  let ny = sign * (s.y[j] - s.y[i] + (s.vy[j] - s.vy[i]) * tc);
  let nz = sign * (s.z[j] - s.z[i] + (s.vz[j] - s.vz[i]) * tc);
  const len = Math.hypot(nx, ny, nz);
  if (len > 0) {
    nx /= len;
    ny /= len;
    nz /= len;
  } else {
    nx = 1;
    ny = 0;
    nz = 0;
  }
  const impactSpeed = Math.hypot(s.vx[small] - s.vx[big], s.vy[small] - s.vy[big], s.vz[small] - s.vz[big]);
  const impactEnergy = 0.5 * ((m1 * m2) / M) * impactSpeed * impactSpeed;

  s.x[big] = (m1 * s.x[big] + m2 * s.x[small]) / M;
  s.y[big] = (m1 * s.y[big] + m2 * s.y[small]) / M;
  s.z[big] = (m1 * s.z[big] + m2 * s.z[small]) / M;
  s.vx[big] = (m1 * s.vx[big] + m2 * s.vx[small]) / M;
  s.vy[big] = (m1 * s.vy[big] + m2 * s.vy[small]) / M;
  s.vz[big] = (m1 * s.vz[big] + m2 * s.vz[small]) / M;
  s.radius[big] = Math.cbrt(s.radius[big] ** 3 + s.radius[small] ** 3);
  s.mass[big] = M;
  s.invalidate();

  return {
    event: { survivorId: s.id[big], absorbedId: s.id[small], nx, ny, nz, impactSpeed, impactEnergy },
    absorbed: small,
  };
}

/** Relative slack on the early reject, far above rounding, so it never drops a pair the full test keeps. */
const REJECT_SLACK = 1 + 1e-9;

/**
 * Time of first contact of bodies i and j within [0, dt], or -1 if they do not touch.
 * Assumes straight-line relative motion.
 */
function contactTime(s: BodyState, i: number, j: number, dt: number): number {
  const { x, y, z, vx, vy, vz, radius } = s;
  const rx = x[j] - x[i], ry = y[j] - y[i], rz = z[j] - z[i];
  const ux = vx[j] - vx[i], uy = vy[j] - vy[i], uz = vz[j] - vz[i];
  const rr = rx * rx + ry * ry + rz * rz;
  const uu = ux * ux + uy * uy + uz * uz;
  const R = radius[i] + radius[j];
  // Early reject: the gap cannot close if |r| > R + |u|·dt.
  const reach = R + Math.sqrt(uu) * dt;
  if (rr > reach * reach * REJECT_SLACK) return -1;
  const b = rx * ux + ry * uy + rz * uz;
  const t = uu > 0 ? Math.min(dt, Math.max(0, -b / uu)) : 0;
  const dx = rx + ux * t, dy = ry + uy * t, dz = rz + uz * t;
  if (dx * dx + dy * dy + dz * dz >= R * R) return -1;
  // First root of |r + u·t| = R; it lies in [0, t] because the pair touches by time t.
  const c = rr - R * R;
  return c <= 0 || uu === 0 ? 0 : Math.max(0, (-b - Math.sqrt(Math.max(0, b * b - uu * c))) / uu);
}
```

**Step 4:** Run it. Expected: PASS (12 tests).

**Step 5: Commit**

```bash
git add src/physics/collisions.ts src/physics/collisions.test.ts
git commit -m "feat(physics): swept collision detection and momentum-conserving merge"
```

## Task 14: Seeded RNG and debris

**Files:**
- Create: `src/physics/rng.ts`, `src/physics/debris.ts`
- Test: `src/physics/rng.test.ts`, `src/physics/debris.test.ts`

**Step 1:** Create `src/physics/rng.ts`:

```ts
/** A source of uniform numbers in [0, 1). */
export interface Rng {
  next(): number;
}

/**
 * Mulberry32: a small, fast, seedable PRNG returning [0, 1). Deterministic, so tests are
 * reproducible. Its whole state is one uint32 in `state`: save it and assign it back to replay.
 */
export class Mulberry32 implements Rng {
  state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}

export function mulberry32(seed: number): Mulberry32 {
  return new Mulberry32(seed);
}
```

Its test, `src/physics/rng.test.ts` (2 tests; run it and see it fail before writing `rng.ts`):

```ts
import { describe, expect, it } from 'vitest';
import { mulberry32 } from './rng';

describe('mulberry32', () => {
  it('is deterministic for a seed and returns values in [0, 1)', () => {
    const a = mulberry32(42), b = mulberry32(42);
    for (let k = 0; k < 1000; k++) {
      const v = a.next();
      expect(v).toBe(b.next());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('replays the same sequence after its state is restored', () => {
    const r = mulberry32(7);
    r.next();
    const saved = r.state;
    const first = [r.next(), r.next(), r.next()];
    r.state = saved;
    expect([r.next(), r.next(), r.next()]).toEqual(first);
  });
});
```

**Step 2: Write the failing test** `src/physics/debris.test.ts`:

```ts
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
    survivorId: id, absorbedId: 999, nx: 1, ny: 0, nz: 0, impactSpeed: 1e4, impactEnergy: energy,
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
      impactEnergy: DEFAULT_DEBRIS.energyThreshold * 100,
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
```

**Step 3:** Run it. Expected: FAIL.

**Step 4: Implement** `src/physics/debris.ts`:

```ts
import type { CollisionEvent } from './collisions';
import { G, YEAR } from './constants';
import type { Rng } from './rng';
import { BodyState, Kind } from './state';

export interface DebrisOptions {
  /** Minimum impact energy (J) that produces debris. */
  energyThreshold: number;
  /** Global cap on live test particles. */
  maxParticles: number;
  /** Simulated seconds before a particle is removed. */
  lifetime: number;
  /** Half-angle (rad) of the ejection cone around the impact normal. */
  coneAngle: number;
}

export const DEFAULT_DEBRIS: DebrisOptions = {
  energyThreshold: 1e24,
  maxParticles: 5000,
  lifetime: YEAR,
  coneAngle: Math.PI / 3,
};

/**
 * Ejects massless test particles from the survivor of a merge. They are visual only and do not
 * change the mass budget. Count = 64·(1 + log10(E / threshold)), limited by the remaining cap.
 * Each particle starts at 1.05 R inside the cone, at 0.8–1.2 × the escape speed relative to the survivor.
 */
export function spawnDebris(
  s: BodyState,
  ev: CollisionEvent,
  time: number,
  rng: Rng,
  opts: DebrisOptions = DEFAULT_DEBRIS,
): number {
  if (ev.impactEnergy < opts.energyThreshold) return 0;
  const k = s.indexOf(ev.survivorId);
  // A point-like survivor has no surface to eject from (and an infinite escape speed).
  if (k < 0 || !(s.radius[k] > 0)) return 0;
  let live = 0;
  for (let i = 0; i < s.count; i++) if (s.kind[i] === Kind.Test) live++;
  const wanted = Math.floor(64 * (1 + Math.log10(ev.impactEnergy / opts.energyThreshold)));
  const n = Math.min(opts.maxParticles - live, wanted);
  if (n <= 0) return 0;

  const cx = s.x[k], cy = s.y[k], cz = s.z[k];
  const cvx = s.vx[k], cvy = s.vy[k], cvz = s.vz[k];
  const R = s.radius[k];
  const vesc = Math.sqrt((2 * G * s.mass[k]) / R);
  const { nx, ny, nz } = ev;
  // Orthonormal basis (n, u, w).
  const [axx, axy, axz] = Math.abs(nx) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  let ux = axy * nz - axz * ny, uy = axz * nx - axx * nz, uz = axx * ny - axy * nx;
  const ul = Math.hypot(ux, uy, uz);
  ux /= ul;
  uy /= ul;
  uz /= ul;
  const wx = ny * uz - nz * uy, wy = nz * ux - nx * uz, wz = nx * uy - ny * ux;
  const cosMax = Math.cos(opts.coneAngle);

  for (let p = 0; p < n; p++) {
    const cosT = 1 - rng.next() * (1 - cosMax);
    const sinT = Math.sqrt(1 - cosT * cosT);
    const phi = 2 * Math.PI * rng.next();
    const cp = Math.cos(phi), sp = Math.sin(phi);
    const dx = nx * cosT + (ux * cp + wx * sp) * sinT;
    const dy = ny * cosT + (uy * cp + wy * sp) * sinT;
    const dz = nz * cosT + (uz * cp + wz * sp) * sinT;
    const speed = vesc * (0.8 + 0.4 * rng.next());
    s.add({
      x: cx + dx * R * 1.05, y: cy + dy * R * 1.05, z: cz + dz * R * 1.05,
      vx: cvx + dx * speed, vy: cvy + dy * speed, vz: cvz + dz * speed,
      mass: 0, radius: R * 0.005, kind: Kind.Test, born: time,
    });
  }
  return n;
}

/** Removes test particles older than `lifetime`. */
export function expireDebris(s: BodyState, time: number, lifetime: number): void {
  for (let i = s.count - 1; i >= 0; i--) {
    if (s.kind[i] === Kind.Test && time - s.born[i] > lifetime) s.removeAt(i);
  }
}
```

**Step 5:** Run it. Expected: PASS (5 tests). The first spawn test expects `64 * (1 + log10(100)) = 192`.

**Step 6: Commit**

```bash
git add src/physics/rng.ts src/physics/rng.test.ts src/physics/debris.ts src/physics/debris.test.ts
git commit -m "feat(physics): seeded RNG and impact debris as test particles"
```

## Task 15: Stability time step

**Files:**
- Create: `src/physics/timestep.ts`
- Test: `src/physics/timestep.test.ts`

**Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { AU, DAY, YEAR } from './constants';
import { BodyState } from './state';
import { M_EARTH, M_MOON, M_SUN } from './testUtils';
import { maxStableDt } from './timestep';

const at = (x: number, mass: number) => ({ x, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass, radius: 1 });

describe('maxStableDt', () => {
  it('is infinite for a single body', () => {
    const s = new BodyState();
    s.add(at(0, M_SUN));
    expect(maxStableDt(s)).toBe(Infinity);
  });

  it('is about a year / 200 for Sun–Earth', () => {
    const s = new BodyState();
    s.add(at(0, M_SUN));
    s.add(at(AU, M_EARTH));
    expect(maxStableDt(s) / (YEAR / 200)).toBeCloseTo(1, 2);
  });

  it('is limited by the tightest pair (the Moon, about 27.3 d / 200)', () => {
    const s = new BodyState();
    s.add(at(0, M_SUN));
    s.add(at(AU, M_EARTH));
    s.add(at(AU + 3.844e8, M_MOON));
    expect(Math.abs(maxStableDt(s) / ((27.3 * DAY) / 200) - 1)).toBeLessThan(0.01);
  });
});
```

**Step 2:** Run it. Expected: FAIL.

**Step 3: Implement** `src/physics/timestep.ts`:

```ts
import { G } from './constants';
import { BodyState, Kind } from './state';

/**
 * Largest dt that resolves every massive pair's two-body period (separation taken as the semi-major axis)
 * with `stepsPerOrbit` steps. O(n²): call it occasionally, not every step.
 * Returns Infinity with fewer than two massive bodies, and 0 for coincident massive bodies when
 * `softening` is 0, so callers must clamp the result before using it as a step.
 */
export function maxStableDt(s: BodyState, softening = 0, stepsPerOrbit = 200): number {
  const eps2 = softening * softening;
  let minPeriod = Infinity;
  for (let i = 0; i < s.count; i++) {
    if (s.kind[i] !== Kind.Massive) continue;
    for (let j = i + 1; j < s.count; j++) {
      if (s.kind[j] !== Kind.Massive) continue;
      const r2 = (s.x[j] - s.x[i]) ** 2 + (s.y[j] - s.y[i]) ** 2 + (s.z[j] - s.z[i]) ** 2 + eps2;
      const period = 2 * Math.PI * Math.sqrt(r2 ** 1.5 / (G * (s.mass[i] + s.mass[j])));
      if (period < minPeriod) minPeriod = period;
    }
  }
  return minPeriod / stepsPerOrbit;
}
```

**Step 4:** Run it. Expected: PASS (3 tests).

**Step 5: Commit**

```bash
git add src/physics/timestep.ts src/physics/timestep.test.ts
git commit -m "feat(physics): stability-limited time step estimate"
```

## Task 16: Simulation

**Files:**
- Create: `src/physics/simulation.ts`
- Test: `src/physics/simulation.test.ts`

**Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { AU } from './constants';
import { DEFAULT_DEBRIS, type DebrisOptions } from './debris';
import { Simulation } from './simulation';
import { Kind } from './state';
import { M_EARTH, M_SUN, twoBody } from './testUtils';

/** Earth-sized and Moon-sized bodies on a head-on course; they touch after about 500 s. */
function impact(seed = 7, debris: DebrisOptions | null = DEFAULT_DEBRIS) {
  const sim = new Simulation({ dt: 60, seed, debris });
  sim.state.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 6e24, radius: 6.4e6 });
  sim.state.add({ x: 2e7, y: 0, z: 0, vx: -2e4, vy: 0, vz: 0, mass: 7e22, radius: 1.7e6 });
  return sim;
}

/** Every live value of the state, for bit-for-bit comparisons. */
function dump(sim: Simulation) {
  const s = sim.state, n = s.count;
  const f = (a: Float64Array | Uint8Array | Uint32Array) => Array.from(a.subarray(0, n));
  return {
    time: sim.time, count: n, id: f(s.id), kind: f(s.kind), x: f(s.x), y: f(s.y), z: f(s.z),
    vx: f(s.vx), vy: f(s.vy), vz: f(s.vz), mass: f(s.mass), radius: f(s.radius), born: f(s.born),
  };
}

const countKind = (sim: Simulation, kind: Kind) => {
  let n = 0;
  for (let i = 0; i < sim.state.count; i++) if (sim.state.kind[i] === kind) n++;
  return n;
};

describe('Simulation', () => {
  it('advances in whole steps and carries the remainder', () => {
    const sim = new Simulation({ dt: 10 });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
    expect(sim.advance(25)).toBe(2);
    expect(sim.time).toBe(20);
    expect(sim.advance(5)).toBe(1);
    expect(sim.time).toBe(30);
  });

  it('counts steps exactly despite rounding (dt = 0.1, advance 0.3 takes 3 steps)', () => {
    const sim = new Simulation({ dt: 0.1 });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
    expect(sim.advance(0.3)).toBe(3);
    expect(sim.time).toBeCloseTo(0.3, 15);
  });

  it('takes exactly one step per frame, and whole steps over many frames', () => {
    const a = new Simulation({ dt: 1 / 60 });
    a.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
    let steps = 0;
    for (let f = 0; f < 600; f++) steps += a.advance(1 / 60);
    expect(steps).toBe(600);
    expect(a.steps).toBe(600);
    expect(a.time).toBeCloseTo(10, 12);

    const b = new Simulation({ dt: 0.1 });
    b.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
    steps = 0;
    for (let f = 0; f < 600; f++) steps += b.advance(1 / 60);
    expect(steps).toBe(100);
    expect(b.time).toBeCloseTo(10, 12);
  });

  it('computes time from the step count, not by summing dt', () => {
    const sim = new Simulation({ dt: 0.1 });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
    for (let k = 0; k < 1000; k++) sim.step();
    expect(sim.time).toBe(100);
  });

  it('keeps time continuous when dt changes', () => {
    const sim = new Simulation({ dt: 10 });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
    expect(sim.advance(25)).toBe(2);
    sim.dt = 5;
    expect(sim.time).toBe(20);
    expect(sim.advance(10)).toBe(3);
    expect(sim.time).toBe(35);
  });

  it('rejects a step that is not positive and finite', () => {
    for (const dt of [0, -1, NaN, Infinity]) expect(() => new Simulation({ dt })).toThrow(RangeError);
    const sim = new Simulation({ dt: 10 });
    sim.dt = 0;
    expect(() => sim.advance(1)).toThrow(RangeError);
    expect(() => sim.step()).toThrow(RangeError);
  });

  it('rejects advancing by a negative or non-finite amount, leaving the remainder intact', () => {
    const sim = new Simulation({ dt: 10 });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1, radius: 1 });
    sim.advance(5);
    for (const t of [-1, NaN, Infinity]) expect(() => sim.advance(t)).toThrow(RangeError);
    expect(sim.advance(5)).toBe(1);
    expect(sim.time).toBe(10);
  });

  it('restoring a snapshot replays bit-for-bit', () => {
    const { state, period } = twoBody(M_SUN, M_EARTH, AU, 0.2);
    const sim = new Simulation({ dt: period / 200 });
    sim.state = state;
    sim.advance(period / 10);
    const snap = sim.snapshot();
    const x0 = snap.state.x[1];
    sim.advance(period / 2);
    const first = [sim.state.x[1], sim.state.y[1], sim.time];
    expect(snap.state.x[1]).toBe(x0);
    sim.restore(snap);
    sim.advance(period / 2);
    expect([sim.state.x[1], sim.state.y[1], sim.time]).toEqual(first);
  });

  it('merges a head-on impact, records the event and spawns debris', () => {
    const sim = new Simulation({ dt: 60, seed: 7 });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 6e24, radius: 6.4e6 });
    sim.state.add({ x: 2e7, y: 0, z: 0, vx: -2e4, vy: 0, vz: 0, mass: 7e22, radius: 1.7e6 });
    sim.advance(3600);
    const events = sim.drainEvents();
    expect(events).toHaveLength(1);
    expect(sim.drainEvents()).toHaveLength(0);
    let massive = 0, debris = 0;
    for (let i = 0; i < sim.state.count; i++) {
      if (sim.state.kind[i] === Kind.Massive) massive++;
      else debris++;
    }
    expect(massive).toBe(1);
    expect(debris).toBeGreaterThan(0);
  });

  it('can run with collisions disabled', () => {
    const sim = new Simulation({ dt: 60, collisions: false });
    sim.state.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 6e24, radius: 6.4e6 });
    sim.state.add({ x: 1e6, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1, radius: 1 });
    sim.step();
    expect(sim.state.count).toBe(2);
  });

  it('restoring discards undrained events', () => {
    const sim = impact();
    const snap = sim.snapshot();
    sim.advance(3600);
    sim.restore(snap);
    expect(sim.drainEvents()).toHaveLength(0);
  });

  it('restoring a snapshot replays debris bit-for-bit (the RNG is rewound)', () => {
    const sim = impact();
    sim.advance(120);
    const snap = sim.snapshot();
    sim.advance(3480);
    const first = dump(sim);
    expect(countKind(sim, Kind.Test)).toBeGreaterThan(0);
    sim.restore(snap);
    sim.advance(3480);
    expect(dump(sim)).toEqual(first);
  });

  it('two simulations with the same seed and scenario end in identical states', () => {
    const a = impact(3), b = impact(3);
    a.advance(3600);
    b.advance(3600);
    expect(countKind(a, Kind.Test)).toBeGreaterThan(0);
    expect(dump(b)).toEqual(dump(a));
  });

  it('conserves the momentum of the massive bodies across a step that merges and spawns debris', () => {
    // A third body keeps gravity at work during the merge step, and the impactor comes in obliquely.
    const sim = impact();
    sim.state.vy[1] = 3e3;
    sim.state.add({ x: 3e8, y: 4e8, z: 1e8, vx: 500, vy: -800, vz: 100, mass: 2e24, radius: 3e6 });
    const momentum = () => {
      const s = sim.state;
      let px = 0, py = 0, pz = 0, scale = 0;
      for (let i = 0; i < s.count; i++) {
        if (s.kind[i] !== Kind.Massive) continue;
        px += s.mass[i] * s.vx[i];
        py += s.mass[i] * s.vy[i];
        pz += s.mass[i] * s.vz[i];
        scale += s.mass[i] * Math.hypot(s.vx[i], s.vy[i], s.vz[i]);
      }
      return { p: [px, py, pz], scale };
    };
    let before = momentum();
    for (let k = 0; k < 100; k++) {
      before = momentum();
      sim.step();
      if (sim.drainEvents().length > 0) break;
    }
    expect(countKind(sim, Kind.Massive)).toBe(2);
    expect(countKind(sim, Kind.Test)).toBeGreaterThan(0);
    const after = momentum();
    const dp = Math.hypot(...after.p.map((v, c) => v - before.p[c]));
    // Measured at 7.9e-17 (rounding only): the merge conserves momentum, debris is massless.
    expect(dp / before.scale).toBeLessThan(8e-16);
  });

  it('expires debris through step() once it outlives its lifetime', () => {
    const sim = impact(7, { ...DEFAULT_DEBRIS, lifetime: 600 });
    while (sim.drainEvents().length === 0) sim.step();
    expect(countKind(sim, Kind.Test)).toBeGreaterThan(0);
    sim.advance(600 + 2 * sim.dt);
    expect(countKind(sim, Kind.Test)).toBe(0);
    expect(countKind(sim, Kind.Massive)).toBe(1);
  });
});
```

**Step 2:** Run it. Expected: FAIL.

**Step 3: Implement** `src/physics/simulation.ts`:

```ts
import { resolveCollisions, type CollisionEvent } from './collisions';
import { DEFAULT_DEBRIS, expireDebris, spawnDebris, type DebrisOptions } from './debris';
import { yoshida4 } from './integrator';
import { mulberry32, type Mulberry32 } from './rng';
import { BodyState } from './state';

function checkDt(dt: number): void {
  if (!(Number.isFinite(dt) && dt > 0)) throw new RangeError(`dt must be finite and > 0, got ${dt}`);
}

export interface SimulationOptions {
  /** Fixed step (s). */
  dt: number;
  /** Gravitational softening length (m). */
  softening?: number;
  collisions?: boolean;
  /** null disables debris. */
  debris?: DebrisOptions | null;
  seed?: number;
}

export interface Snapshot {
  /** Simulated time (s) at the snapshot. */
  time: number;
  /** Total steps taken. */
  steps: number;
  /** The clock: time = epochTime + epochSteps · epochDt (see Simulation.time). */
  epochTime: number;
  epochSteps: number;
  epochDt: number;
  /** Unstepped remainder from advance(), so a restore replays exactly. */
  pending: number;
  /** RNG state, so debris after a restore replays exactly. */
  rngState: number;
  state: BodyState;
}

/** Fraction of a step forgiven when counting whole steps, so 0.3 / 0.1 = 2.9999999999999996 counts as 3. */
const STEP_SLACK = 1e-9;

export class Simulation {
  state = new BodyState();
  /** Fixed step (s). May be changed between steps; time stays continuous. */
  dt: number;
  softening: number;
  collisions: boolean;
  debris: DebrisOptions | null;
  private rng: Mulberry32;
  private pending = 0;
  private events: CollisionEvent[] = [];
  private totalSteps = 0;
  // Time is epochTime + epochSteps · epochDt, an integer count of steps rather than a running sum,
  // so it does not drift. The epoch moves to the current time whenever dt changes.
  private epochTime = 0;
  private epochSteps = 0;
  private epochDt: number;

  /** Throws RangeError unless `opts.dt` is finite and positive. */
  constructor(opts: SimulationOptions) {
    checkDt(opts.dt);
    this.dt = opts.dt;
    this.epochDt = opts.dt;
    this.softening = opts.softening ?? 0;
    this.collisions = opts.collisions ?? true;
    this.debris = opts.debris === undefined ? DEFAULT_DEBRIS : opts.debris;
    this.rng = mulberry32(opts.seed ?? 1);
  }

  /** Simulated seconds since the scenario epoch. */
  get time(): number {
    return this.epochTime + this.epochSteps * this.epochDt;
  }

  /** Total steps taken. */
  get steps(): number {
    return this.totalSteps;
  }

  /**
   * One step of `dt`: collisions → debris spawn and expiry → Yoshida-4.
   * Throws RangeError if `dt` is not finite and positive.
   */
  step(): void {
    checkDt(this.dt);
    if (this.dt !== this.epochDt) {
      this.epochTime = this.time;
      this.epochSteps = 0;
      this.epochDt = this.dt;
    }
    const s = this.state;
    const time = this.time;
    if (this.collisions) {
      for (const ev of resolveCollisions(s, this.dt)) {
        if (this.debris) spawnDebris(s, ev, time, this.rng, this.debris);
        this.events.push(ev);
      }
    }
    if (this.debris) expireDebris(s, time, this.debris.lifetime);
    yoshida4(s, this.dt, this.softening);
    this.epochSteps++;
    this.totalSteps++;
  }

  /**
   * Advances by `seconds` in whole steps; the remainder carries over. Returns the number of steps taken.
   * A remainder within STEP_SLACK of a whole step counts as one, so rounding never loses a step.
   * Throws RangeError (and changes nothing) if `seconds` is negative or not finite, or if `dt` is not
   * finite and positive: either would hang the loop or poison the remainder with NaN.
   */
  advance(seconds: number): number {
    checkDt(this.dt);
    if (!(Number.isFinite(seconds) && seconds >= 0)) {
      throw new RangeError(`seconds must be finite and >= 0, got ${seconds}`);
    }
    const dt = this.dt;
    this.pending += seconds;
    const steps = Math.floor(this.pending / dt + STEP_SLACK);
    this.pending = Math.max(0, this.pending - steps * dt);
    for (let k = 0; k < steps; k++) this.step();
    return steps;
  }

  /** Collision events since the last call. */
  drainEvents(): CollisionEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }

  snapshot(): Snapshot {
    return {
      time: this.time,
      steps: this.totalSteps,
      epochTime: this.epochTime,
      epochSteps: this.epochSteps,
      epochDt: this.epochDt,
      pending: this.pending,
      rngState: this.rng.state,
      state: this.state.clone(),
    };
  }

  /**
   * Restores the bodies, clock, remainder and RNG, and discards undrained events. With the same
   * settings (dt, softening, collisions, debris) the run then replays bit-for-bit. Settings are not
   * part of the snapshot; a different dt starts a new clock epoch at the restored time.
   * Replaces `state` with a new object, so holders of the old reference must re-read it.
   */
  restore(snap: Snapshot): void {
    this.state = snap.state.clone();
    this.totalSteps = snap.steps;
    this.epochTime = snap.epochTime;
    this.epochSteps = snap.epochSteps;
    this.epochDt = snap.epochDt;
    this.pending = snap.pending;
    this.rng.state = snap.rngState;
    this.events = [];
  }
}
```

**Step 4:** Run it. Expected: PASS (15 tests).

**Step 5: Commit**

```bash
git add src/physics/simulation.ts src/physics/simulation.test.ts
git commit -m "feat(physics): Simulation with fixed stepping, events and snapshots"
```

## Task 17: J2000 ephemeris checked against JPL Horizons

**Files:**
- Create: `src/physics/__fixtures__/horizons-emb.json`, `src/physics/ephemeris.ts`
- Test: `src/physics/ephemeris.test.ts`

**Step 1:** Create the fixture. These values were fetched from the Horizons API on 2026-12-07. To regenerate them, run the `query` URL and copy the rows between `$$SOE` and `$$EOE`.

```json
{
  "source": "JPL Horizons API. Target 3 (Earth-Moon barycenter), center 500@10 (Sun body centre), ecliptic J2000 / ICRF, AU and AU/day, TDB.",
  "query": "https://ssd.jpl.nasa.gov/api/horizons.api?format=text&COMMAND='3'&OBJ_DATA='NO'&MAKE_EPHEM='YES'&EPHEM_TYPE='VECTORS'&CENTER='500@10'&REF_PLANE='ECLIPTIC'&REF_SYSTEM='ICRF'&OUT_UNITS='AU-D'&VEC_TABLE='2'&CSV_FORMAT='YES'&TLIST_TYPE='JD'&TLIST='2451545.0','2451910.25'",
  "epochs": [
    {
      "jd": 2451545.0,
      "pos": [-1.771587841839055e-1, 9.672193524609504e-1, -1.139275508446145e-6],
      "vel": [-1.720310905522688e-2, -3.163911860749114e-3, 2.424167134816753e-8]
    },
    {
      "jd": 2451910.25,
      "pos": [-1.770393557065429e-1, 9.672375243311471e-1, -2.387019314090598e-6],
      "vel": [-1.720378616611807e-2, -3.161489025861729e-3, 1.474268336639164e-8]
    }
  ]
}
```

**Step 2: Write the failing test** `src/physics/ephemeris.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import fixture from './__fixtures__/horizons-emb.json';
import { AU, DAY, YEAR } from './constants';
import { solarSystemJ2000 } from './ephemeris';
import { Simulation } from './simulation';

function load() {
  const sim = new Simulation({ dt: 6 * 3600, collisions: false });
  const ids = new Map<string, number>();
  for (const b of solarSystemJ2000()) ids.set(b.name, sim.state.add(b));
  const helio = (name: string) => {
    const s = sim.state;
    const i = s.indexOf(ids.get(name)!), k = s.indexOf(ids.get('Sun')!);
    return {
      pos: [s.x[i] - s.x[k], s.y[i] - s.y[k], s.z[i] - s.z[k]].map((v) => v / AU),
      vel: [s.vx[i] - s.vx[k], s.vy[i] - s.vy[k], s.vz[i] - s.vz[k]].map((v) => (v / AU) * DAY),
    };
  };
  return { sim, helio };
}

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('solarSystemJ2000', () => {
  it('returns the Sun and eight planets in a barycentric frame', () => {
    const bodies = solarSystemJ2000();
    expect(bodies.map((b) => b.name)).toEqual([
      'Sun', 'Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune',
    ]);
    let px = 0, py = 0, pz = 0, scale = 0;
    for (const b of bodies) {
      px += b.mass * b.vx;
      py += b.mass * b.vy;
      pz += b.mass * b.vz;
      scale += b.mass * Math.hypot(b.vx, b.vy, b.vz);
    }
    expect(Math.hypot(px, py, pz) / scale).toBeLessThan(1e-12);
  });

  it('matches JPL Horizons for the Earth–Moon barycentre at J2000', () => {
    const { helio } = load();
    const emb = helio('Earth');
    const ref = fixture.epochs[0];
    // Measured at 1.3e-5 AU and 0.6 m/s, the accuracy of the JPL approximate elements.
    expect(dist(emb.pos, ref.pos)).toBeLessThan(5e-5);
    expect((dist(emb.vel, ref.vel) * AU) / DAY).toBeLessThan(2);
  });

  it('stays within 2e-4 AU of Horizons after one simulated year', () => {
    const { sim, helio } = load();
    sim.advance(YEAR);
    // Measured at 4.6e-5 AU.
    expect(dist(helio('Earth').pos, fixture.epochs[1].pos)).toBeLessThan(2e-4);
  });
});
```

**Step 3:** Run it. Expected: FAIL, `./ephemeris` is missing.

**Step 4: Implement** `src/physics/ephemeris.ts`:

```ts
import { AU, DEG, G } from './constants';
import type { BodyInit } from './state';
import { elementsToState } from './kepler';

/**
 * Data from the JPL "Approximate Positions of the Planets" (E. M. Standish), Table 1, valid 1800–2050:
 * elements at J2000 in the ecliptic and equinox of J2000.
 * Columns: a (AU), e, I (deg), L mean longitude (deg), ϖ longitude of perihelion (deg), Ω (deg).
 * GM values (m³/s²) are for planet *systems* (planet + moons), from JPL DE440.
 * "Earth" here is the Earth–Moon barycentre; the scenario layer splits it into Earth and the Moon.
 */
interface PlanetRow {
  name: string;
  gm: number;
  radius: number;
  el: [a: number, e: number, I: number, L: number, varpi: number, node: number];
}

export const GM_SUN = 1.32712440041279e20;
export const R_SUN = 6.957e8;

export const PLANETS_J2000: readonly PlanetRow[] = [
  { name: 'Mercury', gm: 2.2031868551e13, radius: 2.4397e6, el: [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593] },
  { name: 'Venus', gm: 3.24858592e14, radius: 6.0518e6, el: [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255] },
  { name: 'Earth', gm: 4.035032355e14, radius: 6.371e6, el: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0] },
  { name: 'Mars', gm: 4.2828375816e13, radius: 3.3895e6, el: [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891] },
  { name: 'Jupiter', gm: 1.267127641e17, radius: 6.9911e7, el: [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909] },
  { name: 'Saturn', gm: 3.79405848418e16, radius: 5.8232e7, el: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448] },
  { name: 'Uranus', gm: 5.7945564e15, radius: 2.5362e7, el: [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503] },
  { name: 'Neptune', gm: 6.83652710058e15, radius: 2.4622e7, el: [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574] },
];

export type NamedBody = BodyInit & { name: string };

/** Sun and planet barycentres at J2000 (TDB), barycentric, ecliptic J2000 frame, SI units. */
export function solarSystemJ2000(): NamedBody[] {
  const bodies: NamedBody[] = [
    { name: 'Sun', x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: GM_SUN / G, radius: R_SUN },
  ];
  for (const p of PLANETS_J2000) {
    const [a, e, I, L, varpi, node] = p.el;
    const sv = elementsToState(
      { a: a * AU, e, i: I * DEG, node: node * DEG, argPeri: (varpi - node) * DEG, meanAnomaly: (L - varpi) * DEG },
      GM_SUN + p.gm,
    );
    bodies.push({ name: p.name, ...sv, mass: p.gm / G, radius: p.radius });
  }
  // Shift from heliocentric to barycentric: centre of mass at rest at the origin.
  let M = 0, cx = 0, cy = 0, cz = 0, cvx = 0, cvy = 0, cvz = 0;
  for (const b of bodies) {
    M += b.mass;
    cx += b.mass * b.x;
    cy += b.mass * b.y;
    cz += b.mass * b.z;
    cvx += b.mass * b.vx;
    cvy += b.mass * b.vy;
    cvz += b.mass * b.vz;
  }
  for (const b of bodies) {
    b.x -= cx / M;
    b.y -= cy / M;
    b.z -= cz / M;
    b.vx -= cvx / M;
    b.vy -= cvy / M;
    b.vz -= cvz / M;
  }
  return bodies;
}
```

`sim.state.add(b)` takes a `NamedBody` without trouble: the extra `name` property is ignored, because `BodyInit` is structurally satisfied.

**Step 5:** Run it. Expected: PASS (3 tests).

**Step 6: Commit**

```bash
git add src/physics/__fixtures__/horizons-emb.json src/physics/ephemeris.ts src/physics/ephemeris.test.ts
git commit -m "feat(physics): J2000 Solar System ephemeris validated against JPL Horizons"
```

## Task 18: Final verification of M0 + M1

**Step 1:** Run the full check, the same one CI runs.

```bash
npm run lint && npm run typecheck && npm test && npm run build
```

Expected: everything passes. There are 81 tests in 12 files, plus `dist/` and `dist/legacy/`.

**Step 2:** Make sure `src/physics/` does not import anything outside itself. ESLint already enforces this (`no-restricted-imports` and `no-restricted-globals` on `src/physics/**`, so `npm run lint` fails on a violation); the grep is a second check:

```bash
grep -rnE "from ['\"](\.\./|three|react)" src/physics || echo "physics is pure"
```

Expected: `physics is pure`.

**Step 3:** Check `git log --oneline` and `git status`. The tree is clean, and there is one commit per task.

**Step 4:** Report back to the owner. Do not push. The next step is writing the M2 plan (worker, render, first playable 3D build).
