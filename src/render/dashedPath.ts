import * as THREE from 'three';
import { worldPerPixel } from './cameraMath';
import { dashLength } from './effects';

type Vec3 = [number, number, number];

const IMPACT_MARKER_COLOR = new THREE.Color(1, 0.12, 0.08);
/** Diameter of the red impact marker at the end of a path that hits a body (CSS px). */
const IMPACT_MARKER_PX = 14;

/**
 * A predicted path: a dashed line of points relative to a reference body (absolute when null), drawn at
 * that body's current position so it stays attached to it while time runs, with a red marker at the last
 * point when the path ends in an impact. Used for the placement prediction and the selected body's path.
 */
export class DashedPath {
  readonly line: THREE.Line<THREE.BufferGeometry, THREE.LineDashedMaterial>;
  readonly marker: THREE.Sprite;
  private refId: number | null = null;
  private impact = false;
  private active = false;
  private readonly offset: Vec3 = [0, 0, 0];

  constructor(color: THREE.ColorRepresentation, glow: THREE.Texture, opacity = 0.85) {
    this.line = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineDashedMaterial({ color, transparent: true, opacity, depthWrite: false }),
    );
    this.line.frustumCulled = false;
    this.line.visible = false;
    this.line.renderOrder = 1;
    this.marker = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glow, color: IMPACT_MARKER_COLOR, depthTest: false, depthWrite: false, transparent: true,
    }));
    this.marker.visible = false;
    this.marker.renderOrder = 2;
  }

  /** The body the path is relative to, or null; undefined while no path is shown. */
  get reference(): number | null | undefined {
    return this.active ? this.refId : undefined;
  }

  /** Shows `points` (x, y, z per point, m) relative to body `refId`; null (or fewer than 2 points) hides it. */
  set(p: { points: Float64Array; refId: number | null; impact: boolean } | null): void {
    if (!p || p.points.length < 6) {
      this.active = false;
      this.line.visible = false;
      this.marker.visible = false;
      return;
    }
    // A new geometry per path: disposing the old one frees its GPU buffers (replacing only the attribute
    // would leak one buffer per prediction, ten a second while aiming).
    this.line.geometry.dispose();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p.points), 3));
    this.line.geometry = geometry;
    this.line.computeLineDistances();
    const distances = geometry.getAttribute('lineDistance');
    const dash = dashLength(distances.getX(distances.count - 1));
    this.line.material.dashSize = dash;
    this.line.material.gapSize = 0.6 * dash;
    const n = p.points.length;
    this.offset[0] = p.points[n - 3];
    this.offset[1] = p.points[n - 2];
    this.offset[2] = p.points[n - 1];
    this.refId = p.refId;
    this.impact = p.impact;
    this.active = true;
  }

  /**
   * Places the line at the reference body (`ref`, world m; null if it is not in the frame, which hides the
   * path) for the floating `origin`, and sizes the impact marker.
   */
  update(ref: Vec3 | null, origin: Vec3, camera: THREE.Vector3, fovY: number, heightPx: number): void {
    if (!this.active) return;
    if (!ref) {
      this.line.visible = false;
      this.marker.visible = false;
      return;
    }
    const line = this.line;
    line.position.set(ref[0] - origin[0], ref[1] - origin[1], ref[2] - origin[2]);
    line.visible = true;
    this.marker.visible = this.impact;
    if (this.impact) {
      const o = this.offset;
      this.marker.position.set(line.position.x + o[0], line.position.y + o[1], line.position.z + o[2]);
      const size = IMPACT_MARKER_PX * worldPerPixel(this.marker.position.distanceTo(camera), fovY, heightPx);
      this.marker.scale.set(size, size, 1);
    }
  }

  dispose(): void {
    this.line.geometry.dispose();
    this.line.material.dispose();
    this.marker.material.dispose();
  }
}
