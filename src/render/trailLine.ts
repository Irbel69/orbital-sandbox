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
    if (shouldSample(this.buffer.last(), rel, TRAIL_MIN_ANGLE)) {
      this.buffer.push(rel[0], rel[1], rel[2]);
      this.buffer.toArray(this.positions);
      this.writeColors();
    }
    const n = this.buffer.length;
    this.positions[3 * n] = rel[0];
    this.positions[3 * n + 1] = rel[1];
    this.positions[3 * n + 2] = rel[2];
    pos.needsUpdate = true;
    geometry.setDrawRange(0, n + 1);
    this.line.position.set(ref[3 * ri] - origin[0], ref[3 * ri + 1] - origin[1], ref[3 * ri + 2] - origin[2]);
    this.line.visible = n > 0;
  }

  clear(): void {
    this.buffer.clear();
    this.line.geometry.setDrawRange(0, 0);
    this.line.visible = false;
  }

  dispose(): void {
    this.line.geometry.dispose();
    this.line.material.dispose();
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
    (this.line.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }
}
