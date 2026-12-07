import { describe, expect, it, vi } from 'vitest';
import { OrbitController } from './OrbitController';

type Handler = (e: unknown) => void;

/** A stand-in element that records listeners, so pointer events can be fired without a DOM. */
function setup() {
  const handlers = new Map<string, Handler>();
  const captured = new Set<number>();
  const el = {
    addEventListener: (type: string, fn: Handler) => handlers.set(type, fn),
    removeEventListener: (type: string) => handlers.delete(type),
    setPointerCapture: (id: number) => captured.add(id),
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
  return { c, fire, onClick, onZoom };
}

describe('OrbitController pointers', () => {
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
});
