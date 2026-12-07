/** Camera position on a sphere around the origin. z is up (the ecliptic pole). */
export function sphericalToCartesian(distance: number, azimuth: number, elevation: number): [number, number, number] {
  const c = Math.cos(elevation);
  return [distance * c * Math.cos(azimuth), distance * c * Math.sin(azimuth), distance * Math.sin(elevation)];
}

export const MAX_ELEVATION = Math.PI / 2 - 1e-3;

export function clampElevation(elevation: number): number {
  return Math.max(-MAX_ELEVATION, Math.min(MAX_ELEVATION, elevation));
}

/** Interpolates on a log scale, so flying from 1e12 m to 1e7 m feels uniform. */
export function logLerp(a: number, b: number, t: number): number {
  return a * Math.pow(b / a, t);
}

export function smoothstep(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

const ZOOM_PER_WHEEL_UNIT = 0.0015;

export function zoomDistance(distance: number, wheelDeltaY: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, distance * Math.exp(wheelDeltaY * ZOOM_PER_WHEEL_UNIT)));
}

/** World units covered by one screen pixel at `distance` from a perspective camera. */
export function worldPerPixel(distance: number, fovY: number, viewportHeightPx: number): number {
  return (2 * distance * Math.tan(fovY / 2)) / viewportHeightPx;
}

/** The real radius, or the radius that spans `minRadiusPx` pixels, whichever is larger. */
export function displayRadius(
  realRadius: number, distance: number, fovY: number, viewportHeightPx: number, minRadiusPx: number,
): number {
  return Math.max(realRadius, minRadiusPx * worldPerPixel(distance, fovY, viewportHeightPx));
}
