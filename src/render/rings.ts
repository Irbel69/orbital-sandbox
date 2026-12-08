/**
 * Texture coordinates for a flat ring whose texture is a radial strip: u runs from the inner edge (0) to the
 * outer edge (1), v samples the middle of the strip. `positions` holds x, y, z per vertex, in the ring plane
 * (z = 0), as `THREE.RingGeometry` builds them. Its own UVs are planar, which would smear a strip texture.
 */
export function ringRadialUvs(positions: ArrayLike<number>, inner: number, outer: number): Float32Array {
  const n = Math.floor(positions.length / 3);
  const uv = new Float32Array(2 * n);
  const span = outer - inner;
  for (let i = 0; i < n; i++) {
    const r = Math.hypot(positions[3 * i], positions[3 * i + 1]);
    uv[2 * i] = Math.min(1, Math.max(0, (r - inner) / span));
    uv[2 * i + 1] = 0.5;
  }
  return uv;
}
