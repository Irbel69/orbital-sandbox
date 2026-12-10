import * as THREE from 'three';
import { TRAIL_CAPACITY } from '../sim/trailSampler';
import { TrailBuffer } from './trails';

/** Points kept per trail (shared with the worker's sampler, whose per-tick cap is tied to it). */
export { TRAIL_CAPACITY };
/** Opacity of the newest point; the oldest is 0. */
const TRAIL_MAX_ALPHA = 0.6;
/** A hovered body's trail: opaque at its head and in the body's full colour. */
const TRAIL_HIGHLIGHT_ALPHA = 1;
/**
 * Scales the body colour (linear, ≤ 1): with normal blending a trail never gets brighter than its colour,
 * so its luminance stays ≤ 0.8, well below the bloom threshold (1.0), even where segments overlap.
 */
const TRAIL_COLOR_GAIN = 0.8;

/** The live vertex is dropped when it is further from the newest point than this many point spacings. */
const LIVE_MAX_STEPS = 3;

type Vec3 = readonly [number, number, number];

/**
 * One body's orbit trail: a `TrailBuffer` of float64 positions relative to the reference body (`refId`; 0 is
 * the world origin), appended from the worker's trail records (`append`), drawn as a `THREE.Line` whose
 * points are uploaded as float32 relative to that body and placed at `ref − origin`, so the floating origin
 * stays precise. The last vertex is always the body's current position. Vertex colours are RGBA: the body
 * colour, and the fade in alpha (normal blending), so the old end fades to transparent. Additive blending was
 * tried first: dense inner trails summed above the bloom threshold and bloomed.
 */
export class TrailLine {
  readonly line: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private readonly buffer = new TrailBuffer(TRAIL_CAPACITY);
  private readonly positions = new Float32Array((TRAIL_CAPACITY + 1) * 3);
  private readonly colors = new Float32Array((TRAIL_CAPACITY + 1) * 4);
  private readonly baseColor: THREE.Color;
  private readonly color = new THREE.Color();
  private maxAlpha = TRAIL_MAX_ALPHA;
  private readonly rel: [number, number, number] = [0, 0, 0];
  /** Points were appended since the last upload. */
  private appended = false;
  /** The last two points appended (m, relative to the reference), for the live vertex's sanity check. */
  private readonly lastPts = new Float64Array(6);
  private appendedCount = 0;
  /** The reference body of the points (0: the world origin); -1 before the first point. */
  refId = -1;
  /** The buffer length the colours were last written for: a full buffer keeps the same colours. */
  private colorsFor = -1;
  /**
   * A whole-buffer upload is flagged but not done yet (the line has not been drawn since, e.g. it was
   * hidden): a live-vertex range added now would shrink that upload to the range.
   */
  private fullPending = false;

  constructor(color: string) {
    this.baseColor = new THREE.Color(color);
    this.color.copy(this.baseColor).multiplyScalar(TRAIL_COLOR_GAIN);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 4).setUsage(THREE.DynamicDrawUsage));
    geometry.setDrawRange(0, 0);
    const material = new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.NormalBlending, depthWrite: false, toneMapped: true,
    });
    this.line = new THREE.Line(geometry, material);
    this.line.frustumCulled = false; // the bounding sphere is never recomputed
    this.line.visible = false;
    // Three uploads dirty attributes while it builds the render list, before any object is drawn.
    this.line.onAfterRender = () => {
      this.fullPending = false;
    };
  }

  /** Appends a point (m, relative to the reference body); drawn from the next `update`. */
  append(x: number, y: number, z: number): void {
    this.buffer.push(x, y, z);
    this.appended = true;
    this.lastPts.copyWithin(0, 3, 6);
    this.lastPts[3] = x;
    this.lastPts[4] = y;
    this.lastPts[5] = z;
    this.appendedCount++;
  }

  /** Number of points (not counting the live one). */
  get length(): number {
    return this.buffer.length;
  }

  /** A hovered body's trail is drawn brighter. */
  set highlight(on: boolean) {
    const alpha = on ? TRAIL_HIGHLIGHT_ALPHA : TRAIL_MAX_ALPHA;
    if (alpha === this.maxAlpha) return;
    this.maxAlpha = alpha;
    this.color.copy(this.baseColor).multiplyScalar(on ? 1 : TRAIL_COLOR_GAIN);
    this.colorsFor = -1;
  }

  /**
   * Draws the points appended so far plus the body's live position `live` (relative to the reference), the
   * line placed at the reference `ref` (world m) for the floating `origin`. Hidden until there is a point.
   */
  update(live: Vec3, ref: Vec3, origin: readonly number[]): void {
    const n = this.buffer.length;
    // At extreme warp a frame can span more than a third of an orbit, and the interpolated body cuts the
    // chord (see interpolateFrames): joining it to the trail would draw that chord. The trail then ends at
    // its newest point instead.
    const l = this.lastPts;
    const step = Math.hypot(l[3] - l[0], l[4] - l[1], l[5] - l[2]);
    const off = Math.hypot(live[0] - l[3], live[1] - l[4], live[2] - l[5]);
    const ok = this.appendedCount < 2 || off <= LIVE_MAX_STEPS * step;
    this.rel[0] = ok ? live[0] : l[3];
    this.rel[1] = ok ? live[1] : l[4];
    this.rel[2] = ok ? live[2] : l[5];
    const geometry = this.line.geometry;
    const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
    if (this.appended) {
      // New points shift every point once the ring is full: upload the whole buffer.
      this.appended = false;
      this.buffer.toArray(this.positions);
      this.writeLive(n);
      pos.clearUpdateRanges();
      pos.needsUpdate = true;
      this.fullPending = true;
    } else if (this.writeLive(n)) {
      // Only the live vertex moved; nothing at all while paused.
      const start = 3 * n;
      // Once per pending upload: the line may be updated several times before it is drawn (hidden).
      if (!this.fullPending && !pos.updateRanges.some((r) => r.start === start && r.count === 3)) {
        pos.addUpdateRange(start, 3);
      }
      pos.needsUpdate = true;
    }
    if (n !== this.colorsFor) this.writeColors();
    geometry.setDrawRange(0, n + 1);
    this.line.position.set(ref[0] - origin[0], ref[1] - origin[1], ref[2] - origin[2]);
    this.line.visible = n > 0;
  }

  clear(): void {
    this.buffer.clear();
    this.appended = false;
    this.appendedCount = 0;
    this.refId = -1;
    this.colorsFor = -1;
    this.line.geometry.setDrawRange(0, 0);
    this.line.visible = false;
  }

  dispose(): void {
    this.line.geometry.dispose();
    this.line.material.dispose();
  }

  /** Writes the live point (vertex n) as float32; false when it is unchanged. */
  private writeLive(n: number): boolean {
    const p = this.positions;
    const x = Math.fround(this.rel[0]);
    const y = Math.fround(this.rel[1]);
    const z = Math.fround(this.rel[2]);
    if (p[3 * n] === x && p[3 * n + 1] === y && p[3 * n + 2] === z) return false;
    p[3 * n] = x;
    p[3 * n + 1] = y;
    p[3 * n + 2] = z;
    return true;
  }

  /** Vertex k of n + 1 (the n samples, then the live point): the colour, alpha 0 → TRAIL_MAX_ALPHA. */
  private writeColors(): void {
    const n = this.buffer.length;
    for (let k = 0; k <= n; k++) {
      this.colors[4 * k] = this.color.r;
      this.colors[4 * k + 1] = this.color.g;
      this.colors[4 * k + 2] = this.color.b;
      this.colors[4 * k + 3] = n === 0 ? 0 : (this.maxAlpha * k) / n;
    }
    this.colorsFor = n;
    (this.line.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }
}
