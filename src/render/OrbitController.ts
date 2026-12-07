import type { PerspectiveCamera } from 'three';
import { clampElevation, sphericalToCartesian, zoomDistance } from './cameraMath';

const ROTATE_PER_PX = 0.005;
const CLICK_SLOP_PX = 4;

/** Orbits the camera around the world origin (the focused body, thanks to the floating origin). z is up. */
export class OrbitController {
  distance = 1e11;
  azimuth = -Math.PI / 2;
  elevation = 0.4;
  minDistance = 1;
  maxDistance = 1e15;
  private pointerId: number | null = null;
  private lastX = 0;
  private lastY = 0;
  private moved = 0;

  constructor(
    private readonly el: HTMLElement,
    private readonly onClick: (clientX: number, clientY: number) => void,
    /** Called on every wheel zoom, so an animation that drives the distance can hand it back. */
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
    // Primary button only, and one pointer at a time: a second finger or a right/middle click is ignored.
    if (e.button !== 0 || this.pointerId !== null) return;
    this.pointerId = e.pointerId;
    this.el.setPointerCapture(e.pointerId);
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.moved = 0;
  };

  private onMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.moved += Math.abs(dx) + Math.abs(dy);
    this.azimuth -= dx * ROTATE_PER_PX;
    this.elevation = clampElevation(this.elevation + dy * ROTATE_PER_PX);
  };

  private onUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    this.el.releasePointerCapture(e.pointerId);
    if (this.moved < CLICK_SLOP_PX) this.onClick(e.clientX, e.clientY);
  };

  /** The browser took the pointer away (touch turned into a gesture, capture lost): end the drag, no click. */
  private onCancel = (e: PointerEvent): void => {
    if (e.pointerId === this.pointerId) this.pointerId = null;
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.distance = zoomDistance(this.distance, e.deltaY, this.minDistance, this.maxDistance);
    this.onZoom();
  };

  private onContextMenu = (e: Event): void => {
    e.preventDefault();
  };
}
