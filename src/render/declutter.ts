export interface LabelCandidate {
  id: number;
  /** Anchor in CSS pixels. */
  x: number;
  y: number;
  /** Higher wins (for example by radius: Sun > Jupiter > ... > moons). */
  priority: number;
}

/**
 * Greedy declutter: visit labels by descending priority (ties by id) and keep each one that is at least
 * `minDistPx` away from every label already kept. O(n²); fine for the few hundred labelled bodies.
 */
export function declutter(labels: readonly LabelCandidate[], minDistPx: number): Set<number> {
  const sorted = [...labels].sort((a, b) => b.priority - a.priority || a.id - b.id);
  const kept: LabelCandidate[] = [];
  const d2 = minDistPx * minDistPx;
  for (const l of sorted) {
    if (kept.every((k) => (k.x - l.x) ** 2 + (k.y - l.y) ** 2 >= d2)) kept.push(l);
  }
  return new Set(kept.map((k) => k.id));
}
