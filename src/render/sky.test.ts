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
 * Where the sky texture shows the star at RA/Dec: three's `equirectUv` of the texture-frame direction
 * Rᵀ·w, with v counted from the top row of the image (the texture is loaded with flipY = false).
 */
function textureUv(raDeg: number, decDeg: number): [number, number] {
  const d = mul(transpose(R), poleToEcliptic(raDeg, decDeg));
  return [Math.atan2(d[2], d[0]) / (2 * Math.PI) + 0.5, Math.asin(d[1]) / Math.PI + 0.5];
}

const expectClose = (a: V3, b: V3, eps: number) => a.forEach((x, i) => expect(Math.abs(x - b[i])).toBeLessThan(eps));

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

  it('puts the texture centre (l = 0, b = 0) on the galactic centre, Sgr A* (RA 266.405°, Dec −28.936°)', () => {
    // 1e-4 rad: the galactic matrix is defined to ~1e-10, the catalogue position to ~1e-5 rad.
    expectClose(mul(R, [1, 0, 0]), poleToEcliptic(266.40499, -28.93617), 1e-4);
  });

  it('puts the texture +Y (b = +90°, the bottom row of the image) on the north galactic pole', () => {
    expectClose(mul(R, [0, 1, 0]), poleToEcliptic(192.85948, 27.12825), 1e-4);
  });

  // Pixel positions measured in 2k_stars_milky_way.jpg (2048 × 1024), and the same in the 8k file:
  // the Large Magellanic Cloud at about (1476, 322) and the Orion Nebula region at about (1880, 402).
  // Galactic longitude grows to the left and the south galactic pole is at the top of the image.
  it.each([
    ['Large Magellanic Cloud', 80.894, -69.756, 1476 / 2048, 322 / 1024],
    ['Orion Nebula', 83.822, -5.391, 1880 / 2048, 402 / 1024],
  ])('shows the %s where the texture has it', (_name, ra, dec, u, v) => {
    const [tu, tv] = textureUv(ra, dec);
    // 0.01 of the image: the features are blobs several pixels wide, measured by eye.
    expect(Math.abs(tu - u)).toBeLessThan(0.01);
    expect(Math.abs(tv - v)).toBeLessThan(0.01);
  });
});
