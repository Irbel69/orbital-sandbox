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

**Commit:** `docs: portfolio README with screenshots and GIF`

## Task 2: Mobile pass

- Playwright at 390×844 and 768×1024 with touch: panels, time bar, scenario menu, palette, help overlay; pinch and drag on the canvas; no horizontal scroll; safe-area insets (`viewport-fit=cover` + `env(safe-area-inset-*)`).
- Touch has no keyboard: add on-screen buttons for the keyboard-only actions that matter (undo, redo, help, hide/show UI, land, circular orbit while placing). Delete already has the inspector's button.

**Commit:** `feat(ui): touch and small-screen pass`

## Task 3: Page metadata and polish

- `index.html`: meta description, Open Graph and Twitter card tags, theme colour, an SVG favicon.
- A loading state until the first frame is drawn, if none exists.
- No console errors or warnings in a normal session (dev and production builds).

**Commit:** `feat: page metadata, favicon and loading state`

## Task 4: Cheap review follow-ups

Only items that are clearly safe and small; update `review-followups.md`.

**Commit:** `fix: small review follow-ups`

## Task 5: CHANGELOG

`CHANGELOG.md` with `v2.0.0` (unreleased, the 3D rewrite by milestone) and `v1.0.0-legacy` (the 2022–2023 original, tag `v1-legacy`). `package.json` version to 2.0.0. No tag, no release, no merge.

**Commit:** `docs: CHANGELOG for v2.0.0`
