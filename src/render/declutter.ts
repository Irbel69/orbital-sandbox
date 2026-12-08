export interface LabelCandidate {
  id: number;
  /** Anchor in CSS pixels; with a box, its bottom-left corner. */
  x: number;
  y: number;
  /** Higher wins (for example by radius: Sun > Jupiter > ... > moons). */
  priority: number;
  /** Optional box size (px): the label covers x … x + width, y − height … y. */
  width?: number;
  height?: number;
}

function hasBox(l: LabelCandidate): l is LabelCandidate & { width: number; height: number } {
  return l.width !== undefined && l.height !== undefined;
}

/**
 * Greedy declutter: visit labels by descending priority (ties by id) and keep each one that does not clash
 * with a label already kept. Two labels with boxes clash when the boxes come closer than `boxGapPx` on both
 * axes; otherwise (either has no box) when their anchors are less than `minDistPx` apart. O(n²); fine for the
 * few hundred labelled bodies.
 */
export function declutter(labels: readonly LabelCandidate[], minDistPx: number, boxGapPx = 0): Set<number> {
  const sorted = [...labels].sort((a, b) => b.priority - a.priority || a.id - b.id);
  const kept: LabelCandidate[] = [];
  const d2 = minDistPx * minDistPx;
  const clash = (k: LabelCandidate, l: LabelCandidate): boolean => {
    if (hasBox(k) && hasBox(l)) {
      return (
        l.x < k.x + k.width + boxGapPx && k.x < l.x + l.width + boxGapPx &&
        l.y - l.height < k.y + boxGapPx && k.y - k.height < l.y + boxGapPx
      );
    }
    return (k.x - l.x) ** 2 + (k.y - l.y) ** 2 < d2;
  };
  for (const l of sorted) {
    if (!kept.some((k) => clash(k, l))) kept.push(l);
  }
  return new Set(kept.map((k) => k.id));
}
