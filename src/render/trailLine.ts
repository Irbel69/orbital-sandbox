import * as THREE from 'three';
import { shouldSample, TrailBuffer } from './trails';

/** 720 samples at 0.5° each: one full revolution around the reference body. */
export const TRAIL_CAPACITY = 720;
export const TRAIL_MIN_ANGLE = THREE.MathUtils.degToRad(0.5);
/** Opacity of the newest point; the oldest is 0. */
const TRAIL_MAX_ALPHA = 0.6;
/**
 * Scales the body colour (linear, ≤ 1): with normal blending a trail never gets brighter than its colour,
 * so its luminance stays ≤ 0.8, well below the bloom threshold (1.0), even where segments overlap.
 */
const TRAIL_COLOR_GAIN = 0.8;

/**
 * One body's orbit trail: a `TrailBuffer` of float64 positions relative to the reference body, drawn as a
 * `THREE.Line` whose points are uploaded as float32 relative to that body and placed at `ref − origin`, so
 * the floating origin stays precise. The last vertex is always the body's current position. Vertex colours
 * are RGBA: the body colour, and the fade in alpha (normal blending), so the old end fades to transparent.
 * Additive blending was tried first: dense inner trails summed above the bloom threshold and bloomed.
 */
export class TrailLine {
  readonly line: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private readonly buffer = new TrailBuffer(TRAIL_CAPACITY);
  private readonly positions = new Float32Array((TRAIL_CAPACITY + 1) * 3);
  private readonly colors = new Float32Array((TRAIL_CAPACITY + 1) * 4);
  private readonly color: THREE.Color;
  private readonly rel: [number, number, number] = [0, 0, 0];
  private readonly lastSample: [number, number, number] = [0, 0, 0];
  /** The buffer length the colours were last written for: a full buffer keeps the same colours. */
  private colorsFor = -1;
  /**
   * A whole-buffer upload is flagged but not done yet (the line has not been drawn since, e.g. it was
   * hidden): a live-vertex range added now would shrink that upload to the range.
   */
  private fullPending = false;

  constructor(color: string) {
    this.color = new THREE.Color(color).multiplyScalar(TRAIL_COLOR_GAIN);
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

  /**
   * Samples the body at `body` (float64 world metres) relative to the reference at `ref`, and places the line
   * for the floating `origin`.
   */
  update(body: ArrayLike<number>, bi: number, ref: ArrayLike<number>, ri: number, origin: readonly number[]): void {
    const rel = this.rel;
    rel[0] = body[3 * bi] - ref[3 * ri];
    rel[1] = body[3 * bi + 1] - ref[3 * ri + 1];
    rel[2] = body[3 * bi + 2] - ref[3 * ri + 2];
    const geometry = this.line.geometry;
    const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
    const hasLast = this.buffer.lastInto(this.lastSample);
    if (shouldSample(hasLast ? this.lastSample : null, rel, TRAIL_MIN_ANGLE)) {
      // A new sample shifts every point once the ring is full: upload the whole buffer.
      this.buffer.push(rel[0], rel[1], rel[2]);
      this.buffer.toArray(this.positions);
      this.writeLive(this.buffer.length);
      pos.clearUpdateRanges();
      pos.needsUpdate = true;
      this.fullPending = true;
      if (this.buffer.length !== this.colorsFor) this.writeColors();
    } else if (this.writeLive(this.buffer.length)) {
      // Only the live vertex moved; nothing at all while paused.
      const start = 3 * this.buffer.length;
      // Once per pending upload: the line may be updated several times before it is drawn (hidden).
      if (!this.fullPending && !pos.updateRanges.some((r) => r.start === start && r.count === 3)) {
        pos.addUpdateRange(start, 3);
      }
      pos.needsUpdate = true;
    }
    const n = this.buffer.length;
    geometry.setDrawRange(0, n + 1);
    this.line.position.set(ref[3 * ri] - origin[0], ref[3 * ri + 1] - origin[1], ref[3 * ri + 2] - origin[2]);
    this.line.visible = n > 0;
  }

  clear(): void {
    this.buffer.clear();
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
      this.colors[4 * k + 3] = (TRAIL_MAX_ALPHA * k) / n;
    }
    this.colorsFor = n;
    (this.line.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }
}
