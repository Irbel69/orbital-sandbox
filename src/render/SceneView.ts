import * as THREE from 'three';
import type { RenderFrame } from '../sim/interpolate';
import type { BodyInfo } from '../sim/protocol';
import { displayRadius, logLerp, smoothstep, worldPerPixel } from './cameraMath';
import { fallbackFocus } from './focus';
import { OrbitController } from './OrbitController';
import { pickBody, type PickCandidate } from './picking';

/** Minimum on-screen radius in pixels ("visual" scale mode). */
const MIN_RADIUS_PX = 3;
const FLY_MS = 1500;
/** Camera distance after flying to a body, in body radii. */
const FOCUS_DISTANCE_RADII = 8;
const STAR_COUNT = 4000;

type Vec3 = [number, number, number];

interface Flight {
  fromOrigin: Vec3;
  start: number;
  d0: number;
  d1: number;
  /** Cleared when the user zooms during the flight: the distance is theirs again, the origin still blends. */
  zoom: boolean;
}

/**
 * Three.js view of the simulation. Positions arrive in float64 metres. Each frame the focus position is
 * subtracted on the CPU (floating origin), so the GPU only ever sees small coordinates. A logarithmic depth
 * buffer covers the range from planet surfaces to the outer Solar System.
 */
export class SceneView {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 1, 1e18);
  private readonly controller: OrbitController;
  private readonly sphere = new THREE.SphereGeometry(1, 64, 32);
  private readonly light = new THREE.PointLight(0xffffff, 3, 0, 0);
  private readonly stars = createStarfield(STAR_COUNT);
  private readonly meshes = new Map<number, THREE.Mesh>();
  private readonly infos = new Map<number, BodyInfo>();
  private origin: Vec3 = [0, 0, 0];
  private focusId: number | null = null;
  private flight: Flight | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.camera.up.set(0, 0, 1);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.05), this.light, this.stars);
    this.controller = new OrbitController(
      canvas,
      (x, y) => this.pickAndFocus(x, y),
      () => {
        if (this.flight) this.flight.zoom = false;
      },
    );
    this.resize();
  }

  setBodies(bodies: BodyInfo[]): void {
    for (const mesh of this.meshes.values()) {
      this.scene.remove(mesh);
      (mesh.material as THREE.Material).dispose();
    }
    this.meshes.clear();
    this.infos.clear();
    this.focusId = null;
    this.flight = null;
    for (const b of bodies) {
      const material = b.star
        ? new THREE.MeshBasicMaterial({ color: b.color })
        : new THREE.MeshStandardMaterial({ color: b.color, roughness: 0.9, metalness: 0 });
      const mesh = new THREE.Mesh(this.sphere, material);
      mesh.userData.id = b.id;
      mesh.visible = false;
      this.scene.add(mesh);
      this.meshes.set(b.id, mesh);
      this.infos.set(b.id, b);
    }
  }

  /** Jump (no animation) to a focus and distance, for example after loading a scenario. */
  setView(focusId: number, distance: number): void {
    this.focusId = focusId;
    this.flight = null;
    this.controller.distance = distance;
    this.controller.minDistance = 1.5 * (this.infos.get(focusId)?.radius ?? 1);
  }

  /** Fly to a body: the origin blends to it and the distance log-interpolates over FLY_MS. */
  focusOn(id: number): void {
    const info = this.infos.get(id);
    if (!info || id === this.focusId) return;
    this.flight = {
      fromOrigin: [...this.origin],
      start: performance.now(),
      d0: this.controller.distance,
      d1: FOCUS_DISTANCE_RADII * info.radius,
      zoom: true,
    };
    this.focusId = id;
    this.controller.minDistance = 1.5 * info.radius;
  }

  focusName(): string {
    return this.focusId === null ? '' : (this.infos.get(this.focusId)?.name ?? '');
  }

  render(frame: RenderFrame, now: number): void {
    const index = new Map<number, number>();
    for (let i = 0; i < frame.count; i++) index.set(frame.ids[i], i);
    const p = frame.positions;

    // The focused body vanished (merged or removed): fly to the largest body left.
    if (this.focusId !== null && !index.has(this.focusId)) {
      const next = fallbackFocus(frame, (id) => this.infos.has(id));
      if (next !== null) this.focusOn(next);
    }

    const fi = this.focusId === null ? undefined : index.get(this.focusId);
    let origin: Vec3 = fi === undefined ? this.origin : [p[3 * fi], p[3 * fi + 1], p[3 * fi + 2]];
    if (this.flight) {
      const t = smoothstep((now - this.flight.start) / FLY_MS);
      const from = this.flight.fromOrigin;
      origin = [
        from[0] + (origin[0] - from[0]) * t,
        from[1] + (origin[1] - from[1]) * t,
        from[2] + (origin[2] - from[2]) * t,
      ];
      if (this.flight.zoom) this.controller.distance = logLerp(this.flight.d0, this.flight.d1, t);
      if (t >= 1) this.flight = null;
    }
    this.origin = origin;
    this.controller.applyTo(this.camera);

    const fovY = THREE.MathUtils.degToRad(this.camera.fov);
    const heightPx = this.canvas.clientHeight || 1;
    for (const [id, mesh] of this.meshes) {
      const i = index.get(id);
      if (i === undefined) {
        mesh.visible = false;
        continue;
      }
      // float64 subtraction on the CPU: only the small relative offset reaches the GPU.
      mesh.position.set(p[3 * i] - origin[0], p[3 * i + 1] - origin[1], p[3 * i + 2] - origin[2]);
      const distance = mesh.position.distanceTo(this.camera.position);
      mesh.scale.setScalar(displayRadius(frame.radii[i], distance, fovY, heightPx, MIN_RADIUS_PX));
      mesh.visible = true;
      if (this.infos.get(id)?.star) this.light.position.copy(mesh.position);
    }
    this.stars.position.copy(this.camera.position);
    this.renderer.render(this.scene, this.camera);
  }

  resize(): void {
    const width = this.canvas.clientWidth || 1;
    const height = this.canvas.clientHeight || 1;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.controller.dispose();
    for (const mesh of this.meshes.values()) (mesh.material as THREE.Material).dispose();
    this.sphere.dispose();
    this.stars.geometry.dispose();
    (this.stars.material as THREE.Material).dispose();
    // No forceContextLoss(): React StrictMode unmounts and remounts the effect on the same canvas, and the
    // new renderer gets the same WebGL context back from getContext(). A lost context would stay lost.
    this.renderer.dispose();
  }

  /**
   * Picks in screen space rather than by ray casting: bodies are often only a few pixels across, so each
   * visible body's centre is projected to pixels and the nearest one within reach (its drawn radius, or
   * MIN_PICK_RADIUS_PX for tiny dots) wins.
   */
  private pickAndFocus(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const fovY = THREE.MathUtils.degToRad(this.camera.fov);
    const heightPx = rect.height || 1;
    const candidates: PickCandidate[] = [];
    const v = new THREE.Vector3();
    for (const [id, mesh] of this.meshes) {
      if (!mesh.visible) continue;
      v.copy(mesh.position).project(this.camera);
      if (v.z < -1 || v.z > 1) continue; // behind the camera or beyond the far plane
      const distance = mesh.position.distanceTo(this.camera.position);
      candidates.push({
        id,
        sx: ((v.x + 1) / 2) * rect.width,
        sy: ((1 - v.y) / 2) * rect.height,
        radiusPx: mesh.scale.x / worldPerPixel(distance, fovY, heightPx),
        depth: v.z,
      });
    }
    const id = pickBody(candidates, clientX - rect.left, clientY - rect.top);
    if (id !== null) this.focusOn(id);
  }
}

/** Background stars that move with the camera and are drawn first, behind everything. */
function createStarfield(count: number): THREE.Points {
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const u = Math.random() * 2 - 1;
    const phi = Math.random() * 2 * Math.PI;
    const s = Math.sqrt(1 - u * u);
    positions[3 * i] = 1000 * s * Math.cos(phi);
    positions[3 * i + 1] = 1000 * s * Math.sin(phi);
    positions[3 * i + 2] = 1000 * u;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  // Opaque on purpose: three.js draws every transparent object after the opaque ones, so a transparent
  // starfield without a depth test would be painted over the planets. 0xbfbfbf is white at 75 %.
  const material = new THREE.PointsMaterial({
    size: 1.5, sizeAttenuation: false, color: 0xbfbfbf, depthTest: false, depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  points.renderOrder = -1;
  points.frustumCulled = false;
  return points;
}
