# M7: Polish and release prep — Implementation Plan

**Goal:** make the repo portfolio-ready (design §7, M7): a README with media, a usable mobile layout, page metadata, a changelog. The `v2.0.0` tag, the GitHub release and the merge to `master` are left to the owner.

**Read first:** `CLAUDE.md`, `README.md`, `docs/plans/review-followups.md`, `legacy/README.md`, `src/ui/{bindings,keys}.ts`, `src/styles.css`, `src/App.tsx`.

**Rules:**
- Tests stay green; no tolerance is loosened. Checks run one after another (lint, typecheck, vitest, build): memory is tight.
- Browser checks on port 5181 only (dev: `npx vite --port 5181 --strictPort --host 127.0.0.1 --bypass-lock`; production: `npm run build && npx vite preview --port 5181 --strictPort --host 127.0.0.1`), and the server is stopped afterwards. Port 5180 is the owner's.
- `legacy/` is never modified.
- One commit per task, pushed to `origin feat/orbital-sandbox` when its checks pass.
- Order of work: Tasks 2, 3 and 4 before Task 1, so the README's screenshots show the final UI.

---

## Task 1: README and media

- Screenshots with Playwright into `docs/media/` (PNG, < 500 KB each): Solar System overview, Earth landed view, a collision with debris, the small galaxy, the orbits overlay.
- A short GIF (≤ 8 s, ≤ 4 MB) from a frame sequence, with ffmpeg (available on the dev machine), as the hero image.
- README sections: hero, pitch, live demo (`https://irbel69.github.io/orbital-sandbox/` once the repo is renamed), features, controls (checked against `keys.ts`, `bindings.ts` and the help overlay), scenarios, how it works (physics, worker, rendering), the 2022 original (`/legacy/`, tag `v1-legacy`), development, credits, license.
- No LICENSE exists: the README says so; the owner picks one.

**Implemented as:** `docs/media/`: `collision.gif` (640×360, 7.9 s, 2.9 MB; 118 Playwright frames captured at ~4.7 fps with the warp at 200 s/s, played at 15 fps, so the clip runs ~3× faster than real time; ffmpeg palette with Bayer dithering), `solar-system.png` (app with the inspector), `orbits.png` (orbits and habitable zone), `collision.png`, `small-galaxy.png`, `earth-landed.png`, all 1280×720 or 960×540 and under 200 KB. `public/og-image.png` (1200×630) is a crop of the orbits shot. The README follows the outline above, with a touch table next to the keyboard one; no license is claimed.

**Commit:** `docs: portfolio README with screenshots and GIF`

## Task 2: Mobile pass

- Playwright at 390×844 and 768×1024 with touch: panels, time bar, scenario menu, palette, help overlay; pinch and drag on the canvas; no horizontal scroll; safe-area insets (`viewport-fit=cover` + `env(safe-area-inset-*)`).
- Touch has no keyboard: add on-screen buttons for the keyboard-only actions that matter (undo, redo, help, hide/show UI, land, circular orbit while placing). Delete already has the inspector's button.

**Implemented as:** `.hud` became a CSS grid (header / side panels in one cell / bottom stack), padded by `env(safe-area-inset-*)`; the time bar wraps (separators hidden below 1100 px). Narrow screens: title row full width (the menus open under it), toggles scroll sideways next to the actions. New buttons: ↶ ↷ ? ⤢ in the header, a show-UI button while hidden, Land/Take off in the inspector, Circular orbit/Cancel while placing. `(hover: none) and (pointer: coarse)` hides key hints and enlarges targets; the help gained a Touch group. Checked with Playwright at 390×844 and 768×1024 (touch) and 1280×800: no horizontal scroll, pinch zooms, one-finger drag orbits, double-tap locks, tap-to-place, the new buttons work, menus and help fit.

**Commit:** `feat(ui): touch and small-screen pass`

## Task 3: Page metadata and polish

- `index.html`: meta description, Open Graph and Twitter card tags, theme colour, an SVG favicon.
- A loading state until the first frame is drawn, if none exists.
- No console errors or warnings in a normal session (dev and production builds).

**Implemented as:** meta description, Open Graph/Twitter tags, `theme-color`, `public/favicon.svg`, a boot message in `#root` and a `<noscript>`; `TextureCache` counts loads in flight and `Loading` shows "Starting the simulation…" / "Loading textures…". A normal session (dev and production preview, desktop and 390 px touch) logs no errors or warnings; `/legacy/` serves from the production build.

**Commit:** `feat: page metadata, favicon and loading state`

## Task 4: Cheap review follow-ups

Only items that are clearly safe and small; update `review-followups.md`.

**Implemented as:** focus name truncation in the time bar, save list refresh on the `storage` event, and the follow-ups file updated (time bar width, trail label, save slots, touch).

**Commit:** `fix: small review follow-ups`

## Task 5: CHANGELOG

`CHANGELOG.md` with `v2.0.0` (unreleased, the 3D rewrite by milestone) and `v1.0.0-legacy` (the 2022–2023 original, tag `v1-legacy`). `package.json` version to 2.0.0. No tag, no release, no merge.

**Implemented as:** `CHANGELOG.md` with v2.0.0 (unreleased, by milestone) and v1-legacy; `package.json` (and the lock file) at 2.0.0. The tag, the GitHub release and the merge to `master` are the owner's call.

**Commit:** `docs: CHANGELOG for v2.0.0`
