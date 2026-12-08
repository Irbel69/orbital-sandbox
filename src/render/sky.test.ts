import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { poleToEcliptic } from './orientation';
import { skyRotation } from './sky';

type V3 = [number, number, number];
const R = skyRotation();
const mul = (m: readonly number[], v: V3): V3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
const transpose = (m: readonly number[]) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

/**
 * Image position (u, row from the top, both 0..1) that `SphereGeometry` maps to the local direction s, with
 * the texture loaded with flipY = true (uv.y = 1 − row). Checked against three's real vertices below.
 */
function sphereImageUv(s: V3): [number, number] {
  let u = Math.atan2(s[2], -s[0]) / (2 * Math.PI);
  if (u < 0) u += 1;
  return [u, Math.acos(Math.max(-1, Math.min(1, s[1]))) / Math.PI];
}

/** Where the sky sphere shows the star at RA/Dec: the image position of the local direction Rᵀ·w. */
function textureUv(raDeg: number, decDeg: number): [number, number] {
  return sphereImageUv(mul(transpose(R), poleToEcliptic(raDeg, decDeg)));
}

describe('sphereImageUv (test helper)', () => {
  it("matches three's SphereGeometry vertex UVs", () => {
    const geo = new THREE.SphereGeometry(1, 36, 18);
    const pos = geo.getAttribute('position');
    const uv = geo.getAttribute('uv');
    let checked = 0;
    for (let i = 0; i < pos.count; i++) {
      const s: V3 = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      // Poles and the u = 0/1 seam have no single u.
      if (Math.abs(s[1]) > 0.999 || uv.getX(i) < 1e-9 || uv.getX(i) > 1 - 1e-9) continue;
      const [u, row] = sphereImageUv(s);
      // 1e-6: float32 vertex positions.
      expect(Math.abs(u - uv.getX(i))).toBeLessThan(1e-6);
      expect(Math.abs(row - (1 - uv.getY(i)))).toBeLessThan(1e-6);
      checked++;
    }
    expect(checked).toBeGreaterThan(500);
  });
});

const near = (a: [number, number], b: [number, number], eps: number) => {
  expect(Math.abs(a[0] - b[0])).toBeLessThan(eps);
  expect(Math.abs(a[1] - b[1])).toBeLessThan(eps);
};

describe('skyRotation', () => {
  it('is a proper rotation (orthonormal, det +1)', () => {
    const rt = transpose(R);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const dot = rt[3 * i] * rt[3 * j] + rt[3 * i + 1] * rt[3 * j + 1] + rt[3 * i + 2] * rt[3 * j + 2];
        expect(dot).toBeCloseTo(i === j ? 1 : 0, 12);
      }
    }
    const det = R[0] * (R[4] * R[8] - R[5] * R[7]) - R[1] * (R[3] * R[8] - R[5] * R[6]) + R[2] * (R[3] * R[7] - R[4] * R[6]);
    expect(det).toBeCloseTo(1, 12);
  });

  it('shows the galactic centre, Sgr A* (RA 266.405°, Dec −28.936°), in the middle of the image', () => {
    // 1e-4: the galactic matrix is defined to ~1e-10, the catalogue position to ~1e-5 rad.
    near(textureUv(266.40499, -28.93617), [0.5, 0.5], 1e-4);
  });

  it('shows the north galactic pole on the bottom row of the image', () => {
    expect(textureUv(192.85948, 27.12825)[1]).toBeGreaterThan(1 - 1e-4);
  });

  // Pixel positions measured in 2k_stars_milky_way.jpg (2048 × 1024), and the same in the 8k original
  // that 4k_stars_milky_way.jpg is resized from: the Large Magellanic Cloud at about (1476, 322) and the
  // Orion Nebula region at about (1880, 402). Galactic longitude grows to the left and the south galactic
  // pole is at the top of the image.
  it.each([
    ['Large Magellanic Cloud', 80.894, -69.756, 1476 / 2048, 322 / 1024],
    ['Orion Nebula', 83.822, -5.391, 1880 / 2048, 402 / 1024],
  ])('shows the %s where the image has it', (_name, ra, dec, u, v) => {
    // 0.01 of the image: the features are blobs several pixels wide, measured by eye.
    near(textureUv(ra, dec), [u, v], 0.01);
  });
});
