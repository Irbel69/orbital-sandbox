import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Low-poly spacecraft models built from three.js primitives, in metres at their real proportions.
 *
 * Each model is a list of parts (a primitive, a colour and a finish), merged per finish into at most three
 * geometries (one draw call each) with the colours in a vertex attribute. A model is built once and shared:
 * every body of that kind draws the same geometries and materials. The geometry is centred on its bounding
 * box and scaled to radius 1, like the unit sphere of a planet, so the body's group scale (its displayed
 * radius) sizes it; `buildSpacecraft` keeps the size in metres, which the catalog radius must match.
 *
 * Canonical attitude frame: the 'sun' models have their sun-facing axis on +Z and their reference "up" on +Y;
 * `sunAttitude` turns +Z to the star and +Y as close as it can to ecliptic north.
 */

export const SPACECRAFT_MODELS = ['iss', 'roadster', 'jwst', 'voyager', 'tool-bag'] as const;
export type SpacecraftModelId = (typeof SPACECRAFT_MODELS)[number];

/** Surface finishes: one material (and draw call) each. */
export const FINISHES = ['matte', 'satin', 'metal'] as const;
export type Finish = (typeof FINISHES)[number];

/** How a model is turned: towards the star, or a slow tumble. */
export type Attitude = 'sun' | 'tumble';

interface Part {
  geometry: THREE.BufferGeometry;
  color: string;
  finish: Finish;
}

type V3 = readonly [number, number, number];

/** Collects parts in the model's natural frame (whatever is easiest to build it in). */
class Kit {
  readonly parts: Part[] = [];

  add(geometry: THREE.BufferGeometry, color: string, finish: Finish, matrix?: THREE.Matrix4): this {
    if (matrix) geometry.applyMatrix4(matrix);
    this.parts.push({ geometry, color, finish });
    return this;
  }

  /** A box of size [x, y, z] centred at `at`, optionally rotated (Euler XYZ, radians) about its centre. */
  box(size: V3, at: V3, color: string, finish: Finish, rot: V3 = [0, 0, 0]): this {
    return this.add(new THREE.BoxGeometry(...size), color, finish, place(at, rot));
  }

  /** A cylinder (or cone) from `a` to `b`. */
  rod(a: V3, b: V3, radius: number, segments: number, color: string, finish: Finish, radiusAtB = radius): this {
    const A = new THREE.Vector3(...a);
    const B = new THREE.Vector3(...b);
    const length = A.distanceTo(B);
    // CylinderGeometry runs along +Y, radiusTop at +Y: put +Y on a → b.
    const g = new THREE.CylinderGeometry(radiusAtB, radius, length, segments);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    const m = new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
    return this.add(g, color, finish, m);
  }
}

function place(at: V3, rot: V3 = [0, 0, 0]): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...at),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
    new THREE.Vector3(1, 1, 1),
  );
}

interface ModelDef {
  parts: Part[];
  attitude: Attitude;
  /** Natural-frame axes: the one turned to the star, and a perpendicular one kept towards ecliptic north. */
  sunAxis?: V3;
  upAxis?: V3;
}

// --- ISS ---------------------------------------------------------------------------------------------------
// Natural frame: the integrated truss along X (109 m), the pressurised modules along Y under it (nadir −Z),
// the solar-array wings in the XY plane facing +Z (the sun), the main radiators hanging towards −Z.
function iss(): ModelDef {
  const k = new Kit();
  const TRUSS = '#8f8d86';
  const ARRAY = '#b5722c';
  const MAST = '#d6cfbd';
  const MODULE = '#e9e5da';
  const RADIATOR = '#f4f3ef';
  k.box([109, 2.6, 2.6], [0, 0, 0], TRUSS, 'metal');
  // Four pairs of wings (P4, P6, S4, S6), each wing two blankets of 4.6 × 33 m beside a mast, split in two.
  for (const cx of [-47.5, -32, 32, 47.5]) {
    k.box([3.2, 3.2, 3.2], [cx, 0, 0], TRUSS, 'metal');
    for (const s of [1, -1]) {
      k.rod([cx, s * 1.6, 0], [cx, s * 36, 0], 0.22, 4, MAST, 'matte');
      for (const dx of [-2.65, 2.65]) {
        k.box([4.6, 16.2, 0.08], [cx + dx, s * 11.2, 0], ARRAY, 'satin');
        k.box([4.6, 16.2, 0.08], [cx + dx, s * 27.7, 0], ARRAY, 'satin');
      }
    }
    // The photovoltaic radiator of each pair.
    k.box([0.15, 3.2, 12], [cx + Math.sign(cx) * 2.3, 0, -7.6], RADIATOR, 'matte');
  }
  // Main heat-rejection radiators (S1/P1): three panels a side, hanging nadir.
  for (const s of [1, -1]) {
    for (let i = 0; i < 3; i++) k.box([3.4, 0.15, 20], [s * (10 + 4.2 * i), 0, -12], RADIATOR, 'matte');
  }
  // Pressurised modules along Y, under the truss (Z1/S0 between).
  const z = -4.2;
  k.box([2.4, 2.4, 2.4], [0, 0, -2], TRUSS, 'metal');
  const along = (y0: number, y1: number, r: number, color = MODULE) => k.rod([0, y0, z], [0, y1, z], r, 16, color, 'matte');
  along(-4, 4.5, 2.15); // Destiny
  along(4.5, 11.5, 2.2); // Harmony
  along(11.5, 13.5, 1.0); // PMA-2
  along(-9, -4, 2.2); // Unity
  along(-21.6, -9, 2.05); // Zarya
  along(-29, -21.6, 2.1); // Zvezda, aft section
  along(-34.7, -29, 1.5); // Zvezda, forward section
  along(-41, -34.7, 1.35, '#d8d4c8'); // a Progress
  // Modules across X: Columbus and Kibo at Harmony, Tranquility (with the Cupola) and Quest at Unity, Nauka.
  const across = (x0: number, x1: number, y: number, r: number) => k.rod([x0, y, z], [x1, y, z], r, 16, MODULE, 'matte');
  across(2.2, 9, 8, 2.2); // Columbus
  across(-2.2, -13.4, 8, 2.2); // Kibo
  k.box([5.6, 5, 1.2], [-16.4, 8, z], TRUSS, 'metal'); // Kibo exposed facility
  across(-2.2, -9, -6.5, 2.2); // Tranquility
  k.rod([-9, -6.5, z], [-10.6, -6.5, z], 1.5, 8, MODULE, 'matte', 1.1); // Cupola
  across(2.2, 7.5, -6.5, 1.9); // Quest
  across(-2.05, -9, -18, 2.1); // Nauka
  // Zvezda's own solar arrays, dark blue.
  for (const s of [1, -1]) k.box([14, 3, 0.08], [s * (2.6 + 7), -27, z], '#26304a', 'satin');
  return { parts: k.parts, attitude: 'sun', sunAxis: [0, 0, 1], upAxis: [1, 0, 0] };
}

// --- Tesla Roadster ----------------------------------------------------------------------------------------
// Natural frame: +X forward, +Y up, +Z to the right, wheels on y = 0. 3.9 m long, open top, Starman driving.
function roadster(): ModelDef {
  const k = new Kit();
  const RED = '#b80f24';
  const BLACK = '#121212';
  const SUIT = '#ecebe6';
  const s = new THREE.Shape();
  s.moveTo(-1.95, 0.44);
  s.lineTo(-1.86, 0.26);
  s.absarc(-1.175, 0.33, 0.39, Math.PI, 0, true);
  s.lineTo(0.785, 0.22);
  s.absarc(1.175, 0.33, 0.39, Math.PI, 0, true);
  s.lineTo(1.86, 0.25);
  s.lineTo(1.96, 0.38);
  s.lineTo(1.93, 0.52);
  s.lineTo(1.4, 0.7);
  s.lineTo(0.45, 0.82);
  s.lineTo(0.32, 0.8);
  s.lineTo(0.27, 0.6); // the cockpit
  s.lineTo(-0.95, 0.6);
  s.lineTo(-1.0, 0.86);
  s.lineTo(-1.72, 0.9);
  s.lineTo(-1.95, 0.8);
  s.closePath();
  const body = new THREE.ExtrudeGeometry(s, {
    depth: 1.56, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.05, bevelSegments: 1, curveSegments: 5,
  });
  k.add(body, RED, 'satin', place([0, 0, -0.78]));
  // Doors (the sides of the cockpit), the interior tub and the seats.
  for (const z of [-0.81, 0.81]) k.box([1.24, 0.22, 0.1], [-0.34, 0.7, z], RED, 'satin');
  k.box([1.22, 0.04, 1.5], [-0.34, 0.62, 0], BLACK, 'matte');
  for (const z of [-0.4, 0.4]) {
    k.box([0.5, 0.12, 0.5], [-0.5, 0.69, z], BLACK, 'matte');
    k.box([0.12, 0.62, 0.5], [-0.84, 0.98, z], BLACK, 'matte', [0, 0, 0.28]);
  }
  // Windscreen (tinted glass in a black frame), leaning back.
  const lean = 0.95;
  const top: V3 = [0.32 - 0.52 * Math.sin(lean), 0.82 + 0.52 * Math.cos(lean), 0];
  k.box([0.03, 0.52, 1.42], [(0.32 + top[0]) / 2, (0.82 + top[1]) / 2, 0], '#2c4250', 'metal', [0, 0, lean]);
  for (const z of [-0.73, 0.73]) k.rod([0.32, 0.82, z], [top[0], top[1], z], 0.025, 4, BLACK, 'matte');
  k.rod([top[0], top[1], -0.73], [top[0], top[1], 0.73], 0.025, 4, BLACK, 'matte');
  // Wheels: black tyres, grey rims just proud of them.
  for (const x of [-1.175, 1.175]) {
    for (const z of [-0.7, 0.7]) {
      k.rod([x, 0.33, z - 0.11], [x, 0.33, z + 0.11], 0.33, 14, '#1a1a1a', 'matte');
      const out = Math.sign(z) * 0.115;
      k.rod([x, 0.33, z], [x, 0.33, z + out], 0.2, 10, '#9fa3a6', 'metal');
    }
  }
  // Lights.
  for (const z of [-0.55, 0.55]) {
    k.box([0.05, 0.07, 0.32], [1.9, 0.52, z], '#f2f2e8', 'satin', [0, 0, -0.5]);
    k.box([0.05, 0.07, 0.34], [-1.97, 0.76, z], '#ff2a1a', 'satin');
  }
  // Starman in the driver's seat (left, −Z): white suit, helmet with a dark visor, hands on the wheel.
  const zs = -0.4;
  k.box([0.3, 0.56, 0.42], [-0.6, 1.02, zs], SUIT, 'matte', [0, 0, 0.28]);
  k.add(new THREE.SphereGeometry(0.16, 10, 8), SUIT, 'matte', place([-0.71, 1.42, zs]));
  k.add(
    new THREE.SphereGeometry(0.163, 10, 4, Math.PI - 0.95, 1.9, 0.95, 0.75), '#2b2418', 'metal',
    place([-0.71, 1.42, zs]),
  );
  for (const side of [-1, 1]) {
    const z = zs + side * 0.11;
    k.rod([-0.5, 0.8, z], [-0.02, 0.9, z], 0.085, 6, SUIT, 'matte'); // thigh
    k.rod([-0.02, 0.9, z], [0.22, 0.62, z], 0.07, 6, SUIT, 'matte'); // shin
    const zs2 = zs + side * 0.24;
    k.rod([-0.62, 1.22, zs2], [-0.38, 1.02, zs2 + side * 0.02], 0.065, 6, SUIT, 'matte'); // upper arm
    k.rod([-0.38, 1.02, zs2 + side * 0.02], [-0.07, 1.1, zs + side * 0.15], 0.058, 6, SUIT, 'matte'); // forearm
  }
  const wheel = new THREE.TorusGeometry(0.17, 0.022, 4, 14);
  k.add(wheel, BLACK, 'matte', place([-0.04, 1.06, zs], [0, Math.PI / 2, 0.55]));
  k.rod([0.32, 0.86, zs], [-0.04, 1.06, zs], 0.025, 4, BLACK, 'matte');
  return { parts: k.parts, attitude: 'tumble' };
}

// --- JWST --------------------------------------------------------------------------------------------------
// Natural frame: the sunshield in the XZ plane (long axis X, 21.2 × 14.2 m), the telescope above it (+Y), the
// sun below (−Y). The 6.5 m primary of 18 gold hexagons looks along +X, the secondary on three struts.
function jwst(): ModelDef {
  const k = new Kit();
  const GOLD = '#e0ac46';
  const DARK = '#262626';
  const shield = new THREE.Shape();
  const pts: [number, number][] = [[10.6, 0], [3.7, 7.1], [-3.7, 7.1], [-10.6, 0], [-3.7, -7.1], [3.7, -7.1]];
  shield.moveTo(...pts[0]);
  for (const p of pts.slice(1)) shield.lineTo(...p);
  shield.closePath();
  // Five layers, the sun-side two with the purplish doped-silicon coating, the rest silver.
  for (let i = 0; i < 5; i++) {
    const g = new THREE.ExtrudeGeometry(shield, { depth: 0.03, bevelEnabled: false });
    const sc = 1 - 0.018 * i;
    const m = new THREE.Matrix4().makeRotationX(-Math.PI / 2).premultiply(new THREE.Matrix4().makeScale(sc, 1, sc));
    m.premultiply(new THREE.Matrix4().makeTranslation(0, -1.1 + 0.27 * i, 0));
    k.add(g, i < 2 ? '#b98cc4' : '#c9ccd8', 'satin', m);
  }
  // The mid-booms and the spreader bars at the ends.
  for (const s of [1, -1]) {
    k.rod([0, 0.05, 0], [0, 0.05, s * 7.15], 0.06, 4, '#8a8a90', 'matte');
    k.rod([s * 10.5, -1.15, 0], [s * 10.5, 0.1, 0], 0.06, 4, '#8a8a90', 'matte');
  }
  // Spacecraft bus and solar panel on the sun side; the tower up to the telescope.
  k.box([2.6, 1.3, 2.6], [0, -1.9, 0], '#3b3b3a', 'metal');
  k.box([5.2, 0.05, 2.4], [-4.0, -2.45, 0], '#1d2744', 'satin', [0, 0, 0.12]);
  k.rod([0, -2.55, 1.0], [0, -3.0, 1.0], 0.04, 4, DARK, 'matte');
  k.rod([0, -3.0, 1.0], [0, -3.25, 1.0], 0.06, 10, '#d9d9d4', 'matte', 0.3); // high-gain antenna
  k.rod([0, 0.1, 0], [-0.6, 1.4, 0], 0.32, 8, DARK, 'matte');
  // Optical telescope element, built around the primary's centre (local +X = boresight) then placed.
  const tilt = 0.26;
  const ote = place([-1.1, 4.6, 0], [0, 0, tilt]);
  const at = (local: V3): V3 => {
    const v = new THREE.Vector3(...local).applyMatrix4(ote);
    return [v.x, v.y, v.z];
  };
  const h = 1.32; // flat to flat
  const w = (2 * h) / Math.sqrt(3); // corner to corner
  for (let q = -2; q <= 2; q++) {
    for (let r = -2; r <= 2; r++) {
      const d = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
      if (d < 1 || d > 2) continue;
      const lat = 0.75 * w * q * 1.02;
      const up = h * (r + q / 2) * 1.02;
      const sag = (lat * lat + up * up) / (4 * 7.8);
      const seg = new THREE.CylinderGeometry(w / 2, w / 2, 0.08, 6);
      // Cylinder axis +Y → +X (the face looks along +X); its corners then point along ±Z (flat-topped).
      seg.applyMatrix4(new THREE.Matrix4().makeRotationZ(-Math.PI / 2));
      k.add(seg, GOLD, 'metal', place([sag, up, lat]).premultiply(ote));
    }
  }
  // The black backplane behind the segments and the instrument module behind it.
  k.add(new THREE.BoxGeometry(0.5, 5.4, 4.2), DARK, 'matte', place([-0.35, 0, 0]).premultiply(ote));
  k.add(new THREE.BoxGeometry(1.8, 2.0, 2.0), DARK, 'matte', place([-1.4, -0.4, 0]).premultiply(ote));
  k.rod(at([0.05, 0, 0]), at([1.0, 0, 0]), 0.36, 10, DARK, 'matte', 0.26); // aft optics baffle
  const sm = at([7.2, 0, 0]);
  k.rod(at([7.15, 0, 0]), at([7.3, 0, 0]), 0.37, 12, GOLD, 'metal');
  for (const foot of [[0.1, -3.0, 0], [0.1, 1.7, 2.5], [0.1, 1.7, -2.5]] as const) {
    k.rod(at(foot), sm, 0.05, 4, DARK, 'matte');
  }
  return { parts: k.parts, attitude: 'sun', sunAxis: [0, -1, 0], upAxis: [0, 0, 1] };
}

// --- Voyager 1 ---------------------------------------------------------------------------------------------
// Natural frame: the 3.7 m high-gain dish looks along +Y (towards Earth, near the Sun from afar) over the
// decagonal bus; the RTG boom along +X, the science boom along −X and the 13 m magnetometer boom towards +Z.
function voyager(): ModelDef {
  const k = new Kit();
  const WHITE = '#eeede6';
  const BOOM = '#cfcdc4';
  const RTG = '#45433f';
  const R = 1.85;
  const f = 1.7;
  const profile: THREE.Vector2[] = [];
  for (let i = 0; i <= 6; i++) {
    const r = (R * i) / 6;
    profile.push(new THREE.Vector2(r, (r * r) / (4 * f)));
  }
  for (let i = 6; i >= 0; i--) {
    const r = (R * i) / 6;
    profile.push(new THREE.Vector2(r, (r * r) / (4 * f) - 0.07));
  }
  // The lathe's outline runs outwards on the front face, back in on the rear: reversed, so faces point out.
  k.add(new THREE.LatheGeometry(profile.reverse(), 20), WHITE, 'matte', place([0, 0.62, 0]));
  k.rod([0, 0.62, 0], [0, 1.0, 0], 0.12, 8, WHITE, 'matte', 0.08); // feed
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    k.rod([1.3 * Math.cos(a), 0.62 + (1.3 * 1.3) / (4 * f), 1.3 * Math.sin(a)], [0, 1.72, 0], 0.025, 3, BOOM, 'matte');
  }
  k.rod([0, 1.7, 0], [0, 1.78, 0], 0.22, 10, WHITE, 'matte'); // subreflector
  k.rod([0, -0.05, 0], [0, 0.5, 0], 0.89, 10, '#6b665a', 'metal'); // the decagonal bus
  k.add(new THREE.SphereGeometry(0.36, 8, 6), '#9a968c', 'metal', place([0, -0.12, 0])); // propellant tank
  // RTG boom with three finned generators.
  const rtgA: V3 = [0.85, 0.15, 0];
  const rtgB: V3 = [3.4, -0.35, 0];
  k.rod(rtgA, rtgB, 0.04, 4, BOOM, 'matte');
  const dir = new THREE.Vector3(rtgB[0] - rtgA[0], rtgB[1] - rtgA[1], 0).normalize();
  for (let i = 0; i < 3; i++) {
    const c0 = new THREE.Vector3(...rtgA).addScaledVector(dir, 1.25 + 0.56 * i);
    const c1 = c0.clone().addScaledVector(dir, 0.5);
    k.rod([c0.x, c0.y, c0.z], [c1.x, c1.y, c1.z], 0.17, 8, RTG, 'metal');
    const mid = c0.clone().add(c1).multiplyScalar(0.5);
    const roll = Math.atan2(dir.y, dir.x);
    k.box([0.48, 0.62, 0.02], [mid.x, mid.y, mid.z], RTG, 'metal', [0, 0, roll]);
    k.box([0.48, 0.02, 0.62], [mid.x, mid.y, mid.z], RTG, 'metal', [0, 0, roll]);
  }
  // Science boom: the scan platform with the cameras at its end, an instrument box halfway.
  k.rod([-0.85, 0.15, 0], [-3.1, 0.05, 0], 0.045, 4, BOOM, 'matte');
  k.box([0.35, 0.35, 0.35], [-1.9, 0.1, 0], '#7a7468', 'metal');
  k.box([0.55, 0.5, 0.55], [-3.2, 0.05, 0], '#7a7468', 'metal');
  k.rod([-3.2, 0.32, 0.1], [-3.2, 0.95, 0.1], 0.11, 8, '#3a3a38', 'metal'); // narrow-angle camera
  k.rod([-3.0, 0.32, -0.15], [-3.0, 0.7, -0.15], 0.07, 8, '#3a3a38', 'metal'); // wide-angle camera
  // Magnetometer boom, 13 m, with its two sensors.
  const magA = new THREE.Vector3(-0.3, 0.05, 0.8);
  const magDir = new THREE.Vector3(-0.32, -0.05, 0.95).normalize();
  const magB = magA.clone().addScaledVector(magDir, 13);
  k.rod([magA.x, magA.y, magA.z], [magB.x, magB.y, magB.z], 0.05, 3, BOOM, 'matte');
  for (const t of [7, 13]) {
    const p = magA.clone().addScaledVector(magDir, t);
    const q = p.clone().addScaledVector(magDir, -0.3);
    k.rod([q.x, q.y, q.z], [p.x, p.y, p.z], 0.09, 6, BOOM, 'matte');
  }
  return { parts: k.parts, attitude: 'sun', sunAxis: [0, 1, 0], upAxis: [0, 0, 1] };
}

// --- The STS-126 tool bag ----------------------------------------------------------------------------------
function toolBag(): ModelDef {
  const k = new Kit();
  const outline = new THREE.Shape();
  const [hw, hh, r] = [0.2, 0.12, 0.04];
  outline.moveTo(-hw + r, -hh);
  outline.lineTo(hw - r, -hh);
  outline.quadraticCurveTo(hw, -hh, hw, -hh + r);
  outline.lineTo(hw, hh - r);
  outline.quadraticCurveTo(hw, hh, hw - r, hh);
  outline.lineTo(-hw + r, hh);
  outline.quadraticCurveTo(-hw, hh, -hw, hh - r);
  outline.lineTo(-hw, -hh + r);
  outline.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  const bag = new THREE.ExtrudeGeometry(outline, {
    depth: 0.2, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.015, bevelSegments: 2, curveSegments: 3,
  });
  k.add(bag, '#e4e3dc', 'matte', place([0, 0, -0.1]));
  // The bag spans x ±0.215, y ±0.135, z ±0.12 (bevels included).
  k.box([0.4, 0.01, 0.12], [0, 0.138, 0.055], '#cfcec6', 'matte'); // lid flap
  for (const x of [-0.12, 0.12]) k.box([0.03, 0.276, 0.246], [x, 0, 0], '#8e8f8c', 'matte'); // straps
  const handle = new THREE.TorusGeometry(0.09, 0.01, 4, 10, Math.PI);
  k.add(handle, '#8e8f8c', 'matte', place([0, 0.135, -0.03]));
  return { parts: k.parts, attitude: 'tumble' };
}

const BUILDERS: Record<SpacecraftModelId, () => ModelDef> = {
  iss, roadster, jwst, voyager, 'tool-bag': toolBag,
};

export interface SpacecraftGeometry {
  /** One merged geometry per finish used, centred on the bounding box, in metres. */
  geometries: Partial<Record<Finish, THREE.BufferGeometry>>;
  /** Largest distance of a vertex from the centre, m: the body's radius. */
  radius: number;
  triangles: number;
  attitude: Attitude;
}

/** Builds a model in metres, in its canonical attitude frame, centred. Pure (no GPU): unit-testable. */
export function buildSpacecraft(id: SpacecraftModelId): SpacecraftGeometry {
  const def = BUILDERS[id]();
  const canon = new THREE.Matrix4();
  if (def.sunAxis && def.upAxis) {
    const sun = new THREE.Vector3(...def.sunAxis);
    const up = new THREE.Vector3(...def.upAxis);
    const right = new THREE.Vector3().crossVectors(up, sun);
    canon.makeBasis(right, up, sun).transpose(); // natural → canonical (+X right, +Y up, +Z sun)
  }
  const byFinish = new Map<Finish, THREE.BufferGeometry[]>();
  const color = new THREE.Color();
  for (const part of def.parts) {
    const g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
    if (g !== part.geometry) part.geometry.dispose();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    g.clearGroups();
    g.applyMatrix4(canon);
    color.set(part.color);
    const n = g.getAttribute('position').count;
    const colors = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) color.toArray(colors, 3 * i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const list = byFinish.get(part.finish) ?? [];
    list.push(g);
    byFinish.set(part.finish, list);
  }
  const geometries: Partial<Record<Finish, THREE.BufferGeometry>> = {};
  const box = new THREE.Box3();
  for (const [finish, list] of byFinish) {
    const merged = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    if (!merged) throw new Error(`spacecraft ${id}: parts of finish ${finish} could not be merged`);
    geometries[finish] = merged;
    merged.computeBoundingBox();
    box.union(merged.boundingBox!);
  }
  const centre = box.getCenter(new THREE.Vector3());
  let radius = 0;
  let triangles = 0;
  const v = new THREE.Vector3();
  for (const g of Object.values(geometries)) {
    g.translate(-centre.x, -centre.y, -centre.z);
    const pos = g.getAttribute('position');
    triangles += pos.count / 3;
    for (let i = 0; i < pos.count; i++) radius = Math.max(radius, v.fromBufferAttribute(pos, i).length());
  }
  return { geometries, radius, triangles, attitude: def.attitude };
}

// --- shared GPU resources ----------------------------------------------------------------------------------

/** Faint self-lighting from the vertex colour, so the shaded side of a craft still shows its shape. */
const FILL = 0.12;

const MATERIAL_PARAMS: Record<Finish, THREE.MeshStandardMaterialParameters> = {
  matte: { roughness: 0.8, metalness: 0.05 },
  satin: { roughness: 0.45, metalness: 0.3 },
  metal: { roughness: 0.32, metalness: 0.7 },
};

let materials: Record<Finish, THREE.MeshStandardMaterial> | null = null;

function sharedMaterials(): Record<Finish, THREE.MeshStandardMaterial> {
  if (materials) return materials;
  const make = (finish: Finish) => {
    const m = new THREE.MeshStandardMaterial({ ...MATERIAL_PARAMS[finish], vertexColors: true });
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += vColor.rgb * ${FILL.toFixed(3)};`,
      );
    };
    return m;
  };
  materials = { matte: make('matte'), satin: make('satin'), metal: make('metal') };
  return materials;
}

interface CachedModel {
  /** Unit-radius geometries. */
  geometries: [Finish, THREE.BufferGeometry][];
  attitude: Attitude;
}

const cache = new Map<SpacecraftModelId, CachedModel>();

function cachedModel(id: SpacecraftModelId): CachedModel {
  let model = cache.get(id);
  if (!model) {
    const built = buildSpacecraft(id);
    const geometries = FINISHES.flatMap((f): [Finish, THREE.BufferGeometry][] => {
      const g = built.geometries[f];
      if (!g) return [];
      g.scale(1 / built.radius, 1 / built.radius, 1 / built.radius);
      g.computeBoundingSphere();
      return [[f, g]];
    });
    model = { geometries, attitude: built.attitude };
    cache.set(id, model);
  }
  return model;
}

/**
 * A new object drawing the model at radius 1, sharing the cached geometries and materials (built on first
 * use, never disposed: there are five models of a few thousand triangles).
 */
export function createSpacecraftObject(id: SpacecraftModelId): { object: THREE.Group; attitude: Attitude } {
  const model = cachedModel(id);
  const mats = sharedMaterials();
  const object = new THREE.Group();
  for (const [finish, g] of model.geometries) object.add(new THREE.Mesh(g, mats[finish]));
  return { object, attitude: model.attitude };
}

/** Ecliptic north, the roll reference of a sun-pointed craft. */
const NORTH = new THREE.Vector3(0, 0, 1);
const _f = new THREE.Vector3();
const _u = new THREE.Vector3();
const _r = new THREE.Vector3();
const _m = new THREE.Matrix4();

/**
 * Turns the canonical frame so +Z points along `sunDir` (world, need not be normalised) and +Y as close as
 * possible to ecliptic north. Leaves `target` unchanged for a zero direction.
 */
export function sunAttitude(sunDir: THREE.Vector3, target: THREE.Quaternion): THREE.Quaternion {
  if (sunDir.lengthSq() === 0) return target;
  _f.copy(sunDir).normalize();
  _u.copy(NORTH).addScaledVector(_f, -NORTH.dot(_f));
  if (_u.lengthSq() < 1e-6) _u.set(0, 1, 0).addScaledVector(_f, -_f.y);
  _u.normalize();
  _r.crossVectors(_u, _f);
  return target.setFromRotationMatrix(_m.makeBasis(_r, _u, _f));
}

/** The tumble: one turn in TUMBLE_PERIOD_S of simulated time, at most TUMBLE_MAX_STEP per frame (warp). */
export const TUMBLE_PERIOD_S = 120;
export const TUMBLE_MAX_STEP = 0.012;
export const TUMBLE_AXIS = new THREE.Vector3(0.35, 0.8, 0.48).normalize();

/** The tumble angle after a frame that moved simulated time by `dt` seconds. */
export function tumbleStep(angle: number, dt: number): number {
  const step = (2 * Math.PI * dt) / TUMBLE_PERIOD_S;
  return (angle + Math.max(-TUMBLE_MAX_STEP, Math.min(TUMBLE_MAX_STEP, step))) % (2 * Math.PI);
}

/** Below this drawn radius (CSS px) a craft is its cheap faceted stand-in: a 14 px disc. */
export const MODEL_MIN_RADIUS_PX = 7;
