import { OBLIQUITY_J2000 } from './orientation';

/** Rotation ICRF (equatorial J2000) → galactic, rows (Hipparcos, ESA 1997, vol. 1 §1.5.3). */
const EQ_TO_GAL = [
  -0.0548755604162, -0.8734370902349, -0.4838350155487,
  0.4941094278756, -0.4448296299600, 0.7469822444972,
  -0.8676661490190, -0.1980763734312, 0.4559837761751,
];

/**
 * How far the panorama (ESO/S. Brunier, eso0932a) is from an exact galactic grid: the rotation vector, in
 * degrees about the galactic x (centre), y (l = 90°) and z (north pole) axes, that takes a true galactic
 * direction to where the image shows it. Fitted to 17 bright stars (Sirius, Canopus, α Cen, Vega, Rigel,
 * Betelgeuse, Antares, Deneb, …) found in the 4k file: 3.8° in all, mostly −3.2° in longitude (the image
 * centre is at l ≈ 3.2°, b ≈ −1.7°); every star is within 0.22° of the fit (2.5 px of the 4k image).
 */
const PANORAMA_TILT_DEG = [-1.096, -1.702, -3.187] as const;

/** Row-major rotation matrix of a rotation vector (radians), by Rodrigues' formula. */
function rotationFromVector(w: readonly number[]): number[] {
  const angle = Math.hypot(w[0], w[1], w[2]);
  const [x, y, z] = [w[0] / angle, w[1] / angle, w[2] / angle];
  const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
  return [
    t * x * x + c, t * x * y - s * z, t * x * z + s * y,
    t * x * y + s * z, t * y * y + c, t * y * z - s * x,
    t * x * z - s * y, t * y * z + s * x, t * z * z + c,
  ];
}

/**
 * The panorama's own galactic frame → local frame of the sky sphere (three's `SphereGeometry`, texture
 * loaded with the default flipY = true). The panorama has the north galactic pole at the top, the centre
 * (l = 0, b = 0) in the middle and l growing to the left, as the sky looks from inside. Seen from inside the
 * sphere that would be mirrored, so the sky shader reads the image at u = 1 − (geometry u).
 * `SphereGeometry` puts geometry u at azimuth φ = 2πu, θ = π·(row from the top), at
 * (−cos φ sin θ, cos θ, sin φ sin θ); with geometry u = 0.5 + l/2π and θ = π/2 − b that is
 * (cos b cos l, sin b, −cos b sin l) = (g.x, g.z, −g.y). A proper rotation, so the sky is not mirrored.
 */
const PANORAMA_TO_SPHERE = [1, 0, 0, 0, 0, 1, 0, -1, 0];

function mul3(a: readonly number[], b: readonly number[]): number[] {
  const out = new Array<number>(9);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) out[3 * i + j] = a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j];
  }
  return out;
}

/** True galactic → sphere-local. */
const GAL_TO_SPHERE = mul3(PANORAMA_TO_SPHERE, rotationFromVector(PANORAMA_TILT_DEG.map((d) => (d * Math.PI) / 180)));

/**
 * Row-major 3×3 rotation R of the sky sphere mesh: the sphere-local direction s appears in the world
 * (ecliptic J2000, z up) at R·s.
 */
export function skyRotation(): number[] {
  const c = Math.cos(OBLIQUITY_J2000), s = Math.sin(OBLIQUITY_J2000);
  const eclToEq = [1, 0, 0, 0, c, -s, 0, s, c];
  const r = mul3(GAL_TO_SPHERE, mul3(EQ_TO_GAL, eclToEq)); // world → sphere-local
  return [r[0], r[3], r[6], r[1], r[4], r[7], r[2], r[5], r[8]];
}
