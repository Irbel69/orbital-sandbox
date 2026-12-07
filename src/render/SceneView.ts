import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import type { RenderFrame } from '../sim/interpolate';
import type { BodyInfo } from '../sim/protocol';
import { createBodyVisual, type BodyVisual } from './bodyVisual';
import { displayRadius, logLerp, smoothstep, worldPerPixel } from './cameraMath';
import { declutter, type LabelCandidate } from './declutter';
import { fallbackFocus } from './focus';
import { labelOffsetPx } from './labels';
import { OrbitController } from './OrbitController';
import { pickBody, type PickCandidate } from './picking';
import { skyRotation } from './sky';
import { TextureCache } from './textures';
import { TrailLine } from './trailLine';

/** Reference body of the orbit trails: none, the (largest) star, or the focused body. */
export type TrailFrame = 'off' | 'star' | 'focus';
/** 'visual' keeps every body at least MIN_RADIUS_PX on screen; 'real' draws the true radius. */
export type ScaleMode = 'visual' | 'real';

/** Minimum on-screen radius in pixels ("visual" scale mode): a 6 px disc, the design's "about 6 px". */
const MIN_RADIUS_PX = 3;
const FLY_MS = 1500;
/** Camera distance after flying to a body, in body radii. */
const FOCUS_DISTANCE_RADII = 8;
/** Star light: a PointLight without decay, so every planet is lit alike. Tuned by eye under ACES. */
const LIGHT_INTENSITY = 3;
const BLOOM = { strength: 1.2, radius: 0.6, threshold: 1.0 };
const SKY_INTENSITY = 0.35;
/**
 * Radius of the sky sphere, which is centred on the camera. Any value between the near (1) and far planes
 * works, since it is drawn first and without depth; well below far keeps it clear of float32 clipping.
 */
const SKY_RADIUS = 1e6;
/**
 * Labels are decluttered by their text boxes, which must stay this far apart (the larger body keeps its
 * label); a label not measured yet uses an estimate of its box.
 */
const LABEL_BOX_GAP_PX = 2;
/** Anchor distance for labels without a box; every label has one (measured or estimated), so it is a fallback. */
const LABEL_MIN_DIST_PX = 18;
/** Box estimate for a label not drawn yet, from the 12 px monospace font in styles.css (`.body-label`). */
const LABEL_CHAR_PX = 7.6;
const LABEL_HEIGHT_PX = 15;
/** A label never sits further than this fraction of the smaller viewport side from its body's centre. */
const LABEL_MAX_OFFSET = 0.3;

interface Label {
  object: CSS2DObject;
  /** The visible text; offset from the anchor by the body's drawn radius. */
  text: HTMLDivElement;
  /** The last `transform` written to `text`, so an unchanged offset costs no style write. */
  transform: string;
  /** Text box size (px): estimated from the name, then measured once (`offsetWidth`) after it is shown. */
  width: number;
  height: number;
  measured: boolean;
}

/** A body's centre projected to CSS pixels relative to the canvas, and its drawn radius there. */
interface Projected {
  id: number;
  sx: number;
  sy: number;
  radiusPx: number;
  depth: number;
}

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
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly bloomPass: UnrealBloomPass;
  private readonly outputPass = new OutputPass();
  private readonly textures: TextureCache;
  private readonly sphere = new THREE.SphereGeometry(1, 96, 48);
  private readonly sky: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private readonly light = new THREE.PointLight(0xffffff, LIGHT_INTENSITY, 0, 0);
  private readonly visuals = new Map<number, BodyVisual>();
  private readonly labelRenderer = new CSS2DRenderer();
  private readonly labels = new Map<number, Label>();
  private labelsOn = true;
  /** One per non-star body. */
  private readonly trails = new Map<number, TrailLine>();
  private trailMode: TrailFrame = 'star';
  private scale: ScaleMode = 'visual';
  /** The body the trails were last sampled around; when it changes they start over. */
  private trailRefId: number | null = null;
  private readonly infos = new Map<number, BodyInfo>();
  /** Per frame: body id → index in the frame. Reused across frames. */
  private readonly index = new Map<number, number>();
  /** Per body per frame: the direction to the star in view space. */
  private readonly sunDir = new THREE.Vector3();
  private origin: Vec3 = [0, 0, 0];
  private focusId: number | null = null;
  private flight: Flight | null = null;
  private readonly resizeObserver: ResizeObserver;
  /** Matches the current devicePixelRatio; replaced on every change (moving to another monitor, zoom). */
  private dprQuery: MediaQueryList | null = null;
  /**
   * Called when the focus changes: `setView`, `focusOn` (also from a canvas click or a label) and the
   * fallback focus when the focused body vanished (`auto` true only for that one). Not called by
   * `setBodies`, which only clears it.
   */
  onFocusChange: ((id: number, auto: boolean) => void) | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.textures = new TextureCache(this.renderer.capabilities.getMaxAnisotropy());
    this.camera.up.set(0, 0, 1);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.05), this.light);
    // RenderPass draws into a half-float target, so the Sun's colour above 1 survives until the bloom
    // threshold; OutputPass then applies ACES tone mapping and the sRGB conversion. The target is
    // multisampled: the canvas's own antialiasing does not apply to off-screen passes.
    this.composer = new EffectComposer(
      this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }),
    );
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);
    this.sky = this.createSky();
    this.scene.add(this.sky);
    this.requestSky();
    // Overlay above the canvas. Its root lets the pointer through (styles.css); only the labels catch it.
    this.labelRenderer.domElement.className = 'label-layer';
    canvas.after(this.labelRenderer.domElement);
    this.controller = new OrbitController(
      canvas,
      (x, y) => this.pickAndFocus(x, y),
      () => {
        if (this.flight) this.flight.zoom = false;
      },
    );
    this.resize();
    // The canvas, not the window: its size can change without a window resize (layout, scrollbars).
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.watchPixelRatio();
  }

  setBodies(bodies: BodyInfo[]): void {
    this.clearBodies();
    this.focusId = null;
    this.flight = null;
    this.requestSky();
    for (const b of bodies) {
      const visual = createBodyVisual(b, { sphere: this.sphere, textures: this.textures });
      visual.group.visible = false;
      this.scene.add(visual.group);
      this.visuals.set(b.id, visual);
      this.infos.set(b.id, b);
      this.labels.set(b.id, this.createLabel(b, visual.group));
      if (!b.star) {
        const trail = new TrailLine(b.color);
        this.scene.add(trail.line);
        this.trails.set(b.id, trail);
      }
    }
  }

  /** Orbit trails around the star, around the focused body, or none. Changing it clears them. */
  set trailFrame(frame: TrailFrame) {
    if (frame === this.trailMode) return;
    this.trailMode = frame;
    this.clearTrails();
  }

  get trailFrame(): TrailFrame {
    return this.trailMode;
  }

  set scaleMode(mode: ScaleMode) {
    this.scale = mode;
  }

  get scaleMode(): ScaleMode {
    return this.scale;
  }

  /** Show or hide all body labels. */
  set showLabels(on: boolean) {
    this.labelsOn = on;
    if (!on) for (const l of this.labels.values()) l.object.visible = false;
  }

  get showLabels(): boolean {
    return this.labelsOn;
  }

  /** Jump (no animation) to a focus and distance, for example after loading a scenario. */
  setView(focusId: number, distance: number): void {
    const changed = focusId !== this.focusId;
    this.focusId = focusId;
    this.flight = null;
    this.controller.distance = distance;
    this.controller.minDistance = 1.5 * (this.infos.get(focusId)?.radius ?? 1);
    if (changed) this.onFocusChange?.(focusId, false);
  }

  /**
   * Fly to a body: the origin blends to it and the distance log-interpolates over FLY_MS. `auto` marks a
   * focus the view chose itself (the fallback), as reported to `onFocusChange`.
   */
  focusOn(id: number, auto = false): void {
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
    this.onFocusChange?.(id, auto);
  }

  focusName(): string {
    return this.focusId === null ? '' : (this.infos.get(this.focusId)?.name ?? '');
  }

  render(frame: RenderFrame, now: number): void {
    const index = this.index;
    index.clear();
    for (let i = 0; i < frame.count; i++) index.set(frame.ids[i], i);
    const p = frame.positions;

    // The focused body vanished (merged or removed): fly to the largest body left.
    if (this.focusId !== null && !index.has(this.focusId)) {
      const next = fallbackFocus(frame, (id) => this.infos.has(id));
      if (next !== null) this.focusOn(next, true);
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
    this.camera.updateMatrixWorld();
    this.sky.position.copy(this.camera.position);

    const fovY = THREE.MathUtils.degToRad(this.camera.fov);
    const heightPx = this.canvas.clientHeight || 1;
    for (const [id, { group }] of this.visuals) {
      const i = index.get(id);
      if (i === undefined) {
        group.visible = false;
        continue;
      }
      // float64 subtraction on the CPU: only the small relative offset reaches the GPU.
      group.position.set(p[3 * i] - origin[0], p[3 * i + 1] - origin[1], p[3 * i + 2] - origin[2]);
      const distance = group.position.distanceTo(this.camera.position);
      const radius = frame.radii[i];
      group.scale.setScalar(
        this.scale === 'real' ? radius : displayRadius(radius, distance, fovY, heightPx, MIN_RADIUS_PX),
      );
      group.visible = true;
      if (this.infos.get(id)?.star) this.light.position.copy(group.position);
    }
    // Second pass, once the star is placed: spin, and the sun direction in view space for the shaders.
    const sunDir = this.sunDir;
    for (const visual of this.visuals.values()) {
      if (!visual.group.visible) continue;
      sunDir.subVectors(this.light.position, visual.group.position).transformDirection(this.camera.matrixWorldInverse);
      visual.update(frame.time, sunDir);
    }
    this.updateTrails(frame, origin);
    this.composer.render();
    this.updateLabels();
    this.labelRenderer.render(this.scene, this.camera);
  }

  /** Matches the drawing buffer to the canvas's CSS size and the current device pixel ratio (capped at 2). */
  resize(): void {
    const width = this.canvas.clientWidth || 1;
    const height = this.canvas.clientHeight || 1;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(width, height);
    this.labelRenderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.onFocusChange = null;
    this.resizeObserver.disconnect();
    this.dprQuery?.removeEventListener('change', this.onPixelRatioChange);
    this.dprQuery = null;
    this.controller.dispose();
    this.clearBodies();
    this.sphere.dispose();
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.textures.dispose();
    this.renderPass.dispose();
    this.bloomPass.dispose();
    this.outputPass.dispose();
    this.composer.dispose();
    this.labelRenderer.domElement.remove();
    // No forceContextLoss(): React StrictMode unmounts and remounts the effect on the same canvas, and the
    // new renderer gets the same WebGL context back from getContext(). A lost context would stay lost.
    this.renderer.dispose();
  }

  /**
   * A `(resolution: Xdppx)` query only reports leaving the current ratio, so it is re-armed for the new one
   * on every change. The canvas's CSS size may stay the same (the ResizeObserver then stays quiet).
   */
  private watchPixelRatio(): void {
    this.dprQuery?.removeEventListener('change', this.onPixelRatioChange);
    this.dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    this.dprQuery.addEventListener('change', this.onPixelRatioChange);
  }

  private readonly onPixelRatioChange = (): void => {
    this.resize();
    this.watchPixelRatio();
  };

  /**
   * Milky Way panorama on a large inverted sphere that follows the camera: drawn first (renderOrder −1)
   * without depth test or write, so every body draws over it. Not `scene.background`: three turns an
   * equirectangular background into a cube render target (4096² per face for an 8k panorama, ≈ 0.5 GB).
   * 4k (≈ 43 MB with mipmaps) where the GPU takes it, else 2k. See `sky.ts` for the frame (galactic) and
   * the rotation into the ecliptic world. Black until the texture arrives (`requestSky`).
   */
  private createSky(): THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial> {
    const material = new THREE.MeshBasicMaterial({
      color: new THREE.Color(SKY_INTENSITY, SKY_INTENSITY, SKY_INTENSITY), // linear: backgroundIntensity
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      toneMapped: true,
      visible: false,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), material);
    sky.scale.setScalar(SKY_RADIUS);
    sky.renderOrder = -1;
    sky.frustumCulled = false;
    const r = skyRotation();
    const m = new THREE.Matrix4().set(r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, 0, 0, 0, 1);
    sky.quaternion.setFromRotationMatrix(m);
    return sky;
  }

  /**
   * Requests the sky panorama unless it is already shown. Called from the constructor and again from
   * `setBodies`, so a failed load (the cache forgets failures) is retried with the next scenario. A request
   * still in flight just gains a second listener, which sets the same texture.
   */
  private requestSky(): void {
    const material = this.sky.material;
    if (material.map) return;
    const file = this.renderer.capabilities.maxTextureSize >= 4096 ? '4k_stars_milky_way.jpg' : '2k_stars_milky_way.jpg';
    this.textures.request(file, (texture) => {
      material.map = texture;
      material.visible = true;
      material.needsUpdate = true;
    });
  }

  /**
   * Samples each trail relative to the reference body (the largest star, or the focus) and places it. The
   * reference's own trail and those of bodies missing from the frame are hidden.
   */
  private updateTrails(frame: RenderFrame, origin: Vec3): void {
    const refId = this.trailMode === 'off' ? null : this.trailMode === 'focus' ? this.focusId : this.largestStar();
    if (refId !== this.trailRefId) {
      this.clearTrails();
      this.trailRefId = refId;
    }
    const ri = refId === null ? undefined : this.index.get(refId);
    for (const [id, trail] of this.trails) {
      const bi = this.index.get(id);
      if (ri === undefined || bi === undefined || id === refId) trail.line.visible = false;
      else trail.update(frame.positions, bi, frame.positions, ri, origin);
    }
  }

  /** The star with the largest radius in this frame, else the largest body; null for an empty frame. */
  private largestStar(): number | null {
    let best: BodyInfo | null = null;
    for (const id of this.index.keys()) {
      const info = this.infos.get(id);
      if (!info) continue;
      if (!best || (info.star && !best.star) || (info.star === best.star && info.radius > best.radius)) best = info;
    }
    return best?.id ?? null;
  }

  private clearTrails(): void {
    for (const trail of this.trails.values()) trail.clear();
  }

  private createLabel(info: BodyInfo, group: THREE.Group): Label {
    const text = document.createElement('div');
    text.className = 'body-label';
    text.textContent = info.name;
    text.addEventListener('click', (e) => {
      e.stopPropagation();
      this.focusOn(info.id);
    });
    const wrapper = document.createElement('div');
    wrapper.appendChild(text);
    const object = new CSS2DObject(wrapper);
    object.center.set(0, 1); // the anchor (the body's centre) is the wrapper's bottom-left corner
    object.visible = false;
    group.add(object);
    return {
      object, text, transform: '',
      width: LABEL_CHAR_PX * info.name.length, height: LABEL_HEIGHT_PX, measured: false,
    };
  }

  /**
   * Declutters the labels of the bodies in front of the camera (larger radius wins, the focused body always)
   * and moves each kept label just outside its body's drawn disc.
   */
  private updateLabels(): void {
    if (!this.labelsOn) return;
    const width = this.canvas.clientWidth || 1;
    const height = this.canvas.clientHeight || 1;
    const projected = this.projectBodies(width, height);
    const maxOffset = LABEL_MAX_OFFSET * Math.min(width, height);
    const candidates: LabelCandidate[] = [];
    for (const p of projected) {
      const label = this.labels.get(p.id);
      if (!label) continue;
      // Shown last frame, so laid out: one layout read per label, ever.
      if (!label.measured && label.object.visible && label.text.offsetWidth > 0) {
        label.width = label.text.offsetWidth;
        label.height = label.text.offsetHeight;
        label.measured = true;
      }
      const d = labelOffsetPx(p.radiusPx, maxOffset);
      candidates.push({
        id: p.id,
        x: p.sx + d,
        y: p.sy - d,
        width: label.width,
        height: label.height,
        priority: p.id === this.focusId ? Infinity : (this.infos.get(p.id)?.radius ?? 0),
      });
    }
    const kept = declutter(candidates, LABEL_MIN_DIST_PX, LABEL_BOX_GAP_PX);
    for (const l of this.labels.values()) l.object.visible = false;
    for (const p of projected) {
      const label = this.labels.get(p.id);
      if (!label || !kept.has(p.id)) continue;
      label.object.visible = true;
      const d = labelOffsetPx(p.radiusPx, maxOffset);
      const transform = `translate(${d.toFixed(1)}px, ${(-d).toFixed(1)}px)`;
      if (transform !== label.transform) {
        label.text.style.transform = transform;
        label.transform = transform;
      }
    }
  }

  /** Visible bodies in front of the camera, projected to CSS pixels of a `width` × `height` canvas. */
  private projectBodies(width: number, height: number): Projected[] {
    const fovY = THREE.MathUtils.degToRad(this.camera.fov);
    const out: Projected[] = [];
    const v = new THREE.Vector3();
    for (const [id, { group }] of this.visuals) {
      if (!group.visible) continue;
      v.copy(group.position).project(this.camera);
      if (v.z < -1 || v.z > 1) continue; // behind the camera or beyond the far plane
      const distance = group.position.distanceTo(this.camera.position);
      out.push({
        id,
        sx: ((v.x + 1) / 2) * width,
        sy: ((1 - v.y) / 2) * height,
        radiusPx: group.scale.x / worldPerPixel(distance, fovY, height),
        depth: v.z,
      });
    }
    return out;
  }

  private clearBodies(): void {
    // A CSS2DObject takes its element out of the overlay when it is removed from its parent.
    for (const label of this.labels.values()) label.object.removeFromParent();
    this.labels.clear();
    for (const visual of this.visuals.values()) {
      this.scene.remove(visual.group);
      visual.dispose();
    }
    this.visuals.clear();
    for (const trail of this.trails.values()) {
      this.scene.remove(trail.line);
      trail.dispose();
    }
    this.trails.clear();
    this.trailRefId = null;
    this.infos.clear();
  }

  /**
   * Picks in screen space rather than by ray casting: bodies are often only a few pixels across, so each
   * visible body's centre is projected to pixels and the nearest one within reach (its drawn radius, or
   * MIN_PICK_RADIUS_PX for tiny dots) wins.
   */
  private pickAndFocus(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const candidates: PickCandidate[] = this.projectBodies(rect.width || 1, rect.height || 1);
    const id = pickBody(candidates, clientX - rect.left, clientY - rect.top);
    if (id !== null) this.focusOn(id);
  }
}
