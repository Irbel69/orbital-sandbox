import type { PerspectiveCamera } from 'three';
import { clampElevation, pinchDistance, sphericalToCartesian, zoomDistance } from './cameraMath';

const ROTATE_PER_PX = 0.005;
const CLICK_SLOP_PX = 4;

/** Orbits the camera around the world origin (the focused body, thanks to the floating origin). z is up. */
export class OrbitController {
  distance = 1e11;
  azimuth = -Math.PI / 2;
  elevation = 0.4;
  minDistance = 1;
  maxDistance = 1e15;
  /** Pointers down on the element (at most two), by id: their latest client position. */
  private readonly pointers = new Map<number, { x: number; y: number }>();
  /** The pointer that rotates; null while pinching or when none is down. */
  private dragId: number | null = null;
  private lastX = 0;
  private lastY = 0;
  private moved = 0;
  /** Set while two pointers are down: the spread and distance when the pinch began. */
  private pinch: { spread: number; distance: number } | null = null;
  private gestures = true;

  constructor(
    private readonly el: HTMLElement,
    private readonly onClick: (clientX: number, clientY: number) => void,
    /** Called on every wheel or pinch zoom, so an animation that drives the distance can hand it back. */
    private readonly onZoom: () => void = () => {},
  ) {
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointercancel', this.onCancel);
    el.addEventListener('lostpointercapture', this.onCancel);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    el.addEventListener('contextmenu', this.onContextMenu);
  }

  /**
   * Rotation, pinch and click (focus) by pointer; on by default. Off while the pointer places a body:
   * turning it off forgets the pointers that are down (no rotation, no click). The wheel always zooms.
   */
  set pointerGestures(on: boolean) {
    this.gestures = on;
    if (!on) {
      this.pointers.clear();
      this.dragId = null;
      this.pinch = null;
    }
  }

  get pointerGestures(): boolean {
    return this.gestures;
  }

  applyTo(camera: PerspectiveCamera): void {
    const [x, y, z] = sphericalToCartesian(this.distance, this.azimuth, this.elevation);
    camera.position.set(x, y, z);
    camera.lookAt(0, 0, 0);
  }

  dispose(): void {
    this.el.removeEventListener('pointerdown', this.onDown);
    this.el.removeEventListener('pointermove', this.onMove);
    this.el.removeEventListener('pointerup', this.onUp);
    this.el.removeEventListener('pointercancel', this.onCancel);
    this.el.removeEventListener('lostpointercapture', this.onCancel);
    this.el.removeEventListener('wheel', this.onWheel);
    this.el.removeEventListener('contextmenu', this.onContextMenu);
  }

  private onDown = (e: PointerEvent): void => {
    // Primary button (every touch is one) and at most two pointers: one rotates, two pinch to zoom.
    if (!this.gestures || e.button !== 0 || this.pointers.size >= 2 || this.pointers.has(e.pointerId)) return;
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      return; // the pointer is no longer active (NotFoundError): never track one without capture
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 1) {
      this.startDrag(e.pointerId, e.clientX, e.clientY);
      this.moved = 0;
    } else {
      // A second finger: the gesture is a pinch now, and never a click.
      this.dragId = null;
      this.pinch = { spread: this.spread(), distance: this.distance };
    }
  };

  private onMove = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pinch) {
      if (this.pinch.spread === 0) {
        // Both fingers started on one spot: the first spread becomes the reference, with no zoom.
        this.pinch = { spread: this.spread(), distance: this.distance };
        return;
      }
      this.distance = pinchDistance(this.pinch.distance, this.pinch.spread, this.spread(), this.minDistance, this.maxDistance);
      this.onZoom();
      return;
    }
    if (e.pointerId !== this.dragId) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.moved += Math.abs(dx) + Math.abs(dy);
    this.azimuth -= dx * ROTATE_PER_PX;
    this.elevation = clampElevation(this.elevation + dy * ROTATE_PER_PX);
  };

  private onUp = (e: PointerEvent): void => {
    if (!this.pointers.has(e.pointerId)) return;
    const click = this.pointers.size === 1 && this.pinch === null && this.moved < CLICK_SLOP_PX;
    this.release(e.pointerId);
    if (this.el.hasPointerCapture(e.pointerId)) this.el.releasePointerCapture(e.pointerId);
    if (click) this.onClick(e.clientX, e.clientY);
  };

  /** The browser took the pointer away (touch turned into a gesture, capture lost): end it, no click. */
  private onCancel = (e: PointerEvent): void => {
    if (this.pointers.has(e.pointerId)) this.release(e.pointerId);
  };

  /** Forgets a pointer. Lifting one finger of a pinch hands the rotation to the other, without a click. */
  private release(id: number): void {
    this.pointers.delete(id);
    if (this.dragId === id) this.dragId = null;
    if (this.pinch && this.pointers.size === 1) {
      this.pinch = null;
      const [[rest, p]] = this.pointers;
      this.startDrag(rest, p.x, p.y);
      this.moved = Infinity;
    }
  }

  private startDrag(id: number, x: number, y: number): void {
    this.dragId = id;
    this.lastX = x;
    this.lastY = y;
  }

  /** Distance in px between the two pointers. */
  private spread(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.distance = zoomDistance(this.distance, e.deltaY, this.minDistance, this.maxDistance);
    this.onZoom();
  };

  private onContextMenu = (e: Event): void => {
    e.preventDefault();
  };
}
