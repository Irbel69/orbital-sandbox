/** Every input binding, for the help overlay (F1 or ?) and the README. Keep it in sync with the handlers. */
export const BINDINGS: readonly { group: string; items: readonly [keys: string, action: string][] }[] = [
  {
    group: 'Mouse',
    items: [
      ['Hover a body', 'Ring, name and brighter trail'],
      ['Click a body', 'Select it (opens the inspector)'],
      ['Click the selected body', 'Fly there and lock the camera on it'],
      ['Click empty space', 'Deselect'],
      ['Double-click a body', 'Lock the camera on it (fly there, then follow)'],
      ['Left or right drag', 'Locked: orbit the body · free or landed: look around'],
      ['Middle drag', 'Pan (unlocks the camera)'],
      ['Wheel or pinch', 'Locked: zoom · free: move forward or back'],
    ],
  },
  {
    group: 'Touch',
    items: [
      ['Tap a body', 'Select it (opens the inspector)'],
      ['Tap the selected body', 'Fly there and lock the camera on it'],
      ['Double-tap a body', 'Lock the camera on it'],
      ['Drag', 'Orbit the locked body, or look around'],
      ['Pinch', 'Zoom'],
      ['↶ ↷ ? ⤢ (top bar)', 'Undo, redo, this help, hide the interface'],
      ['Inspector buttons', 'Lock the camera, land or take off, delete'],
    ],
  },
  {
    group: 'Camera',
    items: [
      ['W / S', 'Move forward / back (unlocks)'],
      ['A / D', 'Move left / right (unlocks)'],
      ['R / F', 'Move up / down (unlocks)'],
      ['Shift', 'Hold to move 4× faster'],
      ['Q / E', 'Roll left / right'],
      ['↑ / ↓', 'Locked: zoom · free: move forward or back · landed: look up or down'],
      ['← / →', 'Locked: orbit · free or landed: turn'],
      ['C', 'Land on the selected body; again to take off'],
      ['Esc', 'Close help, cancel placing, deselect, else back to the locked body'],
    ],
  },
  {
    group: 'Display',
    items: [
      ['G', 'Grid'],
      ['H', 'Habitable zones'],
      ['O', 'Orbits: all, selected body only (with its predicted path), off'],
      ['I', 'Icons (minimum size) vs real scale'],
      ['L', 'Labels'],
      ['T', 'Trails: in the simulation frame (origin), around each parent, around the locked body, off'],
      ['Tab', 'Hide or show the interface'],
      ['F10', 'Save a screenshot (PNG)'],
      ['F1 or ?', 'This help'],
    ],
  },
  {
    group: 'Simulation',
    items: [
      ['Space', 'Pause or resume'],
      [', / . (or < / >)', 'Slower / faster'],
      ['1–6', 'Place a body: asteroid, moon, rocky planet, gas giant, red dwarf, Sun-like star'],
      ['While placing', 'Click to place · drag to throw · C circular orbit · Esc cancel'],
      ['M (while placing)', 'Balance momentum: the rest of the system takes the opposite momentum (on for stars)'],
      ['Delete or Backspace', 'Delete the selected body'],
      ['Ctrl+Z', 'Undo an edit (add, delete, property change)'],
      ['Ctrl+Shift+Z or Ctrl+Y', 'Redo'],
      ['B', 'Rewind to the previous snapshot (one per second of play) and pause'],
      ['⟲ slider', 'In the time bar: drag to a snapshot, release to rewind there'],
    ],
  },
  {
    group: 'Scenes',
    items: [
      ['Scenarios', 'Load a scenario (top left)'],
      ['Scene', 'Share a link, save and load in this browser, export or import a file'],
      ['Ctrl+Z after a rewind', 'Go back to where you rewound from'],
    ],
  },
];
