import { OBLIQUITY_J2000 } from './orientation';

/** Rotation ICRF (equatorial J2000) → galactic, rows (Hipparcos, ESA 1997, vol. 1 §1.5.3). */
const EQ_TO_GAL = [
  -0.0548755604162, -0.8734370902349, -0.4838350155487,
  0.4941094278756, -0.4448296299600, 0.7469822444972,
  -0.8676661490190, -0.1980763734312, 0.4559837761751,
];

/**
 * Galactic → texture frame of the Milky Way panorama, loaded with flipY = false. The image is galactic:
 * the centre (l = 0, b = 0) in the middle, l growing to the left and, as measured from the Magellanic
 * Clouds and Orion, the south galactic pole at the top. three's `equirectUv` reads u = atan2(z, x),
 * v = asin(y), so the texture direction of (l, b) is (cos b cos l, sin b, −cos b sin l) = (g.x, g.z, −g.y).
 * The image is a mirror view (det −1 with flipY), which is why it is loaded unflipped: then this is a
 * proper rotation and can be undone by `scene.backgroundRotation`.
 */
const GAL_TO_TEX = [1, 0, 0, 0, 0, 1, 0, -1, 0];

function mul3(a: readonly number[], b: readonly number[]): number[] {
  const out = new Array<number>(9);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) out[3 * i + j] = a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j];
  }
  return out;
}

/**
 * Row-major 3×3 rotation R for `scene.backgroundRotation`: the texture-frame direction d appears in the
 * world (ecliptic J2000, z up) at R·d. three samples the background at Rᵀ·w for a world direction w.
 */
export function skyRotation(): number[] {
  const c = Math.cos(OBLIQUITY_J2000), s = Math.sin(OBLIQUITY_J2000);
  const eclToEq = [1, 0, 0, 0, c, -s, 0, s, c];
  const worldToTex = mul3(GAL_TO_TEX, mul3(EQ_TO_GAL, eclToEq));
  const r = worldToTex;
  return [r[0], r[3], r[6], r[1], r[4], r[7], r[2], r[5], r[8]];
}
