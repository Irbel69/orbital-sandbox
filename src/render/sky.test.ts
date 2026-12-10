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
 * Geometry position (u, row from the top, both 0..1) that `SphereGeometry` maps to the local direction s, with
 * the texture loaded with flipY = true (uv.y = 1 − row). Checked against three's real vertices below.
 */
function sphereGeometryUv(s: V3): [number, number] {
  let u = Math.atan2(s[2], -s[0]) / (2 * Math.PI);
  if (u < 0) u += 1;
  return [u, Math.acos(Math.max(-1, Math.min(1, s[1]))) / Math.PI];
}

/** The sky shader reads the panorama at u = 1 − (geometry u), so that it is not mirrored from inside. */
function sphereImageUv(s: V3): [number, number] {
  const [u, row] = sphereGeometryUv(s);
  return [1 - u, row];
}

/** Sphere-local direction at the image position (u, row from the top): the inverse of `sphereImageUv`. */
function imageDirection(u: number, row: number): V3 {
  const phi = 2 * Math.PI * (1 - u), theta = Math.PI * row;
  return [-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta)];
}

/** Where the sky sphere shows the star at RA/Dec: the image position of the local direction Rᵀ·w. */
function textureUv(raDeg: number, decDeg: number): [number, number] {
  return sphereImageUv(mul(transpose(R), poleToEcliptic(raDeg, decDeg)));
}

describe('sphereGeometryUv (test helper)', () => {
  it("matches three's SphereGeometry vertex UVs", () => {
    const geo = new THREE.SphereGeometry(1, 36, 18);
    const pos = geo.getAttribute('position');
    const uv = geo.getAttribute('uv');
    let checked = 0;
    for (let i = 0; i < pos.count; i++) {
      const s: V3 = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      // Poles and the u = 0/1 seam have no single u.
      if (Math.abs(s[1]) > 0.999 || uv.getX(i) < 1e-9 || uv.getX(i) > 1 - 1e-9) continue;
      const [u, row] = sphereGeometryUv(s);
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

  it('round-trips image positions through imageDirection', () => {
    for (const [u, row] of [[0.1, 0.2], [0.5, 0.5], [0.73, 0.68], [0.95, 0.9]]) near(sphereImageUv(imageDirection(u, row)), [u, row], 1e-12);
  });

  it('shows the galactic centre, Sgr A* (RA 266.405°, Dec −28.936°), 3.2° right of and 1.7° above the middle', () => {
    // The panorama is centred near l = 3.2°, b = −1.7° (PANORAMA_TILT_DEG). 1e-3: the fit's 0.2°.
    near(textureUv(266.40499, -28.93617), [0.5 + 3.17 / 360, 0.5 - 1.73 / 180], 1e-3);
  });

  it('shows the north galactic pole within 2.5° of the top row of the image', () => {
    expect(textureUv(192.85948, 27.12825)[1]).toBeLessThan(2.5 / 180);
  });

  // Brightest pixel of each star in 4k_milky_way_eso.jpg (4096 × 2048), found independently of the fit
  // (a search window around the uncorrected galactic position): the tilt was fitted to these.
  it.each([
    ['Sirius', 101.287, -16.716, 3591, 1129],
    ['Canopus', 95.988, -52.696, 3199, 1302],
    ['α Centauri', 219.902, -60.834, 2588, 1008],
    ['Vega', 279.235, 38.784, 1310, 807],
    ['Capella', 79.172, 45.998, 234, 993],
    ['Rigel', 78.634, -8.202, 3790, 1322],
    ['Betelgeuse', 88.793, 7.407, 3904, 1139],
    ['Antares', 247.352, -26.432, 2174, 829],
    ['Spica', 201.298, -11.161, 2591, 423],
    ['Deneb', 310.358, 45.28, 1125, 1009],
    ['Achernar', 24.429, -57.237, 2850, 1675],
  ])('shows %s where the image has it', (_name, ra, dec, x, y) => {
    const want = imageDirection((x + 0.5) / 4096, (y + 0.5) / 2048);
    const got = mul(transpose(R), poleToEcliptic(ra, dec));
    const angle = Math.acos(Math.min(1, want[0] * got[0] + want[1] * got[1] + want[2] * got[2]));
    // 0.3°: the largest fit residual is 0.22°, and a star's brightest pixel is ±1 px (0.09°).
    expect((angle * 180) / Math.PI).toBeLessThan(0.3);
  });

  // Extended objects, centred by eye on 4× crops of the 4k image: the LMC's bar (l ≈ 280.5°, b ≈ −32.9°),
  // the Orion Nebula (l ≈ 209°, b ≈ −19.4°) and the Andromeda galaxy's core.
  it.each([
    ['Large Magellanic Cloud', 80.894, -69.756, 2978 / 4096, 1383 / 2048],
    ['Orion Nebula', 83.822, -5.391, 3795 / 4096, 1256 / 2048],
    ['Andromeda galaxy', 10.685, 41.269, 710 / 4096, 1290 / 2048],
  ])('shows the %s where the image has it', (_name, ra, dec, u, v) => {
    // 0.004 of the image (16 px, under 1.5°): the objects are blobs several pixels wide.
    near(textureUv(ra, dec), [u, v], 0.004);
  });
});
