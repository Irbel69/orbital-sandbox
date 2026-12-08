# Orbital Sandbox

A 3D Newtonian gravity sandbox for the browser, in the spirit of Universe Sandbox. **Work in progress.**

## Origin

This project started in 2022 as a 2D Solar System simulator I wrote in high school, before AI coding tools existed. That original is kept, untouched, in [`legacy/`](legacy/) and is playable at `/legacy/` on the live site. The design for the 3D rewrite is in [`docs/plans/`](docs/plans/).

## Controls

The bindings follow the modern Universe Sandbox. Press **F1** or **?** in the app for the same list.

| Input | Action |
|---|---|
| Click a body | Select it (opens the inspector) |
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
| G / H / O | Grid / habitable zones / orbits |
| I | Icons (minimum on-screen size) or real scale |
| L / T | Labels / trails (around the Sun, around the locked body, off) |
| Space | Pause or resume |
| , / . (or < / >) | Slower / faster |
| 1–6 | Place a body: asteroid, moon, rocky planet, gas giant, red dwarf, Sun-like star. Then click to place, drag to throw, or C for a circular orbit |
| Delete or Backspace | Delete the selected body |
| Ctrl+Z / Ctrl+Shift+Z or Ctrl+Y | Undo / redo an edit (add, delete, property change) |
| Tab | Hide or show the interface |
| F10 | Save a screenshot (PNG) |
| Esc | Close help, cancel placing, deselect, or return to the locked body |

## Development

```bash
npm install
npm run dev     # http://localhost:5173
npm test
npm run build
```

## Credits

Textures: [Solar System Scope](https://www.solarsystemscope.com/textures/), CC BY 4.0. Ephemeris check data: NASA/JPL Horizons.
