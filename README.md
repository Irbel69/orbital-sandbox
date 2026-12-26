# Orbital Sandbox

![Mars hits Earth: it sinks in, throws debris and leaves a molten crust](docs/media/collision.gif)

Orbital Sandbox is a 3D Newtonian gravity sandbox that runs in the browser, in the spirit of Universe Sandbox. It opens on the real Solar System on 1 January 2000, with positions checked against NASA JPL Horizons. From there you can throw planets, drop a second star or a black hole into the system, crash Mars into Earth and watch the crust melt and cool, land on any body, rewind time, and send the whole scene to a friend as a link. The physics runs in a Web Worker with a fourth-order symplectic integrator, so orbits stay closed for thousands of years of simulated time while the page stays smooth.

**Live demo:** <https://irbel69.github.io/orbital-sandbox/>

| | |
|---|---|
| ![The Solar System with Earth selected in the inspector and the Milky Way behind](docs/media/solar-system.jpg) | ![Orbits and the habitable zone drawn around the Sun](docs/media/orbits.jpg) |
| ![The body catalog: stars, planets, moons, small bodies and spacecraft](docs/media/catalog.jpg) | ![The small galaxy scenario: 400 star clouds around a bright core](docs/media/small-galaxy.jpg) |
| ![Standing on Earth, with the Milky Way rising over the horizon](docs/media/earth-landed.jpg) | ![The International Space Station in orbit above the clouds](docs/media/spacecraft.jpg) |

## Collisions

Bodies that touch merge into one, keeping their mass and momentum, and you can watch it happen:

- The smaller body keeps its motion and **sinks into the larger one**, which grows as it takes it in.
- An impact flashes, and an energetic one **throws out a cone of debris** that keeps orbiting.
- Rocky planets and moons are left with a **molten patch** where they were hit, sized by the impactor. It turns with the planet, glows on the night side and burns away the clouds above it.
- The patch **cools over simulated time** from white-hot to a dark crust split by glowing cracks. It stays on screen long enough to see at any time speed.

| Just after Mars hits Earth | Cooling |
|---|---|
| ![A white-hot molten patch on Earth, next to the city lights of the night side](docs/media/collision.jpg) | ![The same patch later: dimmer, with a dark crust over glowing cracks](docs/media/collision-cooling.jpg) |

Gas and ice giants, stars, black holes and spacecraft merge and flash, but get no molten patch.

## On a phone

![Three phone screens: a molten Earth, the inspector sheet and the body catalog](docs/media/phone.png)

## Features

- **The real Solar System:** the Sun, the eight planets and the Moon at J2000. The ephemeris comes from JPL's approximate orbital elements and is checked against Horizons (see "How it works").
- **Create and throw:** pick one of 41 bodies from the catalog (stars, black holes, planets, moons, asteroids, spacecraft) or from the quick bar, click to put it on a circular orbit around whatever dominates there, or drag to throw it (100 px of drag is the circular speed, at any zoom or view angle). A dashed line predicts its path and marks where it will hit something, and the hint says what it will orbit or escape.
- **Collisions:** merges that sink in, flash, throw debris and leave a molten patch (see above).
- **Camera:** orbit a body, fly freely with WASD, or land on a surface and look around. The camera follows the body it is locked on, and can turn with its orbit (rotating frame).
- **Overlays:** orbits (osculating conics), habitable zones, a polar grid, labels, trails, and icon or true scale.
- **Inspector:** live orbital elements for the selected body. Edit its mass (kg, Earth, Jupiter or Sun masses), radius and speed, or lock it in place.
- **Time:** from 1 second per second up to 10 million years per second. A rewind scrubber holds one snapshot per second of play.
- **Undo and redo** for every edit, delete and rewind.
- **Share and save:** share a scene as a link, save it in the browser, or export and import it as a JSON file.
- **Phones and touch screens:** a layout made for phones (the scene fills the screen; bodies, the catalog, the display toggles, the inspector and the time controls live in bottom sheets), drag, pinch, two-finger and double-tap gestures, and on-screen buttons for every keyboard action that matters.

## Scenarios

Open them from **Scenarios** at the top left.

| Scenario | What happens |
|---|---|
| Solar System (J2000) | The Sun, the eight planets and the Moon on 1 January 2000 (JPL Horizons). |
| Earth and Moon | Just Earth and the Moon, around their common barycentre. |
| Binary star | Two 0.8 M☉ stars 0.2 AU apart, and a planet that circles both at 1.2 AU. |
| Rogue planet | A 5 M♃ planet falls into the Solar System and passes 2 AU from the Sun, 11 years in. |
| Small galaxy | 400 star clouds in a disk around a 4·10⁹ M☉ core; the disk turns in about 100 Myr. |
| Legacy (2022) | The layout of the 2022 original: the Sun and eight planets lined up on one axis. |

**Rewind:** a snapshot is kept every second of play. Drag the rewind slider in the time bar and release to go back, or press **B** to step back one snapshot. Rewinding pauses; **Ctrl+Z** returns to where you were.

**Scene** (top left): share the scene as a link, save it under a name in this browser, or export and import it as a JSON file.

## Controls

The bindings follow the modern Universe Sandbox. Press **F1** or **?** in the app (or the **?** button) for the same list.

| Input | Action |
|---|---|
| Hover a body | Ring around it, its name and a brighter trail |
| Click a body | Select it (opens the inspector) |
| Click the selected body | Fly there and lock the camera on it |
| Click empty space | Deselect |
| Double-click a body | Lock the camera on it: fly there, then follow |
| Left or right drag | Locked: orbit the body. Free or landed: look around |
| Middle drag | Pan (unlocks the camera into free flight) |
| Wheel or pinch | Locked: zoom. Free: move forward or back |
| W / S, A / D, R / F | Fly forward / back, left / right, up / down (unlocks). Hold Shift for 4× speed |
| Q / E | Roll |
| ↑ / ↓ | Locked: zoom. Free: move forward or back. Landed: look up or down |
| ← / → | Locked: orbit. Free or landed: turn |
| C | Land on the selected body; press again to take off |
| K | Rotating frame: the locked camera turns with the body's orbit, so its parent (the Sun for Earth) stays fixed on screen |
| G / H / O | Grid / habitable zones / orbits (all, the default; selected body only with its predicted path; off) |
| I | Icons (minimum on-screen size) or real scale |
| L / T | Labels / trails (in the simulation frame, around each body's parent, around the locked body, off) |
| Space | Pause or resume |
| , / . (or < / >) | Slower / faster |
| 1–8 | Place a body from the quick bar (by default: asteroid, moon, rocky planet, gas giant, red dwarf, Sun-like star, black hole, comet). Then click for a circular orbit, drag to throw (100 px = circular speed), or C for a circular orbit at the pointer |
| N | Open the catalog: search, place a body, or pin it to the quick bar |
| M (while placing) | Balance momentum: the rest of the system takes the opposite momentum, so nothing drifts (on by default for stars and black holes) |
| Delete or Backspace | Delete the selected body |
| Ctrl+Z / Ctrl+Shift+Z or Ctrl+Y | Undo / redo an edit (add, delete, property change) or a rewind |
| B | Rewind to the previous snapshot (one per second of play) and pause |
| Rewind slider (time bar) | Drag to a snapshot, release to rewind there |
| Tab | Hide or show the interface |
| F10 | Save a screenshot (PNG) |
| F1 or ? | Show the controls |
| Esc | Close help or the catalog, cancel placing, deselect, or return to the locked body |

On a touch screen:

| Gesture or button | Action |
|---|---|
| Tap a body | Select it (the inspector peeks from the bottom; drag it up for the details) |
| Tap the selected body | Fly there and lock the camera on it |
| Double-tap a body | Lock the camera on it |
| Drag | Orbit the locked body, or look around (on a phone, a swipe across the screen turns half a turn) |
| Pinch | Zoom |
| Two-finger drag | Orbit as well, so a pinch can be steered |
| Tap or drag while placing | Tap: circular orbit. Drag: throw it |
| Top bar buttons | Undo, redo; on a phone, the menu (scenarios, share and save, help, hide the interface) |
| Phone tab bar | Bodies, Add (quick picks and the full catalog), View (the display toggles) |
| Time strip | Play or pause, slower, faster; tap the warp and date for the warp slider and the rewind scrubber |
| Sheets | Drag the handle up or down; swipe down or tap outside to close |
| Inspector buttons | Lock the camera, land or take off, delete |
| Circular orbit / Balance / Cancel | Shown while placing a body |

## How it works

### Physics (`src/physics/`)

The engine is plain TypeScript with no DOM or Three.js imports, in SI units, in the ecliptic J2000 frame.

- **Integrator:** Yoshida's fourth-order symplectic scheme, built from leapfrog steps. Symplectic methods do not let energy drift away, so orbits stay closed over long runs. Over 1,000 eccentric orbits the energy error stays below 1e-8. The step size adapts to the fastest orbit in the scene, and each frame runs as many steps as its time budget allows.
- **Hierarchy:** every body gets a parent: the heavier body with the smallest Hill sphere that contains it. The Moon's parent is Earth and Earth's is the Sun. The inspector's orbital elements, the orbit overlay and the smooth motion between frames all use this tree.
- **Collisions and debris:** a sort-and-sweep broadphase finds overlaps along each step's swept path. Merges conserve mass and momentum. An impact above 10²⁴ J ejects massless debris particles in a cone around the impact normal, at 0.8–1.2 times the escape speed. The count grows with the logarithm of the energy, up to 5,000 particles alive at once. The sink-in and the molten patch are drawn by the renderer only: in the physics the two bodies are one from the moment they touch.
- **Ephemeris:** the Solar System scenario starts from JPL's approximate Keplerian elements. A test checks it against a JPL Horizons fixture: the Earth–Moon barycentre is within 1.3·10⁻⁵ AU at J2000, and Earth is within 4.6·10⁻⁵ AU after one simulated year.
- **Tests:** 756 Vitest tests. They assert physical invariants (energy, momentum, Kepler's laws, the Horizons fixture), and every tolerance comes from a measurement noted next to it.

### Worker architecture (`src/sim/`)

The simulation lives in a Web Worker, so the main thread only draws. The worker streams packed `Float64Array` frames as transferable buffers, plus slower messages: the hierarchy, inspector data, orbits, collisions and trajectory predictions. The main thread interpolates between the last two frames, moving each body along an arc around its parent, so a moon at high time warp does not cut corners. Undo and rewind store packed snapshots of the state. A scene document (versioned and validated) is compressed with lz-string for share links.

### Rendering (`src/render/`)

- **Three.js** with a floating origin and a logarithmic depth buffer, so one scene can hold a landed camera 13 km above Earth and a galaxy 10²⁰ m across.
- **Body visuals:** textured spheres oriented by their IAU pole and spin. Earth has clouds and night lights, atmospheres have a glow shell, and Saturn has its rings. Black holes have a shadow and a photon ring, and spacecraft are low-poly models built in code at real size.
- **Effects:** bloom on the Sun and impact flashes; molten patches added to the surface shader, with their own cooling clock; a Milky Way sky in galactic orientation; trails sampled in the worker after every physics step (so they stay smooth at any warp) and stored in float64 relative to a reference body.
- **Interface:** a React HUD backed by a zustand store. It never touches the scene during a frame.

## The 2022 original

This project started in 2022 as a 2D Solar System simulator that I wrote in high school, before AI coding tools existed. It ran Newtonian gravity for the Sun and the eight planets. You could edit masses and speeds, change the time speed, pan, zoom, and turn on collisions and real-size radii.

That original is kept untouched in [`legacy/`](legacy/). The tag [`v1-legacy`](../../tree/v1-legacy) marks its last commit, and it is still playable at [`/legacy/`](https://irbel69.github.io/orbital-sandbox/legacy/) on the live site, or from the title bar of the app. Its layout returns as the "Legacy (2022)" scenario. The design of the 3D rewrite and one plan per milestone are in [`docs/plans/`](docs/plans/).

## Development

```bash
npm install
npm run dev         # Vite dev server at http://localhost:5173 (/legacy/index.html works too)
npm test            # Vitest, run once
npm run test:watch
npm run lint
npm run typecheck
npm run build       # type check and production build to dist/, with legacy/ copied to dist/legacy/
npm run preview     # serve the production build
```

CI (GitHub Actions) runs lint, typecheck, tests and the build on every pull request. On `master` it also deploys `dist/` to GitHub Pages. Architecture notes for contributors are in [`CLAUDE.md`](CLAUDE.md).

## Credits

- Planet, Moon, Sun and ring textures: [Solar System Scope](https://www.solarsystemscope.com/textures/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), based on NASA imagery.
- Milky Way panorama: [ESO/S. Brunier](https://www.eso.org/public/images/eso0932a/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Details and changes are in [`public/textures/ATTRIBUTION.md`](public/textures/ATTRIBUTION.md).
- Ephemeris check data: [NASA/JPL Horizons](https://ssd.jpl.nasa.gov/horizons/). Approximate orbital elements: E. M. Standish, JPL.
- Built with [three.js](https://threejs.org/), [React](https://react.dev/), [zustand](https://github.com/pmndrs/zustand), [lz-string](https://github.com/pieroxy/lz-string), [Vite](https://vite.dev/), [Vitest](https://vitest.dev/) and TypeScript.
- Integrator: H. Yoshida, "Construction of higher order symplectic integrators", Physics Letters A 150 (1990).

## License

This repository has no license file yet. Until one is added, the code is all rights reserved by its author. The textures stay under CC BY 4.0 whatever license the code gets.
