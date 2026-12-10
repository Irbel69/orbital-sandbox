import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TEMPLATES } from '../scenarios/templates';
import { BODY_STYLES } from './bodyStyles';
import {
  buildSpacecraft, createSpacecraftObject, SPACECRAFT_MODELS, sunAttitude, TUMBLE_MAX_STEP, tumbleStep,
} from './spacecraftModels';

/** Triangle budget per model: a few thousand at most, never seen closer than a few hundred pixels. */
const MAX_TRIANGLES = 4000;

describe('spacecraft models', () => {
  const built = new Map(SPACECRAFT_MODELS.map((id) => [id, buildSpacecraft(id)]));

  it('stays within the triangle budget, in at most three draw calls', () => {
    for (const [id, m] of built) {
      expect(m.triangles, id).toBeLessThanOrEqual(MAX_TRIANGLES);
      expect(m.triangles, id).toBeGreaterThan(50);
      expect(Object.keys(m.geometries).length, id).toBeLessThanOrEqual(3);
    }
  });

  it('has the real size: the catalog radius is the model bounding radius', () => {
    const craft = TEMPLATES.filter((t) => t.category === 'spacecraft');
    expect(craft.length).toBe(SPACECRAFT_MODELS.length);
    for (const t of craft) {
      const model = BODY_STYLES[t.style!].model;
      expect(model, t.id).toBeDefined();
      // The catalog keeps two or three significant figures.
      expect(t.radius / built.get(model!)!.radius, t.id).toBeCloseTo(1, 1.5);
    }
  });

  it('has real proportions', () => {
    const extent = (id: (typeof SPACECRAFT_MODELS)[number]) => {
      const box = new THREE.Box3();
      for (const g of Object.values(built.get(id)!.geometries)) {
        g.computeBoundingBox();
        box.union(g.boundingBox!);
      }
      return box.getSize(new THREE.Vector3()).toArray().sort((a, b) => b - a);
    };
    expect(extent('iss')[0]).toBeCloseTo(109, 0); // the truss
    expect(extent('roadster')[0]).toBeGreaterThan(3.85);
    expect(extent('roadster')[0]).toBeLessThan(4.05);
    expect(extent('jwst')[0]).toBeCloseTo(21.2, 0); // the sunshield, 21.2 × 14.2 m
    expect(extent('jwst')[1]).toBeCloseTo(14.2, 0);
    expect(extent('tool-bag')[0]).toBeLessThan(0.6);
  });

  it('shares geometry and materials between objects, at radius 1', () => {
    const a = createSpacecraftObject('iss').object;
    const b = createSpacecraftObject('iss').object;
    const meshes = (o: THREE.Object3D) => o.children as THREE.Mesh[];
    expect(meshes(a).length).toBe(meshes(b).length);
    meshes(a).forEach((m, i) => {
      expect(m.geometry).toBe(meshes(b)[i].geometry);
      expect(m.material).toBe(meshes(b)[i].material);
      expect(m.geometry.boundingSphere!.radius).toBeLessThanOrEqual(1.0001);
    });
  });

  it('points +Z at the star with +Y towards ecliptic north', () => {
    const q = sunAttitude(new THREE.Vector3(3, 4, 0), new THREE.Quaternion());
    const z = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const y = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    expect(z.distanceTo(new THREE.Vector3(0.6, 0.8, 0))).toBeLessThan(1e-9);
    expect(y.distanceTo(new THREE.Vector3(0, 0, 1))).toBeLessThan(1e-9);
    // Straight up the pole: still a proper rotation.
    const p = sunAttitude(new THREE.Vector3(0, 0, 2), new THREE.Quaternion());
    expect(new THREE.Vector3(0, 0, 1).applyQuaternion(p).z).toBeCloseTo(1, 9);
  });

  it('tumbles with simulated time, capped per frame at high warp', () => {
    expect(tumbleStep(0, 0)).toBe(0);
    expect(tumbleStep(0, 0.1)).toBeCloseTo((0.1 * 2 * Math.PI) / 120, 12);
    expect(tumbleStep(0, 1e6)).toBe(TUMBLE_MAX_STEP);
    expect(tumbleStep(0, -1e6)).toBe(-TUMBLE_MAX_STEP);
  });
});
