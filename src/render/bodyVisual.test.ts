import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { bodyQuaternion } from './bodyVisual';
import { bodyAxes } from './orientation';

/** The local position of the SphereGeometry vertex nearest to texture coordinates (u, v). */
function vertexAtUv(geo: THREE.BufferGeometry, u: number, v: number): THREE.Vector3 {
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < uv.count; i++) {
    const d = (uv.getX(i) - u) ** 2 + (uv.getY(i) - v) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return new THREE.Vector3().fromBufferAttribute(pos, best);
}

describe('bodyQuaternion', () => {
  // Equirectangular maps: north at the top (v = 1 with flipY), longitude 0 at u = 0.5, east to the right.
  const geo = new THREE.SphereGeometry(1, 96, 48);
  const { pole, primeMeridian } = bodyAxes(286.13, 63.87, 1.234);
  const P = new THREE.Vector3(...pole);
  const M = new THREE.Vector3(...primeMeridian);
  const q = bodyQuaternion(pole, primeMeridian, new THREE.Quaternion());

  it('puts the texture north pole on the IAU pole', () => {
    expect(vertexAtUv(geo, 0.5, 1).applyQuaternion(q).distanceTo(P)).toBeLessThan(1e-9);
  });

  it('puts longitude 0 on the equator at the prime meridian', () => {
    expect(vertexAtUv(geo, 0.5, 0.5).applyQuaternion(q).distanceTo(M)).toBeLessThan(1e-9);
  });

  it('puts east longitude 90° at pole × prime meridian (east is right-handed about the pole)', () => {
    const east = new THREE.Vector3().crossVectors(P, M);
    expect(vertexAtUv(geo, 0.75, 0.5).applyQuaternion(q).distanceTo(east)).toBeLessThan(1e-9);
  });
});
