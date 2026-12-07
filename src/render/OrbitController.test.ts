import { describe, expect, it, vi } from 'vitest';
import { OrbitController } from './OrbitController';

type Handler = (e: unknown) => void;

/** A stand-in element that records listeners, so pointer events can be fired without a DOM. */
function setup(captureFails: (id: number) => boolean = () => false) {
  const handlers = new Map<string, Handler>();
  const captured = new Set<number>();
  const el = {
    addEventListener: (type: string, fn: Handler) => handlers.set(type, fn),
    removeEventListener: (type: string) => handlers.delete(type),
    setPointerCapture: (id: number) => {
      // Like the DOM's NotFoundError for a pointer that is no longer active.
      if (captureFails(id)) throw new Error('NotFoundError');
      captured.add(id);
    },
    releasePointerCapture: (id: number) => captured.delete(id),
    hasPointerCapture: (id: number) => captured.has(id),
  };
  const onClick = vi.fn();
  const onZoom = vi.fn();
  const c = new OrbitController(el as unknown as HTMLElement, onClick, onZoom);
  c.distance = 1000;
  c.minDistance = 1;
  c.maxDistance = 1e6;
  const fire = (type: string, pointerId: number, x: number, y = 0) =>
    handlers.get(type)?.({ pointerId, clientX: x, clientY: y, button: 0, preventDefault: () => {} });
  const wheel = (deltaY: number) => handlers.get('wheel')?.({ deltaY, preventDefault: () => {} });
  return { c, fire, onClick, onZoom, wheel };
}

describe('OrbitController pointers', () => {
  it('with pointer gestures off (placing a body), neither rotates nor clicks, but the wheel still zooms', () => {
    const { c, fire, onClick, onZoom, wheel } = setup();
    c.pointerGestures = false;
    const az = c.azimuth;
    fire('pointerdown', 1, 10);
    fire('pointermove', 1, 80);
    fire('pointerup', 1, 80);
    fire('pointerdown', 1, 10);
    fire('pointerup', 1, 10);
    expect(c.azimuth).toBe(az);
    expect(onClick).not.toHaveBeenCalled();
    wheel(100);
    expect(onZoom).toHaveBeenCalledTimes(1);
    expect(c.distance).toBeGreaterThan(1000);
    // Back on: a tap is a click again.
    c.pointerGestures = true;
    fire('pointerdown', 1, 10);
    fire('pointerup', 1, 10);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('turning pointer gestures off mid-drag ends the drag', () => {
    const { c, fire, onClick } = setup();
    fire('pointerdown', 1, 10);
    c.pointerGestures = false;
    const az = c.azimuth;
    fire('pointermove', 1, 80);
    fire('pointerup', 1, 80);
    expect(c.azimuth).toBe(az);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('a tap is a click; a drag rotates and is not', () => {
    const { c, fire, onClick } = setup();
    fire('pointerdown', 1, 10);
    fire('pointerup', 1, 11);
    expect(onClick).toHaveBeenCalledTimes(1);
    const az = c.azimuth;
    fire('pointerdown', 1, 10);
    fire('pointermove', 1, 60);
    fire('pointerup', 1, 60);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(c.azimuth).not.toBe(az);
  });

  it('two pointers pinch: doubling the spread halves the distance, without rotating', () => {
    const { c, fire, onZoom } = setup();
    const az = c.azimuth;
    fire('pointerdown', 1, 100);
    fire('pointerdown', 2, 200);
    fire('pointermove', 2, 300); // spread 100 → 200
    expect(c.distance).toBe(500);
    expect(onZoom).toHaveBeenCalled();
    expect(c.azimuth).toBe(az);
  });

  it('lifting one finger of a pinch hands rotation to the other, and no click follows', () => {
    const { c, fire, onClick } = setup();
    fire('pointerdown', 1, 100);
    fire('pointerdown', 2, 200);
    fire('pointerup', 2, 200);
    const az = c.azimuth;
    fire('pointermove', 1, 150);
    expect(c.azimuth).not.toBe(az);
    fire('pointerup', 1, 150);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('ignores a third pointer, and a cancelled pointer ends its part of the gesture', () => {
    const { c, fire, onClick } = setup();
    fire('pointerdown', 1, 100);
    fire('pointerdown', 2, 200);
    fire('pointerdown', 3, 900);
    fire('pointermove', 3, 2000);
    expect(c.distance).toBe(1000);
    fire('pointercancel', 2, 200);
    fire('pointercancel', 1, 100);
    fire('pointerdown', 4, 50);
    fire('pointerup', 4, 50);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('a pinch that starts with both fingers on one spot re-bases once they move apart', () => {
    const { c, fire } = setup();
    fire('pointerdown', 1, 100);
    fire('pointerdown', 2, 100); // spread 0
    fire('pointermove', 2, 150); // spread 50: the new start, no zoom yet
    expect(c.distance).toBe(1000);
    fire('pointermove', 2, 200); // spread 100: doubled
    expect(c.distance).toBe(500);
  });

  it('skips a pointer whose capture fails', () => {
    const { c, fire, onClick } = setup((id) => id === 2);
    fire('pointerdown', 1, 100);
    fire('pointerdown', 2, 200); // not tracked: no pinch
    fire('pointermove', 2, 400);
    expect(c.distance).toBe(1000);
    fire('pointerup', 1, 100);
    expect(onClick).toHaveBeenCalledTimes(1); // still a plain tap
    expect(() => fire('pointerdown', 2, 10)).not.toThrow();
  });
});
