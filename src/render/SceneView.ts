import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import type { RenderFrame } from '../sim/interpolate';
import type { OrbitInfo } from '../sim/orbits';
import type { BodyInfo, CollisionInfo } from '../sim/protocol';
import type { TrailMode } from '../sim/trailSampler';
import { defaultPlacementOffset, rayPlaneZ } from '../ui/placement';
import { GlowOutputPass, GlowPass } from './bloomPasses';
import { createBodyVisual, type BodyView, type BodyVisual } from './bodyVisual';
import { DashedPath } from './dashedPath';
import { CameraController, type CameraMode, type CameraWorld } from './CameraController';
import { displayRadius, worldPerPixel } from './cameraMath';
import { nearestBodyIndex } from './cameraModes';
import { declutter, type LabelCandidate } from './declutter';
import {
  FLASH_MAX, FLASH_MS, addCapped, emptyPointCloud, flashAlpha, flashGrowth, flashSizePx, packDebris,
  packPointBodies, resetPointCloud,
} from './effects';
import { fallbackFocus } from './focus';
import { labelOffsetPx } from './labels';
import {
  MergeClock, SINK_FLASH_ALPHA, SINK_FLASH_SIZE, ghostEndRadius, ghostRadius, mergeOffset, mergeProgress, sinkDurationMs,
  sinkEntrySlope, sinkStart, tweenRadius,
} from './mergeAnimation';
import { heatRadius, toBodyFixed } from './heatSpots';
import { Overlays, type OrbitsMode } from './overlayObjects';
import { hoverRing, pickBody, type PickCandidate } from './picking';
import { skyRotation } from './sky';
import { TextureCache } from './textures';
import { TrailLine } from './trailLine';
import { TrailFeed } from './trails';

/** The frame of the orbit trails: the world (simulation origin), each body's Hill parent, the locked body, or none. */
export type TrailFrame = TrailMode;
/** 'visual' keeps every body at least MIN_RADIUS_PX on screen; 'real' draws the true radius. */
export type ScaleMode = 'visual' | 'real';

/** Minimum on-screen radius in pixels ("visual" scale mode): a 6 px disc, the design's "about 6 px". */
const MIN_RADIUS_PX = 3;
/** Camera distance after flying to a body, in body radii. */
const FOCUS_DISTANCE_RADII = 8;
/** Star light: a PointLight without decay, so every planet is lit alike. Tuned by eye under ACES. */
const LIGHT_INTENSITY = 3;
const BLOOM = { strength: 1.2, radius: 0.6, threshold: 1.0 };
/**
 * Milky Way tone curve, on the panorama's linear colour c: gain · c^gamma, then scaled down to luminance
 * ≤ maxLuminance. The ESO panorama is dark (median sRGB 8/255). Gain 2.5 makes the band clearly visible under
 * ACES; gamma 1.4 pushes the faint star field and the JPEG grain back towards black, so planets and labels
 * stand out (gain 6, gamma 1.15 looked fine on a whole-sky preview but grainy at the 50° view, where one
 * texel of the 4k file is 1.5 px). The cap keeps every star below the bloom threshold (1), so none blooms.
 */
const SKY_TONE = { gain: 2.5, gamma: 1.4, maxLuminance: 0.9 };
/** Sky panorama by GPU: 4k where the GPU takes it, else 2k (`sky.ts` has the frame). */
const SKY_FILES = { large: '4k_milky_way_eso.jpg', small: '2k_milky_way_eso.jpg' };
const SKY_VERTEX = /* glsl */ `
varying vec2 vUv;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() {
  vUv = vec2(1.0 - uv.x, uv.y); // seen from inside: read the panorama mirrored, so the sky is not (sky.ts)
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`;
const SKY_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform float uGain;
uniform float uGamma;
uniform float uMaxLuminance;
varying vec2 vUv;
#include <common>
#include <logdepthbuf_pars_fragment>
void main() {
  #include <logdepthbuf_fragment>
  vec3 c = uGain * pow(texture2D(uMap, vUv).rgb, vec3(uGamma));
  c *= min(1.0, uMaxLuminance / max(luminance(c), 1e-6));
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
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
/**
 * Box estimate for a label not drawn yet, from `.body-label` in styles.css: 10.5 px JetBrains Mono (0.6 em
 * advance) with 0.08 em tracking, plus 6 px of leader rule and padding spread over a short name.
 */
const LABEL_CHAR_PX = 7.4;
const LABEL_HEIGHT_PX = 14;
/** A label never sits further than this fraction of the smaller viewport side from its body's centre. */
const LABEL_MAX_OFFSET = 0.3;
/** Debris particles: a fixed size in CSS px (PointsMaterial scales it by the pixel ratio) and a warm grey. */
const DEBRIS_SIZE_PX = 2;
const DEBRIS_COLOR = 0xb3a594;
/**
 * Point bodies: sprite size (px; the glow texture's bright centre is about half of it, so at least 2 px)
 * and a colour gain below 1, so a single point stays under the bloom threshold.
 */
const POINT_SIZE_PX = 5;
const POINT_GAIN = 0.8;
/** The farthest zoom-out of a scenario whose view is closer than 1/20 of this (m). */
const MAX_DISTANCE = 1e15;
/** Linear flash colour, above 1 so the bloom pass (threshold 1) picks it up while it is bright. */
const FLASH_COLOR = new THREE.Color(4, 2.9, 1.7);
const PREDICTION_COLOR = 0x4fd8ff;
/** The selected body's predicted path (O): yellow, as in Universe Sandbox. */
const PATH_COLOR = 0xffd24a;
/** Opacity of the ghost of a body being placed. */
const GHOST_OPACITY = 0.45;
/** The placement plane is not hit further than this many camera distances away (near its horizon). */
const PLANE_MAX_DISTANCE = 1000;
/** A body placed from the keyboard (C without a ghost) goes this many drawn radii from the reference body. */
const DEFAULT_PLACEMENT_RADII = 4;
/** A body added but not in any frame after this long (ms) is taken as gone (merged at once). */
const PENDING_MS = 1000;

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

/** An impact flash: drawn on the survivor's surface along the impact normal while the survivor exists. */
interface Flash {
  sprite: THREE.Sprite;
  start: number;
  sizePx: number;
  survivorId: number;
  normal: Vec3;
  /** The impact site in world metres, used once the survivor is gone. */
  site: Vec3;
  /** A sink-in started with it: small, dim and at the contact rim for its whole life, so it hides nothing. */
  sink: boolean;
}

/**
 * A merge's sink-in (`mergeAnimation.ts`): the absorbed body's own visual (kept for undo anyway, so nothing is
 * created or disposed) drawn relative to the survivor, sinking from contact into the centre.
 */
interface MergeGhost {
  survivorId: number;
  /** Merge clock (ms) at the start. */
  start: number;
  duration: number;
  /** Entry slope of the sink curve (`sinkEntrySlope`): the approach speed carried into the sink. */
  slope: number;
  /** Offset from the survivor's centre (m) where the sink starts (`sinkStart`). */
  offset: Vec3;
  radius: number;
  endRadius: number;
  /** Set once the absorbed body has left the frames: if it comes back (undo), the ghost ends. */
  gone: boolean;
}

/** The survivor's drawn radius grows from `from` (m) to its radius in the frames over the sink-in. */
interface RadiusTween {
  from: number;
  start: number;
  duration: number;
  slope: number;
}

/**
 * Three.js view of the simulation. Positions arrive in float64 metres. Each frame the focus position is
 * subtracted on the CPU (floating origin), so the GPU only ever sees small coordinates. A logarithmic depth
 * buffer covers the range from planet surfaces to the outer Solar System.
 */
export class SceneView {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  /** The far plane covers a galaxy seen from outside (~1e21 m); the log depth buffer keeps the precision. */
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 1, 1e23);
  private readonly controller: CameraController;
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly bloomPass: GlowPass;
  private readonly outputPass: GlowOutputPass;
  private readonly textures: TextureCache;
  private readonly sphere = new THREE.SphereGeometry(1, 96, 48);
  /** For the body the camera stands on: at 1.002 R the 96-segment sphere's facets show on the horizon. */
  private readonly fineSphere = new THREE.SphereGeometry(1, 256, 128);
  /** The body currently drawn with `fineSphere`. */
  private fineId: number | null = null;
  private readonly sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly light = new THREE.PointLight(0xffffff, LIGHT_INTENSITY, 0, 0);
  private readonly visuals = new Map<number, BodyVisual>();
  private readonly labelRenderer = new CSS2DRenderer();
  private readonly labels = new Map<number, Label>();
  /** Grid (G), habitable zones (H) and orbits (O). */
  private readonly overlays = new Overlays();
  private labelsOn = true;
  /** One per body that is not a point body (stars too: in the 'origin' frame they move). */
  private readonly trails = new Map<number, TrailLine>();
  private trailMode: TrailFrame = 'origin';
  /** Trail points from the worker, waiting for the displayed time to reach them. */
  private readonly trailFeed = new TrailFeed();
  private scale: ScaleMode = 'visual';
  private readonly infos = new Map<number, BodyInfo>();
  /** Body id → Hill parent id, from the latest hierarchy (for the rotating frame). */
  private parents = new Map<number, number | null>();
  /** Per frame: body id → index in the frame. Reused across frames. */
  private readonly index = new Map<number, number>();
  /** Per body per frame: the direction to the star in view space. */
  private readonly sunDir = new THREE.Vector3();
  /** Reused for every body each frame: its drawn radius in pixels and the direction to the star. */
  private readonly bodyView: BodyView = { radiusPx: 0, sunDirWorld: new THREE.Vector3() };
  private origin: Vec3 = [0, 0, 0];
  /** The body the camera locks on (in free or landed mode: the last one locked). */
  private focusId: number | null = null;
  /** Every test particle (debris) of the frame, as one point cloud; not pickable, no labels or trails. */
  private readonly debris: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private debrisBuffer = new Float32Array(0);
  /**
   * Point bodies (`BodyInfo.point`, galaxy stars): massive, but drawn as one point cloud with per-point
   * colours, without visuals, labels, trails, tree rows or picking.
   */
  private readonly points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly pointCloud = emptyPointCloud();
  /** Linear colour of every point body, by id. */
  private readonly pointColors = new Map<number, readonly [number, number, number]>();
  /** Soft radial dot shared by the flashes and the impact marker. */
  private readonly glowTexture: THREE.Texture;
  private readonly flashes: Flash[] = [];
  private readonly flashOffset = new THREE.Vector3();
  /** Sink-in ghosts by absorbed id, and the survivors' radius tweens; timed by `mergeClock`. */
  private readonly mergeGhosts = new Map<number, MergeGhost>();
  private readonly radiusTweens = new Map<number, RadiusTween>();
  private readonly mergeClock = new MergeClock();
  private readonly ghostOffset: Vec3 = [0, 0, 0];
  /** Heat spots cool on simulated time and the merge clock: their values at the last frame. */
  private heatSimTime = Number.NaN;
  private heatClockMs = 0;
  private readonly heatDir: Vec3 = [0, 0, 0];
  /** The path of a body being placed (cyan). */
  private readonly prediction: DashedPath;
  /** The selected body's predicted path (O on, yellow). */
  private readonly path: DashedPath;
  /** The body being placed, drawn translucent at an offset from its reference body. */
  private readonly ghost: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private ghostSpec: { refId: number | null; offset: Vec3; radius: number } | null = null;
  /** The frame last rendered: reference positions for the placement plane. */
  private lastFrame: RenderFrame | null = null;
  /**
   * Bodies added by `addBody` that no frame has shown yet, with the wall time (ms) they were added:
   * `bodyAdded` arrives before the first frame that contains the body, and focusing it at once must not
   * count as "the focused body vanished" (the fallback would fly to the star).
   */
  private readonly pendingSince = new Map<number, number>();
  /** Waiting for the next frame to be read as a PNG (F10). */
  private screenshotDone: ((dataUrl: string) => void) | null = null;
  private readonly resizeObserver: ResizeObserver;
  /** Matches the current devicePixelRatio; replaced on every change (moving to another monitor, zoom). */
  private dprQuery: MediaQueryList | null = null;
  /**
   * Called when the focus changes: `setView`, `focusOn` (also from a canvas click or a label) and the
   * fallback focus when the focused body vanished (`auto` true only for that one). Not called by
   * `setBodies`, which only clears it.
   */
  onFocusChange: ((id: number, auto: boolean) => void) | null = null;
  /** The body under the mouse (screen-space picking, or its label), or null. */
  private hoverId: number | null = null;
  /** The mouse over the canvas (client px), null when it is elsewhere or a touch. */
  private hoverPointer: { x: number; y: number } | null = null;
  /**
   * The canvas's page offset for the per-frame hover pick, read in `resize` (the ResizeObserver, pixel-ratio
   * changes) rather than by a layout query every frame. The canvas is fixed and full-window: it never scrolls.
   */
  private canvasRect = { left: 0, top: 0 };
  /** A mouse button is down on the canvas (a drag): no hover. */
  private pointerDown = false;
  /** The label the mouse is over (labels sit above the canvas). */
  private labelHoverId: number | null = null;
  /** The selected body (for the fly-to cursor). */
  private selected: number | null = null;
  /** The ring drawn around the hovered body, in the label layer. */
  private readonly hoverRingEl: HTMLDivElement;
  /** The canvas cursor last written (inline style), so an unchanged one costs no style write. */
  private cursor = '';
  /** The bodies projected this frame (labels and hover). */
  private projected: Projected[] = [];
  /** A body clicked (canvas or label): `double` for a double click. */
  onBodyClick: ((id: number, double: boolean) => void) | null = null;
  /** A single click on the canvas that hit no body. */
  onEmptyClick: (() => void) | null = null;
  onCameraModeChange: ((mode: CameraMode) => void) | null = null;
  /** The rotating frame (K) was turned on or off (off also when the camera unlocks or a scenario loads). */
  onRotatingChange: ((on: boolean) => void) | null = null;
  /**
   * The trail setting the worker must sample with changed (the mode, or the locked body in 'focus' mode):
   * send it as `setTrails`. Points of an older epoch are dropped.
   */
  onTrailConfig: ((mode: TrailFrame, focusId: number | null, epoch: number) => void) | null = null;
  /** The number of texture loads in flight changed (for a loading indicator). */
  onTexturesPending: ((pending: number) => void) | null = null;

  /** Texture loads in flight now (the sky starts loading in the constructor, before a listener is set). */
  get texturesPending(): number {
    return this.textures.pending;
  }
  /** The bodies of the last frame, for the camera. Debris (no BodyInfo) is not a surface to fly by. */
  private readonly world: CameraWorld = {
    position: (id) => this.refPosition(id),
    radius: (id) => {
      const i = this.index.get(id);
      return this.lastFrame && i !== undefined ? this.lastFrame.radii[i] : null;
    },
    axes: (id) => {
      const visual = this.visuals.get(id);
      return visual && this.lastFrame && this.index.has(id) ? visual.axes(this.lastFrame.time) : null;
    },
    parent: (id) => this.parents.get(id) ?? null,
    time: () => this.lastFrame?.time ?? 0,
    nearestBody: (p) => {
      const f = this.lastFrame;
      if (!f) return null;
      const i = nearestBodyIndex(p, f.positions, f.radii, f.count, (k) => this.infos.has(f.ids[k]));
      if (i < 0) return null;
      const center: Vec3 = [f.positions[3 * i], f.positions[3 * i + 1], f.positions[3 * i + 2]];
      const radius = f.radii[i];
      const distance = Math.max(0, Math.hypot(p[0] - center[0], p[1] - center[1], p[2] - center[2]) - radius);
      return { center, radius, distance };
    },
  };

  constructor(private readonly canvas: HTMLCanvasElement) {
    // No antialiasing on the canvas: the composer draws everything off screen, and the canvas only receives the
    // OutputPass's full-screen triangle, where a multisampled drawing buffer changes nothing but costs memory
    // and a resolve every frame.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, logarithmicDepthBuffer: true });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.textures = new TextureCache(this.renderer.capabilities.getMaxAnisotropy());
    this.textures.onPendingChange = (n) => this.onTexturesPending?.(n);
    this.camera.up.set(0, 0, 1);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.05), this.light);
    // RenderPass draws into a half-float target, so the Sun's colour above 1 survives until the bloom
    // threshold; the output pass then adds the glow and applies ACES tone mapping and the sRGB conversion.
    // The target is multisampled: the canvas's own antialiasing does not apply to off-screen passes. Nothing
    // draws into it after the scene, so it is resolved once a frame (see `bloomPasses.ts`).
    // Only its colour is read afterwards, so the multisampled depth is not resolved (a second blit a frame).
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType, samples: 4, resolveDepthBuffer: false,
    }));
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new GlowPass(new THREE.Vector2(1, 1), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
    this.outputPass = new GlowOutputPass(this.bloomPass);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);
    this.sky = this.createSky();
    this.scene.add(this.sky);
    this.requestSky();
    this.glowTexture = createGlowTexture();
    this.debris = createDebris();
    this.points = createPoints(this.glowTexture);
    this.prediction = new DashedPath(PREDICTION_COLOR, this.glowTexture);
    this.path = new DashedPath(PATH_COLOR, this.glowTexture, 0.6);
    this.ghost = new THREE.Mesh(this.sphere, new THREE.MeshBasicMaterial({
      transparent: true, opacity: GHOST_OPACITY, depthWrite: false,
    }));
    this.ghost.visible = false;
    this.scene.add(
      this.debris, this.points, this.prediction.line, this.prediction.marker, this.path.line, this.path.marker, this.ghost,
      this.overlays.root,
    );
    // Overlay above the canvas. Its root lets the pointer through (styles.css); only the labels catch it.
    this.labelRenderer.domElement.className = 'label-layer';
    canvas.after(this.labelRenderer.domElement);
    this.hoverRingEl = document.createElement('div');
    this.hoverRingEl.className = 'hover-ring';
    this.hoverRingEl.hidden = true;
    this.labelRenderer.domElement.appendChild(this.hoverRingEl);
    canvas.addEventListener('pointermove', this.onHoverMove);
    canvas.addEventListener('pointerdown', this.onHoverDown);
    canvas.addEventListener('pointerup', this.onHoverUp);
    canvas.addEventListener('pointercancel', this.onHoverUp);
    canvas.addEventListener('pointerleave', this.onHoverLeave);
    this.controller = new CameraController(canvas, {
      onClick: (x, y) => this.pick(x, y, false),
      onDoubleClick: (x, y) => this.pick(x, y, true),
      onModeChange: (mode) => this.onCameraModeChange?.(mode),
      onRotatingChange: (on) => this.onRotatingChange?.(on),
      keyTarget: window,
      viewport: () => ({ fovY: THREE.MathUtils.degToRad(this.camera.fov), heightPx: this.canvas.clientHeight || 1 }),
    });
    this.resize();
    // The canvas, not the window: its size can change without a window resize (layout, scrollbars).
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.watchPixelRatio();
  }

  setBodies(bodies: BodyInfo[]): void {
    this.clearBodies();
    this.focusId = null;
    this.controller.jumpTo(null, this.controller.distance);
    this.requestSky();
    this.clearFlashes();
    this.setPrediction(null);
    this.setPath(null);
    this.setGhost(null);
    this.overlays.clear();
    this.lastFrame = null;
    for (const b of bodies) this.addBody(b);
    this.pendingSince.clear(); // a scenario's bodies are in its first frame
  }

  /**
   * Adds one body (created in the running simulation) with its visual, label and trail; the others are
   * kept. Shown from the first frame that contains it. A known id is ignored.
   */
  addBody(b: BodyInfo): void {
    if (this.infos.has(b.id)) return;
    if (b.point) {
      this.infos.set(b.id, b);
      const c = new THREE.Color(b.color).multiplyScalar(POINT_GAIN);
      this.pointColors.set(b.id, [c.r, c.g, c.b]);
      return;
    }
    const visual = createBodyVisual(b, { sphere: this.sphere, textures: this.textures });
    visual.group.visible = false;
    this.scene.add(visual.group);
    this.visuals.set(b.id, visual);
    this.infos.set(b.id, b);
    this.pendingSince.set(b.id, performance.now());
    this.labels.set(b.id, this.createLabel(b, visual.group));
    const trail = new TrailLine(b.color);
    this.scene.add(trail.line);
    this.trails.set(b.id, trail);
  }

  /** Trail points that came with a frame (`FrameSnapshot.trail`), drawn once the displayed time reaches them. */
  addTrailRecords(records: Float64Array, epoch: number): void {
    this.trailFeed.push(records, epoch);
  }

  /** Starts every trail over under a new epoch and reports the setting (`onTrailConfig`). */
  restartTrails(): void {
    this.clearTrails();
    this.trailFeed.epoch++;
    this.onTrailConfig?.(this.trailMode, this.trailMode === 'focus' ? this.focusId : null, this.trailFeed.epoch);
  }

  /**
   * After an undo or redo: `bodies` are the bodies that exist now. Ids not known yet are added (a body the
   * view never saw); ids that come back reuse their visuals, and bodies that are gone hide as deleted ones
   * do. Trails, flashes and the prediction start over, since the time jumped.
   */
  syncBodies(bodies: readonly BodyInfo[]): void {
    for (const b of bodies) this.addBody(b);
    this.clearTrails();
    this.clearFlashes();
    this.clearMerges();
    this.setPrediction(null);
    this.setPath(null);
  }

  /**
   * One flash per merge, at its impact site, sized by log(energy); it fades over FLASH_MS of wall time
   * (`now`, ms, the clock of `render`). At most FLASH_MAX at once: a new one replaces the oldest.
   * If the focused body was absorbed, the focus moves to its survivor.
   */
  addCollisions(events: readonly CollisionInfo[], now: number): void {
    for (const ev of events) {
      // A free camera anchored on the absorbed body (or landed on it) stays with the survivor.
      this.controller.reanchor(ev.absorbedId, ev.survivorId);
      // The focused body was absorbed: follow the body that absorbed it (an automatic focus, like the
      // fallback, which would otherwise pick the largest body left, often the star). Events arrive before
      // the frame without the absorbed body; survivorId is the final survivor of a chain.
      if (ev.absorbedId === this.focusId) this.focusOn(ev.survivorId, true);
      this.startMerge(ev);
      this.addHeatSpot(ev);
      const material = new THREE.SpriteMaterial({
        map: this.glowTexture, color: FLASH_COLOR, blending: THREE.AdditiveBlending,
        depthWrite: false, transparent: true,
      });
      const sprite = new THREE.Sprite(material);
      sprite.renderOrder = 3;
      sprite.visible = false;
      this.scene.add(sprite);
      const flash: Flash = {
        sprite, start: now, sizePx: flashSizePx(ev.energy), survivorId: ev.survivorId,
        normal: [ev.nx, ev.ny, ev.nz], site: [ev.x, ev.y, ev.z], sink: this.radiusTweens.has(ev.survivorId),
      };
      for (const old of addCapped(this.flashes, flash, FLASH_MAX)) this.disposeFlash(old);
    }
  }

  /**
   * Shows a predicted path: `points` (x, y, z per point, m) relative to body `refId` (absolute when null),
   * dashed and cyan; with `impact`, a red marker at the last point. Null hides it. The line is drawn at the
   * reference body's current position, so it stays attached to it while time runs.
   */
  setPrediction(p: { points: Float64Array; refId: number | null; impact: boolean } | null): void {
    this.prediction.set(p);
  }

  /**
   * The selected body's predicted path (`path` messages): points relative to body `refId`, dashed and
   * yellow, with a red marker at an impact. Null hides it.
   */
  setPath(p: { points: Float64Array; refId: number | null; impact: boolean } | null): void {
    this.path.set(p);
  }


  /** The frame of the orbit trails. Changing it starts them over. */
  set trailFrame(frame: TrailFrame) {
    if (frame === this.trailMode) return;
    this.trailMode = frame;
    this.restartTrails();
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

  /** G: the polar grid around the locked body. */
  set showGrid(on: boolean) {
    this.overlays.showGrid = on;
  }

  /** H: habitable zones around the stars (needs `setOrbits` for the masses). */
  set showHabitable(on: boolean) {
    this.overlays.showHabitable = on;
  }

  /** O: osculating orbits (from `setOrbits`): all, only the selected body's, or none. */
  set showOrbits(mode: OrbitsMode) {
    this.overlays.showOrbits = mode;
  }

  /** The selected body (the inspector's): its orbit in 'selected' mode. */
  set selectedId(id: number | null) {
    this.overlays.selectedId = id;
    this.selected = id;
  }

  /** The worker's latest `orbits` message. */
  setOrbits(orbits: readonly OrbitInfo[]): void {
    // No orbit lines for point bodies: hundreds of them would hide the galaxy.
    this.overlays.setOrbits(orbits.filter((o) => !this.infos.get(o.id)?.point), this.infos);
  }

  /**
   * F10: the next rendered frame, post-processing included, as a PNG data URL. It is read right after that
   * frame is drawn, in the same task: the drawing buffer is not preserved, so it is only valid until then.
   */
  requestScreenshot(done: (dataUrl: string) => void): void {
    this.screenshotDone = done;
  }

  /** Show or hide all body labels. */
  set showLabels(on: boolean) {
    this.labelsOn = on;
    if (!on) for (const l of this.labels.values()) l.object.visible = false;
  }

  get showLabels(): boolean {
    return this.labelsOn;
  }

  /** The camera's distance from the locked body (m), for a saved view. */
  get viewDistance(): number {
    return this.controller.distance;
  }

  /** Jump (no animation) to a focus and distance, for example after loading a scenario. */
  setView(focusId: number, distance: number): void {
    const changed = focusId !== this.focusId;
    this.setFocusId(focusId);
    this.controller.jumpTo(focusId, distance);
    this.controller.minDistance = 1.5 * (this.infos.get(focusId)?.radius ?? 1);
    // Zooming out stops at 20 times the scenario's view (but never below the Solar System's 1e15 m).
    this.controller.maxDistance = Math.max(MAX_DISTANCE, 20 * distance);
    if (changed) this.onFocusChange?.(focusId, false);
  }

  /**
   * Lock the camera on a body and fly there: the look point blends onto it and the distance log-interpolates
   * (from free or landed mode, starting at the camera's exact pose). `auto` marks a focus the view chose
   * itself (the fallback, a merge), as reported to `onFocusChange`; in free or landed mode an automatic one
   * only changes the body Esc returns to, without moving the camera.
   */
  focusOn(id: number, auto = false): void {
    const info = this.infos.get(id);
    if (!info) return;
    const locked = this.controller.mode === 'locked';
    if (id === this.focusId && (locked || auto)) return;
    this.setFocusId(id);
    if (auto && !locked) {
      this.controller.setLockTarget(id);
    } else {
      this.controller.minDistance = 1.5 * info.radius;
      this.controller.lockOn(id, FOCUS_DISTANCE_RADII * info.radius);
    }
    this.onFocusChange?.(id, auto);
  }

  /** The locked body changes; trails relative to it start over. */
  private setFocusId(id: number | null): void {
    if (id === this.focusId) return;
    this.focusId = id;
    if (this.trailMode === 'focus') this.restartTrails();
  }

  /** The latest hierarchy: every body's Hill parent. */
  setParents(entries: readonly (readonly [number, number | null])[]): void {
    this.parents = new Map(entries);
  }

  /**
   * K: the locked camera co-rotates with the line from the locked body's parent to it, so the parent stays
   * fixed on screen. Only while locked; returns whether it is on. 'focus' trails stay in world axes.
   */
  set rotatingFrame(on: boolean) {
    this.controller.setRotating(on);
  }

  get rotatingFrame(): boolean {
    return this.controller.rotating;
  }

  get cameraMode(): CameraMode {
    return this.controller.mode;
  }

  /** C: land on body `id`, or take off again when landed. False if there is nothing to land on. */
  toggleLanding(id: number | null): boolean {
    return this.controller.toggleLanding(id);
  }

  /** Esc: from free or landed mode, fly back to the locked body. False if the camera is locked already. */
  returnToLocked(): boolean {
    return this.controller.returnToLocked((id) => FOCUS_DISTANCE_RADII * (this.infos.get(id)?.radius ?? 1));
  }

  /** Camera rotation and click-to-focus by pointer (off while placing a body; the wheel always zooms). */
  set pointerGestures(on: boolean) {
    this.controller.pointerGestures = on;
  }

  /**
   * Where the pointer at (clientX, clientY) meets the placement plane: the plane through body `refId`
   * (the world origin when null) parallel to the ecliptic. Returns the point relative to that body (m,
   * float64) and the metres per pixel there, or null if the ray misses the plane (parallel, behind the
   * camera, beyond PLANE_MAX_DISTANCE camera distances) or the body is not in the last frame.
   */
  planePoint(clientX: number, clientY: number, refId: number | null): { point: Vec3; metresPerPx: number } | null {
    const ref = this.refPosition(refId);
    if (!ref) return null;
    const rect = this.canvas.getBoundingClientRect();
    const nx = ((clientX - rect.left) / (rect.width || 1)) * 2 - 1;
    const ny = 1 - ((clientY - rect.top) / (rect.height || 1)) * 2;
    // The ray direction in camera space, rotated to world: no subtraction of large numbers, so it is exact
    // even far from the origin.
    const tanY = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const d = new THREE.Vector3(nx * tanY * this.camera.aspect, ny * tanY, -1).applyQuaternion(this.camera.quaternion);
    const cam = this.camera.position;
    const o = this.origin;
    const from: Vec3 = [cam.x + o[0] - ref[0], cam.y + o[1] - ref[1], cam.z + o[2] - ref[2]];
    const point = rayPlaneZ(from, [d.x, d.y, d.z], 0, PLANE_MAX_DISTANCE * this.controller.viewDistance);
    if (!point) return null;
    return { point, metresPerPx: this.metresPerPxAt(refId, point) ?? 1 };
  }

  /** Metres per screen pixel at `offset` from body `refId`, or null if that body is not in the last frame. */
  metresPerPxAt(refId: number | null, offset: Vec3): number | null {
    const ref = this.refPosition(refId);
    if (!ref) return null;
    const o = this.origin;
    const cam = this.camera.position;
    const distance = Math.hypot(ref[0] + offset[0] - o[0] - cam.x, ref[1] + offset[1] - o[1] - cam.y, ref[2] + offset[2] - o[2] - cam.z);
    return worldPerPixel(distance, THREE.MathUtils.degToRad(this.camera.fov), this.canvas.clientHeight || 1);
  }

  /** True if body `id` is in the last rendered frame. */
  hasBody(id: number): boolean {
    return this.index.has(id);
  }

  /**
   * Where a body placed from the keyboard goes, relative to body `refId`: DEFAULT_PLACEMENT_RADII drawn radii
   * away (so it is visibly apart at any zoom, and at least that many real radii), on the placement plane,
   * towards the camera. Null if the body is not in the last frame. Without a reference body, a tenth of the
   * camera distance from the world origin.
   */
  defaultPlacement(refId: number | null): Vec3 | null {
    const ref = this.refPosition(refId);
    if (!ref) return null;
    const cam = this.camera.position;
    const o = this.origin;
    const cameraRel: Vec3 = [cam.x + o[0] - ref[0], cam.y + o[1] - ref[1], cam.z + o[2] - ref[2]];
    const group = refId === null ? undefined : this.visuals.get(refId)?.group;
    const distance = group ? DEFAULT_PLACEMENT_RADII * group.scale.x : 0.1 * this.controller.viewDistance;
    return defaultPlacementOffset(cameraRel, distance);
  }

  /** Shows a translucent body of `radius` (m) and `color` at `offset` from body `refId`; null hides it. */
  setGhost(g: { refId: number | null; offset: Vec3; radius: number; color: string } | null): void {
    this.ghostSpec = g && { refId: g.refId, offset: g.offset, radius: g.radius };
    if (g) this.ghost.material.color.set(g.color);
    else this.ghost.visible = false;
  }

  focusName(): string {
    return this.focusId === null ? '' : (this.infos.get(this.focusId)?.name ?? '');
  }

  render(frame: RenderFrame, now: number): void {
    const index = this.index;
    index.clear();
    for (let i = 0; i < frame.count; i++) index.set(frame.ids[i], i);
    const p = frame.positions;
    // From here on, the camera and the placement read this frame's positions.
    this.lastFrame = frame;
    const mergeNow = this.mergeClock.advance(now, frame.time);
    const heatWallMs = mergeNow - this.heatClockMs;
    const heatSimS = Number.isNaN(this.heatSimTime) ? 0 : Math.max(0, frame.time - this.heatSimTime);
    this.heatClockMs = mergeNow;
    this.heatSimTime = frame.time;

    for (const [id, since] of this.pendingSince) {
      if (index.has(id) || now - since > PENDING_MS) this.pendingSince.delete(id);
    }
    // The focused body vanished (merged or removed): fly to the largest body left. A body just added is not
    // in the frames yet: wait for it.
    if (this.focusId !== null && !index.has(this.focusId) && !this.pendingSince.has(this.focusId)) {
      const next = fallbackFocus(frame, (id) => this.infos.has(id) && !this.infos.get(id)?.point);
      if (next !== null) this.focusOn(next, true);
    }

    // The floating origin: the locked camera's centre (the locked body, slid towards its parent at extreme
    // warp, or the flight's look point), else the camera itself.
    this.controller.update(now, this.world);
    const origin = this.controller.origin;
    this.origin = origin;
    this.controller.applyTo(this.camera);
    this.camera.updateMatrixWorld();
    this.useFineSphere(this.controller.landedId);
    this.sky.position.copy(this.camera.position);

    const fovY = THREE.MathUtils.degToRad(this.camera.fov);
    const heightPx = this.canvas.clientHeight || 1;
    for (const [id, visual] of this.visuals) {
      const { group } = visual;
      const i = index.get(id);
      if (i === undefined) {
        group.visible = false;
        visual.heat?.clear(); // gone (absorbed, deleted): its molten spots go with it
        continue;
      }
      // float64 subtraction on the CPU: only the small relative offset reaches the GPU.
      group.position.set(p[3 * i] - origin[0], p[3 * i + 1] - origin[1], p[3 * i + 2] - origin[2]);
      const distance = group.position.distanceTo(this.camera.position);
      const tween = this.radiusTweens.size > 0 ? this.radiusTweens.get(id) : undefined;
      const radius = tween
        ? tweenRadius(tween.from, frame.radii[i], mergeProgress(mergeNow - tween.start, tween.duration), tween.slope)
        : frame.radii[i];
      group.scale.setScalar(
        this.scale === 'real' ? radius : displayRadius(radius, distance, fovY, heightPx, MIN_RADIUS_PX),
      );
      group.visible = true;
      if (this.infos.get(id)?.star) this.light.position.copy(group.position);
    }
    if (this.mergeGhosts.size > 0 || this.radiusTweens.size > 0) this.updateMerges(mergeNow, fovY, heightPx);
    // Second pass, once the star is placed: spin, and the sun direction in view space for the shaders.
    const sunDir = this.sunDir;
    const bodyView = this.bodyView;
    for (const visual of this.visuals.values()) {
      if (!visual.group.visible) continue;
      const { group } = visual;
      bodyView.sunDirWorld.subVectors(this.light.position, group.position);
      sunDir.copy(bodyView.sunDirWorld).transformDirection(this.camera.matrixWorldInverse);
      bodyView.radiusPx = group.scale.x / worldPerPixel(group.position.distanceTo(this.camera.position), fovY, heightPx);
      visual.heat?.advance(heatSimS, heatWallMs);
      visual.update(frame.time, sunDir, bodyView);
    }
    const width = this.canvas.clientWidth || 1;
    const height = this.canvas.clientHeight || 1;
    this.projected = this.projectBodies(width, height);
    this.updateHover(width, height);
    this.updateTrails(frame, origin);
    this.updateDebris(frame, origin);
    this.updatePoints(frame, origin);
    this.updateFlashes(origin, now, fovY, heightPx);
    this.updatePaths(origin, fovY, heightPx);
    this.updateGhost(origin, fovY, heightPx);
    this.overlays.update({
      position: (id) => this.refPosition(id), infos: this.infos, ids: index.keys(), origin,
      camera: this.camera.position, centerId: this.focusId,
    });
    this.composer.render();
    if (this.screenshotDone) {
      const done = this.screenshotDone;
      this.screenshotDone = null;
      done(this.canvas.toDataURL('image/png'));
    }
    this.updateLabels(width, height);
    this.labelRenderer.render(this.scene, this.camera);
  }

  /** Matches the drawing buffer to the canvas's CSS size and the current device pixel ratio (capped at 2). */
  resize(): void {
    const width = this.canvas.clientWidth || 1;
    const height = this.canvas.clientHeight || 1;
    const rect = this.canvas.getBoundingClientRect();
    this.canvasRect = { left: rect.left, top: rect.top };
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
    this.onBodyClick = null;
    this.onEmptyClick = null;
    this.onCameraModeChange = null;
    this.onRotatingChange = null;
    this.onTrailConfig = null;
    this.onTexturesPending = null;
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener('pointermove', this.onHoverMove);
    this.canvas.removeEventListener('pointerdown', this.onHoverDown);
    this.canvas.removeEventListener('pointerup', this.onHoverUp);
    this.canvas.removeEventListener('pointercancel', this.onHoverUp);
    this.canvas.removeEventListener('pointerleave', this.onHoverLeave);
    this.canvas.style.cursor = '';
    this.dprQuery?.removeEventListener('change', this.onPixelRatioChange);
    this.dprQuery = null;
    this.controller.dispose();
    this.clearBodies();
    this.clearFlashes();
    this.overlays.dispose();
    this.debris.geometry.dispose();
    this.debris.material.dispose();
    this.points.geometry.dispose();
    this.points.material.dispose();
    this.prediction.dispose();
    this.path.dispose();
    this.ghost.material.dispose();
    this.glowTexture.dispose();
    this.sphere.dispose();
    this.fineSphere.dispose();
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
   * the rotation into the ecliptic world, `SKY_TONE` for the brightness. Black until the texture arrives
   * (`requestSky`).
   */
  private createSky(): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: null },
        uGain: { value: SKY_TONE.gain },
        uGamma: { value: SKY_TONE.gamma },
        uMaxLuminance: { value: SKY_TONE.maxLuminance },
      },
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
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
    const map = material.uniforms.uMap;
    if (map.value) return;
    const file = this.renderer.capabilities.maxTextureSize >= 4096 ? SKY_FILES.large : SKY_FILES.small;
    this.textures.request(file, (texture) => {
      map.value = texture;
      material.visible = true;
    });
  }

  /**
   * Appends the trail points the displayed time has reached, then draws each trail at its reference body with
   * the body's live position as its last vertex. A trail whose body or reference is not in the frame is hidden;
   * a point relative to another reference than the trail's (a new Hill parent) starts it over.
   */
  private updateTrails(frame: RenderFrame, origin: Vec3): void {
    this.trailFeed.drain(frame.time, (id, refId, x, y, z) => {
      const trail = this.trails.get(id);
      if (!trail) return;
      if (trail.refId !== refId) {
        trail.clear();
        trail.refId = refId;
      }
      trail.append(x, y, z);
    });
    const p = frame.positions;
    const live: Vec3 = [0, 0, 0];
    const ref: Vec3 = [0, 0, 0];
    for (const [id, trail] of this.trails) {
      const bi = this.index.get(id);
      const ri = trail.refId > 0 ? this.index.get(trail.refId) : -1;
      if (this.trailMode === 'off' || trail.refId < 0 || bi === undefined || ri === undefined) {
        trail.line.visible = false;
        continue;
      }
      ref[0] = ri < 0 ? 0 : p[3 * ri];
      ref[1] = ri < 0 ? 0 : p[3 * ri + 1];
      ref[2] = ri < 0 ? 0 : p[3 * ri + 2];
      live[0] = p[3 * bi] - ref[0];
      live[1] = p[3 * bi + 1] - ref[1];
      live[2] = p[3 * bi + 2] - ref[2];
      trail.highlight = id === this.hoverId;
      trail.update(live, ref, origin);
    }
  }

  /** Uploads the debris positions, relative to the origin, into the point cloud. */
  private updateDebris(frame: RenderFrame, origin: Vec3): void {
    const { buffer, count } = packDebris(frame, origin, this.debrisBuffer);
    let geometry = this.debris.geometry;
    if (buffer !== this.debrisBuffer) {
      // Grown (by doubling, so rarely): a new geometry, so the old GPU buffer is freed.
      this.debrisBuffer = buffer;
      geometry.dispose();
      geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(buffer, 3).setUsage(THREE.DynamicDrawUsage));
      this.debris.geometry = geometry;
    }
    geometry.setDrawRange(0, count);
    this.debris.visible = count > 0;
    if (count > 0) {
      const attr = geometry.getAttribute('position') as THREE.BufferAttribute;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, 3 * count);
      attr.needsUpdate = true;
    }
  }

  /** Uploads the point bodies' positions relative to the origin (and their colours when the set changed). */
  private updatePoints(frame: RenderFrame, origin: Vec3): void {
    if (this.pointColors.size === 0) {
      this.points.visible = false;
      return;
    }
    const cloud = this.pointCloud;
    const { grown, colorsChanged } = packPointBodies(frame, (id) => this.pointColors.get(id), origin, cloud);
    let geometry = this.points.geometry;
    if (grown) {
      geometry.dispose();
      geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(cloud.positions, 3).setUsage(THREE.DynamicDrawUsage));
      geometry.setAttribute('color', new THREE.BufferAttribute(cloud.colors, 3));
      this.points.geometry = geometry;
    }
    geometry.setDrawRange(0, cloud.count);
    this.points.visible = cloud.count > 0;
    if (cloud.count === 0) return;
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    position.clearUpdateRanges();
    position.addUpdateRange(0, 3 * cloud.count);
    position.needsUpdate = true;
    if (colorsChanged && !grown) {
      const color = geometry.getAttribute('color') as THREE.BufferAttribute;
      color.clearUpdateRanges();
      color.addUpdateRange(0, 3 * cloud.count);
      color.needsUpdate = true;
    }
  }

  /**
   * Places, sizes and fades the flashes; removes the finished ones. A flash sits on the survivor's drawn
   * surface along the impact normal (so it follows the body), or at the impact site once the survivor is gone.
   */
  private updateFlashes(origin: Vec3, now: number, fovY: number, heightPx: number): void {
    for (let k = this.flashes.length - 1; k >= 0; k--) {
      const f = this.flashes[k];
      const age = now - f.start;
      if (age >= FLASH_MS) {
        this.disposeFlash(f);
        this.flashes.splice(k, 1);
        continue;
      }
      const group = this.index.has(f.survivorId) ? this.visuals.get(f.survivorId)?.group : undefined;
      const pos = f.sprite.position;
      // A flash that came with a sink-in is small, dim and at the contact rim (not pulled out in front), so
      // the sinking body stays visible.
      const sinking = f.sink;
      if (group?.visible) {
        const r = group.scale.x;
        pos.set(group.position.x + f.normal[0] * r, group.position.y + f.normal[1] * r, group.position.z + f.normal[2] * r);
        // Depth-tested, and pulled one drawn radius towards the camera: then the body never covers a flash on
        // its near side or at its limb, while one on the far side sits at the centre's depth and only its
        // glow around the limb shows, as if from behind.
        const toCamera = this.flashOffset.subVectors(this.camera.position, pos);
        const d = toCamera.length();
        if (d > 0 && !sinking) pos.addScaledVector(toCamera, Math.min(r, 0.5 * d) / d);
      } else {
        pos.set(f.site[0] - origin[0], f.site[1] - origin[1], f.site[2] - origin[2]);
      }
      const size = (sinking ? SINK_FLASH_SIZE : 1) * f.sizePx * flashGrowth(age) * worldPerPixel(pos.distanceTo(this.camera.position), fovY, heightPx);
      f.sprite.scale.set(size, size, 1);
      f.sprite.material.opacity = (sinking ? SINK_FLASH_ALPHA : 1) * flashAlpha(age);
      f.sprite.visible = true;
    }
  }

  /** Places the predicted paths at their reference bodies; hidden while that body is not in the frame. */
  private updatePaths(origin: Vec3, fovY: number, heightPx: number): void {
    for (const path of [this.prediction, this.path]) {
      const ref = path.reference;
      if (ref === undefined) continue;
      path.update(this.refPosition(ref), origin, this.camera.position, fovY, heightPx);
    }
  }

  /** Places the ghost at its reference body plus the offset, at the displayed radius. */
  private updateGhost(origin: Vec3, fovY: number, heightPx: number): void {
    const g = this.ghostSpec;
    const ref = g ? this.refPosition(g.refId) : null;
    if (!g || !ref) {
      this.ghost.visible = false;
      return;
    }
    this.ghost.position.set(ref[0] + g.offset[0] - origin[0], ref[1] + g.offset[1] - origin[1], ref[2] + g.offset[2] - origin[2]);
    const distance = this.ghost.position.distanceTo(this.camera.position);
    this.ghost.scale.setScalar(
      this.scale === 'real' ? g.radius : displayRadius(g.radius, distance, fovY, heightPx, MIN_RADIUS_PX),
    );
    this.ghost.visible = true;
  }

  /**
   * Starts the sink-in of a merge: the absorbed body's ghost from its last drawn offset (relative to the
   * survivor) into the survivor's centre, and the survivor's radius tween. Point bodies have no visual.
   */
  private startMerge(ev: CollisionInfo): void {
    const f = this.lastFrame;
    const si = this.index.get(ev.survivorId);
    if (!f || si === undefined || !this.visuals.has(ev.survivorId)) return;
    const sx = f.positions[3 * si];
    const sy = f.positions[3 * si + 1];
    const sz = f.positions[3 * si + 2];
    const rs = f.radii[si];
    const now = this.mergeClock.ms;
    const ai = this.index.get(ev.absorbedId);
    const ra = ai !== undefined ? f.radii[ai] : (this.infos.get(ev.absorbedId)?.radius ?? 0);
    const contact = rs + ra;
    // Last drawn offset, brought in to contact; not drawn last frame: at contact along the impact normal.
    const drawn: Vec3 = ai !== undefined
      ? [f.positions[3 * ai] - sx, f.positions[3 * ai + 1] - sy, f.positions[3 * ai + 2] - sz]
      : [ev.nx * contact, ev.ny * contact, ev.nz * contact];
    const offset = sinkStart(drawn, drawn, contact);
    // The on-screen approach speed (m of drawn offset per wall second): the merge's relative speed times the
    // achieved warp, not a difference of drawn frames (one frame behind, and a skipped frame would inflate it).
    const depth = Math.hypot(offset[0], offset[1], offset[2]);
    const speed = ev.impactSpeed * f.achievedWarp;
    const duration = sinkDurationMs(depth, speed);
    const slope = sinkEntrySlope(depth, speed, duration);
    const tween = this.radiusTweens.get(ev.survivorId);
    if (tween && tween.start === now) {
      if (duration > tween.duration) { // a chain in one tick: one tween, the longest
        tween.duration = duration;
        tween.slope = slope;
      }
    } else {
      // A merge during a running tween starts from the radius drawn now.
      const from = tween
        ? tweenRadius(tween.from, rs, mergeProgress(now - tween.start, tween.duration), tween.slope)
        : rs;
      this.radiusTweens.set(ev.survivorId, { from, start: now, duration, slope });
    }
    if (!this.visuals.has(ev.absorbedId) || this.mergeGhosts.has(ev.absorbedId)) return;
    this.mergeGhosts.set(ev.absorbedId, {
      survivorId: ev.survivorId, start: now, duration, slope, offset,
      radius: ra, endRadius: ghostEndRadius(ra, rs), gone: false,
    });
  }

  /**
   * Draws each sink-in ghost at its survivor's drawn position plus the animated offset, at the animated
   * radius; ends finished ones, and those whose survivor is gone or whose body came back (undo). Runs after
   * the bodies are placed, before their shaders are updated.
   */
  private updateMerges(now: number, fovY: number, heightPx: number): void {
    for (const [id, tween] of this.radiusTweens) {
      if (now - tween.start >= tween.duration || !this.index.has(id)) this.radiusTweens.delete(id);
    }
    for (const [id, g] of this.mergeGhosts) {
      const visual = this.visuals.get(id);
      const survivor = this.visuals.get(g.survivorId);
      const present = this.index.has(id);
      if (!present) g.gone = true;
      const t = mergeProgress(now - g.start, g.duration);
      if (!visual || !survivor || !this.index.has(g.survivorId) || (g.gone && present) || t >= 1) {
        // Not in the frames: hidden now, and drawn again by the frame loop if it ever comes back.
        if (visual && !present) visual.group.visible = false;
        this.mergeGhosts.delete(id);
        continue;
      }
      const o = mergeOffset(this.ghostOffset, g.offset, t, g.slope);
      const group = visual.group;
      group.position.set(survivor.group.position.x + o[0], survivor.group.position.y + o[1], survivor.group.position.z + o[2]);
      const r = ghostRadius(g.radius, g.endRadius, t);
      const distance = group.position.distanceTo(this.camera.position);
      group.scale.setScalar(this.scale === 'real' ? r : displayRadius(r, distance, fovY, heightPx, MIN_RADIUS_PX));
      group.visible = true;
    }
  }

  /**
   * A molten spot on the survivor (`heatSpots.ts`) where the absorbed body goes in: along the sink-in ghost's
   * start offset (where the eye sees it enter), else the impact normal, turned into the survivor's body-fixed
   * frame at the displayed time so it spins with the surface. It fades in over the sink-in.
   */
  private addHeatSpot(ev: CollisionInfo): void {
    const survivor = this.visuals.get(ev.survivorId);
    const heat = survivor?.heat;
    const f = this.lastFrame;
    const si = this.index.get(ev.survivorId);
    if (!survivor || !heat || !f || si === undefined) return;
    const ai = this.index.get(ev.absorbedId);
    const ra = ai !== undefined ? f.radii[ai] : (this.infos.get(ev.absorbedId)?.radius ?? 0);
    const rs = f.radii[si];
    const ghost = this.mergeGhosts.get(ev.absorbedId);
    const dir = ghost && ghost.survivorId === ev.survivorId ? ghost.offset : [ev.nx, ev.ny, ev.nz];
    const { pole, primeMeridian } = survivor.axes(f.time);
    toBodyFixed(dir, pole, primeMeridian, this.heatDir);
    heat.add(this.heatDir, heatRadius(ra, rs), ev.energy, this.radiusTweens.get(ev.survivorId)?.duration);
  }

  /** Ends every sink-in at once (load, undo, rewind): the ghosts hide until their body is in a frame again. */
  private clearMerges(): void {
    for (const visual of this.visuals.values()) visual.heat?.clear();
    for (const id of this.mergeGhosts.keys()) {
      const visual = this.visuals.get(id);
      if (visual && !this.index.has(id)) visual.group.visible = false;
    }
    this.mergeGhosts.clear();
    this.radiusTweens.clear();
  }

  /** World position (m) of body `refId` in the last rendered frame; the world origin for null; null if absent. */
  private refPosition(refId: number | null): Vec3 | null {
    if (refId === null) return [0, 0, 0];
    const f = this.lastFrame;
    const i = this.index.get(refId);
    if (!f || i === undefined) return null;
    return [f.positions[3 * i], f.positions[3 * i + 1], f.positions[3 * i + 2]];
  }

  private disposeFlash(f: Flash): void {
    this.scene.remove(f.sprite);
    f.sprite.material.dispose();
  }

  private clearFlashes(): void {
    for (const f of this.flashes) this.disposeFlash(f);
    this.flashes.length = 0;
  }

  /** Empties every trail and the points still waiting (the time jumped, or the frame changed). */
  private clearTrails(): void {
    for (const trail of this.trails.values()) trail.clear();
    this.trailFeed.clear();
  }

  private createLabel(info: BodyInfo, group: THREE.Group): Label {
    const text = document.createElement('div');
    text.className = 'body-label';
    text.textContent = info.name;
    text.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onBodyClick?.(info.id, false);
    });
    text.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'touch') this.labelHoverId = info.id;
    });
    text.addEventListener('pointerleave', () => {
      if (this.labelHoverId === info.id) this.labelHoverId = null;
    });
    text.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      this.onBodyClick?.(info.id, true);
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
   * The hovered body (the mouse over a body or its label; not a touch, not while a button is down or while
   * placing), its ring, and the canvas cursor: `zoom-in` over the selected body (a click flies there and
   * locks), `pointer` over another body.
   */
  private updateHover(width: number, height: number): void {
    const p = this.hoverPointer;
    let id: number | null = null;
    if (this.controller.pointerGestures && !this.pointerDown) {
      if (this.labelHoverId !== null && this.index.has(this.labelHoverId)) id = this.labelHoverId;
      else if (p) {
        id = pickBody(this.projected, p.x - this.canvasRect.left, p.y - this.canvasRect.top);
      }
    }
    this.hoverId = id;
    const hit = id === null ? undefined : this.projected.find((q) => q.id === id);
    const ring = this.hoverRingEl;
    if (hit) {
      const { radius, opacity } = hoverRing(hit.radiusPx, Math.min(width, height));
      ring.style.width = ring.style.height = `${(2 * radius).toFixed(1)}px`;
      ring.style.transform = `translate(${(hit.sx - radius).toFixed(1)}px, ${(hit.sy - radius).toFixed(1)}px)`;
      ring.style.opacity = opacity.toFixed(2);
      ring.hidden = opacity === 0;
    } else {
      ring.hidden = true;
    }
    const flyTo = id !== null && id === this.selected && !(id === this.focusId && this.controller.mode === 'locked');
    const cursor = !this.controller.pointerGestures || id === null ? '' : flyTo ? 'zoom-in' : 'pointer';
    if (cursor !== this.cursor) {
      this.canvas.style.cursor = cursor;
      this.cursor = cursor;
    }
  }

  private readonly onHoverMove = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') {
      this.hoverPointer = null;
      return;
    }
    this.pointerDown = e.buttons !== 0;
    this.hoverPointer = { x: e.clientX, y: e.clientY };
  };

  private readonly onHoverDown = (): void => {
    this.pointerDown = true;
  };

  private readonly onHoverUp = (): void => {
    this.pointerDown = false;
  };

  private readonly onHoverLeave = (): void => {
    this.hoverPointer = null;
  };

  /**
   * Declutters the labels of the bodies in front of the camera (larger radius wins, the focused and the
   * hovered body always) and moves each kept label just outside its body's drawn disc. With labels off, only
   * the hovered body's label shows.
   */
  private updateLabels(width: number, height: number): void {
    const projected = this.projected;
    if (!this.labelsOn) {
      for (const l of this.labels.values()) l.object.visible = false;
      const hit = this.hoverId === null ? undefined : projected.find((q) => q.id === this.hoverId);
      const label = hit ? this.labels.get(hit.id) : undefined;
      if (hit && label) this.placeLabel(label, hit, LABEL_MAX_OFFSET * Math.min(width, height));
      return;
    }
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
        priority: p.id === this.focusId || p.id === this.hoverId ? Infinity : (this.infos.get(p.id)?.radius ?? 0),
      });
    }
    const kept = declutter(candidates, LABEL_MIN_DIST_PX, LABEL_BOX_GAP_PX);
    for (const l of this.labels.values()) l.object.visible = false;
    for (const p of projected) {
      const label = this.labels.get(p.id);
      if (!label || !kept.has(p.id)) continue;
      this.placeLabel(label, p, maxOffset);
    }
  }

  /** Shows a label just outside its body's drawn disc. */
  private placeLabel(label: Label, p: Projected, maxOffset: number): void {
    label.object.visible = true;
    const d = labelOffsetPx(p.radiusPx, maxOffset);
    const transform = `translate(${d.toFixed(1)}px, ${(-d).toFixed(1)}px)`;
    if (transform !== label.transform) {
      label.text.style.transform = transform;
      label.transform = transform;
    }
  }

  /** Visible bodies in front of the camera, projected to CSS pixels of a `width` × `height` canvas. */
  private projectBodies(width: number, height: number): Projected[] {
    const fovY = THREE.MathUtils.degToRad(this.camera.fov);
    const out: Projected[] = [];
    const v = new THREE.Vector3();
    for (const [id, { group }] of this.visuals) {
      // A merge ghost is decoration: never picked, hovered or labelled.
      if (!group.visible || this.mergeGhosts.has(id)) continue;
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
    this.clearMerges();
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
    this.trailFeed.clear();
    this.fineId = null;
    this.infos.clear();
    this.pointColors.clear();
    resetPointCloud(this.pointCloud);
  }

  /**
   * Picks in screen space rather than by ray casting: bodies are often only a few pixels across, so each
   * visible body's centre is projected to pixels and the nearest one within reach (its drawn radius, or
   * MIN_PICK_RADIUS_PX for tiny dots) wins.
   */
  private pick(clientX: number, clientY: number, double: boolean): void {
    const rect = this.canvas.getBoundingClientRect();
    const candidates: PickCandidate[] = this.projectBodies(rect.width || 1, rect.height || 1);
    const id = pickBody(candidates, clientX - rect.left, clientY - rect.top);
    if (id !== null) this.onBodyClick?.(id, double);
    else if (!double) this.onEmptyClick?.();
  }

  /** Draws body `id` (the one landed on) with the fine sphere and every other body with the shared one. */
  private useFineSphere(id: number | null): void {
    if (id === this.fineId) return;
    this.setSphere(this.fineId, this.sphere);
    this.setSphere(id, this.fineSphere);
    this.fineId = id;
  }

  private setSphere(id: number | null, geometry: THREE.SphereGeometry): void {
    const group = id === null ? undefined : this.visuals.get(id)?.group;
    group?.traverse((o) => {
      if (o instanceof THREE.Mesh && (o.geometry === this.sphere || o.geometry === this.fineSphere)) o.geometry = geometry;
    });
  }
}

/** A white radial gradient (opaque centre, transparent edge) for the flashes and the impact marker. */
function createGlowTexture(): THREE.Texture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.8)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.2)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

function createDebris(): THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
  const points = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({ color: DEBRIS_COLOR, size: DEBRIS_SIZE_PX, sizeAttenuation: false }),
  );
  points.frustumCulled = false; // its bounding sphere is never recomputed
  points.visible = false;
  return points;
}

/**
 * The point bodies: soft round sprites (the glow texture) with per-point colours, a fixed size in pixels,
 * added together where they overlap, so a dense centre glows.
 */
function createPoints(sprite: THREE.Texture): THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(0), 3));
  const points = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      size: POINT_SIZE_PX, sizeAttenuation: false, vertexColors: true, map: sprite, transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }),
  );
  points.frustumCulled = false; // its bounding sphere is never recomputed
  points.visible = false;
  return points;
}
