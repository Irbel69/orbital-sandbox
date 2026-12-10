import * as THREE from 'three';
import type { BodyInfo } from '../sim/protocol';
import type { OrbitInfo } from '../sim/orbits';
import {
  ORBIT_ALPHA, ORBIT_POINTS, gridStep, habitableZone, hasHabitableZone, luminosity, orbitAlpha, orbitChange,
  orbitPoints, smoothChange, trueAnomalyOf,
} from './overlays';
import type { OrbitShape } from '../sim/orbits';

type Vec3 = [number, number, number];

/** O: every orbit, only the selected body's, or none. */
export type OrbitsMode = 'all' | 'selected' | 'off';

/** Rings of the grid, and its spokes (lines from the centre). */
const GRID_RINGS = 10;
const GRID_SPOKES = 12;
const GRID_SEGMENTS = 128;
const GRID_COLOR = [0.45, 0.6, 0.85] as const;
const GRID_ALPHA = 0.25;
const HZ_COLOR = 0x2fbf55;
const HZ_OPACITY = 0.05;

/** What the overlays need from the scene each frame. */
export interface OverlayFrame {
  /** World position (m) of a body in this frame, or null if it is not in it. */
  position(id: number): Vec3 | null;
  infos: ReadonlyMap<number, BodyInfo>;
  /** Ids of the bodies in this frame. */
  ids: Iterable<number>;
  origin: Vec3;
  camera: THREE.Vector3;
  /** The body the grid is centred on (the locked one), or null. */
  centerId: number | null;
}

interface OrbitLine {
  line: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  parentId: number;
  shape: OrbitShape;
  /** True anomaly of the first point (NaN: rebuild). */
  phase: number;
  /** Smoothed change per update (`smoothChange`); null before the second update. */
  change: number | null;
}

/** An ellipse is resampled once its body is this far (rad) from the first point. */
const RESAMPLE_RAD = (0.25 * 2 * Math.PI) / ORBIT_POINTS;

/**
 * The G, H and O overlays: a polar grid on the plane parallel to the ecliptic through the locked body
 * (rings every `gridStep`, fading outwards), a habitable-zone annulus in the ecliptic plane around every
 * star, and the osculating orbit of every body around its parent (from the worker's `orbits` messages).
 */
export class Overlays {
  readonly root = new THREE.Group();
  showGrid = false;
  showHabitable = false;
  showOrbits: OrbitsMode = 'off';
  /** The selected body, for the 'selected' orbits mode. */
  selectedId: number | null = null;
  private readonly grid: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private readonly hzGeometry = new THREE.RingGeometry(0.95, 1.67, 128);
  private readonly hzMaterial = new THREE.MeshBasicMaterial({
    color: HZ_COLOR, transparent: true, opacity: HZ_OPACITY, side: THREE.DoubleSide, depthWrite: false,
  });
  private readonly zones = new Map<number, THREE.Mesh>();
  private readonly orbits = new Map<number, OrbitLine>();
  private readonly masses = new Map<number, number>();

  constructor() {
    this.grid = createGrid();
    this.root.add(this.grid);
  }

  /** The latest `orbits` message: masses for the habitable zones, and the orbit paths. */
  setOrbits(list: readonly OrbitInfo[], infos: ReadonlyMap<number, BodyInfo>): void {
    this.masses.clear();
    const seen = new Set<number>();
    for (const o of list) {
      this.masses.set(o.id, o.mass);
      const info = infos.get(o.id);
      if (!o.orbit || o.parentId === null || !info || info.point) continue;
      seen.add(o.id);
      let entry = this.orbits.get(o.id);
      if (!entry) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * (ORBIT_POINTS + 1)), 3));
        const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({
          color: info.color, transparent: true, opacity: ORBIT_ALPHA, depthWrite: false,
        }));
        line.frustumCulled = false;
        line.visible = false;
        this.root.add(line);
        entry = { line, parentId: o.parentId, shape: o.orbit, phase: NaN, change: null };
        this.orbits.set(o.id, entry);
      } else {
        // An orbit that changes every update (a chaotic system) fades instead of flickering; a new parent
        // counts as a full change.
        const change = entry.parentId === o.parentId ? orbitChange(entry.shape, o.orbit) : 1;
        entry.change = smoothChange(entry.change, change);
        entry.line.material.opacity = orbitAlpha(entry.change);
      }
      entry.parentId = o.parentId;
      entry.shape = o.orbit;
      entry.phase = NaN;
    }
    for (const [id, entry] of this.orbits) if (!seen.has(id)) this.removeOrbit(id, entry);
  }

  /** Forget everything (a new scenario). */
  clear(): void {
    for (const [id, entry] of this.orbits) this.removeOrbit(id, entry);
    for (const zone of this.zones.values()) this.root.remove(zone);
    this.zones.clear();
    this.masses.clear();
  }

  update(f: OverlayFrame): void {
    this.updateGrid(f);
    this.updateZones(f);
    for (const entry of this.orbits.entries()) this.updateOrbit(entry[0], entry[1], f);
  }

  dispose(): void {
    this.clear();
    this.grid.geometry.dispose();
    this.grid.material.dispose();
    this.hzGeometry.dispose();
    this.hzMaterial.dispose();
  }

  private updateGrid(f: OverlayFrame): void {
    const c = this.showGrid && f.centerId !== null ? f.position(f.centerId) : null;
    this.grid.visible = c !== null;
    if (!c) return;
    this.grid.position.set(c[0] - f.origin[0], c[1] - f.origin[1], c[2] - f.origin[2]);
    this.grid.scale.setScalar(gridStep(this.grid.position.distanceTo(f.camera)));
  }

  private updateZones(f: OverlayFrame): void {
    const live = new Set<number>();
    if (this.showHabitable) {
      for (const id of f.ids) {
        const mass = this.masses.get(id);
        if (!f.infos.get(id)?.star || mass === undefined || !hasHabitableZone(mass)) continue;
        const p = f.position(id);
        if (!p) continue;
        live.add(id);
        let zone = this.zones.get(id);
        if (!zone) {
          zone = new THREE.Mesh(this.hzGeometry, this.hzMaterial);
          zone.frustumCulled = false;
          this.root.add(zone);
          this.zones.set(id, zone);
        }
        // The ring's radii are 0.95 and 1.67: scaled by AU·√L it spans the zone.
        zone.scale.setScalar(habitableZone(luminosity(mass)).inner / 0.95);
        zone.position.set(p[0] - f.origin[0], p[1] - f.origin[1], p[2] - f.origin[2]);
      }
    }
    for (const [id, zone] of this.zones) {
      if (live.has(id)) continue;
      this.root.remove(zone);
      this.zones.delete(id);
    }
  }

  /** Places an orbit at its parent, resampling an ellipse so that a point sits on the body. */
  private updateOrbit(id: number, entry: OrbitLine, f: OverlayFrame): void {
    const shown = this.showOrbits === 'all' || (this.showOrbits === 'selected' && id === this.selectedId);
    const body = shown ? f.position(id) : null;
    const parent = body ? f.position(entry.parentId) : null;
    const { line } = entry;
    line.visible = parent !== null;
    if (!body || !parent) return;
    line.position.set(parent[0] - f.origin[0], parent[1] - f.origin[1], parent[2] - f.origin[2]);
    const closed = entry.shape.e < 1;
    const nu = closed ? trueAnomalyOf(entry.shape, [body[0] - parent[0], body[1] - parent[1], body[2] - parent[2]]) : 0;
    const d = Math.abs(Math.atan2(Math.sin(nu - entry.phase), Math.cos(nu - entry.phase)));
    if (!Number.isNaN(entry.phase) && !(d > RESAMPLE_RAD)) return;
    const attr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
    line.geometry.setDrawRange(0, orbitPoints(entry.shape, attr.array as Float32Array, nu));
    attr.needsUpdate = true;
    entry.phase = nu;
  }

  private removeOrbit(id: number, entry: OrbitLine): void {
    this.root.remove(entry.line);
    entry.line.geometry.dispose();
    entry.line.material.dispose();
    this.orbits.delete(id);
  }
}

/** Unit grid (ring spacing 1) in the xy plane: rings fade outwards, spokes fade along their length. */
function createGrid(): THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial> {
  const pos: number[] = [];
  const col: number[] = [];
  const [r, g, b] = GRID_COLOR;
  const push = (x: number, y: number, a: number) => {
    pos.push(x, y, 0);
    col.push(r, g, b, a);
  };
  for (let k = 1; k <= GRID_RINGS; k++) {
    const a = GRID_ALPHA * (1 - (k - 1) / GRID_RINGS);
    for (let s = 0; s < GRID_SEGMENTS; s++) {
      const t0 = (2 * Math.PI * s) / GRID_SEGMENTS, t1 = (2 * Math.PI * (s + 1)) / GRID_SEGMENTS;
      push(k * Math.cos(t0), k * Math.sin(t0), a);
      push(k * Math.cos(t1), k * Math.sin(t1), a);
    }
  }
  for (let s = 0; s < GRID_SPOKES; s++) {
    const t = (2 * Math.PI * s) / GRID_SPOKES;
    push(0, 0, GRID_ALPHA);
    push(GRID_RINGS * Math.cos(t), GRID_RINGS * Math.sin(t), 0);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  const grid = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false,
  }));
  grid.frustumCulled = false;
  grid.visible = false;
  return grid;
}
