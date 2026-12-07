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
- `src/scenarios/`: initial conditions. `ScenarioBody` = `BodyInit` + name, colour and the star flag.
- `src/sim/` (implemented in M2): Web Worker (`worker.ts`) that owns a `Simulation`, drives it with `SimRunner` (adaptive dt, per-tick budget) and streams packed, transferable frames (`protocol.ts`). `SimClient` on the main thread interpolates between the last two frames.
- `src/render/` (implemented in M2): Three.js with a floating origin and a log depth buffer (`SceneView`), plus a custom `OrbitController` with fly-to.
- `src/ui/` (M4+): React; never touches the scene per frame.

## Conventions

- Physics is built with TDD, and the tests assert physical invariants: energy, momentum, Kepler, and JPL Horizons fixtures. Every tolerance is justified by a measurement. Never loosen one to make a test pass.
- Commit or push only when asked. Work on feature branches; `master` is the default branch.
- The UI and the docs for users are in English.
