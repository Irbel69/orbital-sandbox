import * as THREE from 'three';
import type { BodyInfo } from '../sim/protocol';
import { styleOfBody, type BodyStyle } from './bodyStyles';
import { bodyAxes, spinAngle } from './orientation';
import { ringRadialUvs } from './rings';
import type { TextureCache } from './textures';

type Vec3 = [number, number, number];

const CLOUD_RADIUS = 1.012;
const ATMOSPHERE_RADIUS = 1.03;
/** Emissive share of the ring texture, so the unlit side of the rings is dim rather than black. */
const RING_GLOW = 0.12;
/** The cloud layer drifts eastwards relative to the ground: it spins this much faster than the body. */
const CLOUD_SPIN_FACTOR = 1.1;
/** Linear colour of a textured star. Above 1 on purpose, so the bloom pass picks it up. */
const STAR_COLOR = new THREE.Color(4, 3.6, 3);
/** An untextured star (no map, or still loading) is its catalogue colour scaled into the bloom range. */
const STAR_FALLBACK_GAIN = 4;

export interface BodyVisualContext {
  /** Shared unit sphere (radius 1). */
  sphere: THREE.SphereGeometry;
  textures: TextureCache;
}

export interface BodyVisual {
  /** Scaled container: the scene sets its position and scale (the displayed radius). */
  readonly group: THREE.Group;
  /**
   * Once per frame. `timeS` is simulated seconds since J2000; `sunDirView` is the unit direction from the
   * body to the star, in view space (it hides Earth's night lights on the day side).
   */
  update(timeS: number, sunDirView: THREE.Vector3): void;
  /** The body's rotating frame at `timeS`: unit pole and prime-meridian directions (world frame). */
  axes(timeS: number): { pole: Vec3; primeMeridian: Vec3 };
  dispose(): void;
}

/**
 * Rotation from the sphere's local frame to the ecliptic world frame. In three's SphereGeometry with an
 * equirectangular map, north is local +Y, longitude 0 is local +X and east longitude λ is at
 * (cos λ, 0, −sin λ). So +X → prime meridian M, +Y → pole P, +Z → M × P (columns orthonormal, det +1).
 */
export function bodyQuaternion(pole: Vec3, primeMeridian: Vec3, target: THREE.Quaternion): THREE.Quaternion {
  const P = _p.set(pole[0], pole[1], pole[2]);
  const M = _m.set(primeMeridian[0], primeMeridian[1], primeMeridian[2]);
  const E = _e.crossVectors(M, P);
  return target.setFromRotationMatrix(_basis.makeBasis(M, P, E));
}
const _p = new THREE.Vector3();
const _m = new THREE.Vector3();
const _e = new THREE.Vector3();
const _basis = new THREE.Matrix4();

function orient(style: BodyStyle, timeS: number, periodHours: number, target: THREE.Quaternion): void {
  const { pole, primeMeridian } = bodyAxes(
    style.pole.raDeg, style.pole.decDeg, spinAngle(timeS, periodHours, style.primeMeridianDeg),
  );
  bodyQuaternion(pole, primeMeridian, target);
}

/** Multiplies the emissive (night-lights) term by how far the surface is on the night side. */
function maskEmissiveByDaylight(material: THREE.MeshStandardMaterial, sunDirView: { value: THREE.Vector3 }): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDirView = sunDirView;
    shader.fragmentShader = `uniform vec3 uSunDirView;\n${shader.fragmentShader}`.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      totalEmissiveRadiance *= smoothstep(0.15, -0.15, dot(normal, uSunDirView));`,
    );
  };
}

/*
 * Fresnel rim glow, brightest at the limb and on the day side. The log-depth chunks are required: the
 * renderer uses a logarithmic depth buffer, and a shader without them writes linear depth, so the shell
 * would be hidden by (or drawn over) the planet at the wrong places.
 */
const ATMOSPHERE_VERTEX = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vNormalView;
varying vec3 vViewDir;
void main() {
  vNormalView = normalize(normalMatrix * normal);
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vViewDir = normalize(-mvPosition.xyz);
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
}`;

const ATMOSPHERE_FRAGMENT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
uniform float uStrength;
uniform vec3 uSunDirView;
varying vec3 vNormalView;
varying vec3 vViewDir;
void main() {
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vNormalView);
  float rim = pow(1.0 - abs(dot(n, normalize(vViewDir))), 3.0);
  float day = smoothstep(-0.3, 0.4, dot(n, uSunDirView));
  gl_FragColor = vec4(uColor * uStrength * rim * day, 1.0);
}`;

export function createBodyVisual(info: BodyInfo, ctx: BodyVisualContext): BodyVisual {
  const style = styleOfBody(info);
  const group = new THREE.Group();
  group.userData.id = info.id;
  const disposables: { dispose(): void }[] = [];
  let disposed = false;
  /** Texture listeners outlive nothing: once the visual is disposed they do nothing. */
  const whenLoaded = (file: string, apply: (t: THREE.Texture) => void, srgb = true) =>
    ctx.textures.request(file, (t) => {
      if (!disposed) apply(t);
    }, { srgb });

  // --- the body itself ---------------------------------------------------------------------------------
  let material: THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
  const sunDirView = { value: new THREE.Vector3(0, 0, 1) };
  if (info.star) {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(info.color).multiplyScalar(STAR_FALLBACK_GAIN) });
    if (style.map) {
      whenLoaded(style.map, (t) => {
        m.map = t;
        m.color.copy(STAR_COLOR);
        m.needsUpdate = true;
      });
    }
    material = m;
  } else {
    const m = new THREE.MeshStandardMaterial({ color: info.color, roughness: 0.95, metalness: 0 });
    if (style.map) {
      whenLoaded(style.map, (t) => {
        m.map = t;
        m.color.set(0xffffff);
        m.needsUpdate = true;
      });
    }
    if (style.nightMap) {
      // Off until the map arrives: an emissive colour without a map would light the whole night side.
      m.emissive.set('#ffcc88');
      m.emissiveIntensity = 0;
      maskEmissiveByDaylight(m, sunDirView);
      whenLoaded(style.nightMap, (t) => {
        m.emissiveMap = t;
        m.emissiveIntensity = 0.9;
        m.needsUpdate = true;
      });
    }
    material = m;
  }
  disposables.push(material);
  const body = new THREE.Mesh(ctx.sphere, material);
  group.add(body);

  // --- clouds --------------------------------------------------------------------------------------------
  let clouds: THREE.Mesh | null = null;
  if (style.clouds) {
    const m = new THREE.MeshStandardMaterial({
      color: 0xffffff, transparent: true, depthWrite: false, roughness: 1, metalness: 0, opacity: 0,
    });
    whenLoaded(style.clouds, (t) => {
      m.alphaMap = t;
      m.opacity = 1;
      m.needsUpdate = true;
    }, false);
    disposables.push(m);
    clouds = new THREE.Mesh(ctx.sphere, m);
    clouds.scale.setScalar(CLOUD_RADIUS);
    group.add(clouds);
  }

  // --- atmosphere --------------------------------------------------------------------------------------------
  if (style.atmosphere && !info.star) {
    const m = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(style.atmosphere.color) },
        uStrength: { value: style.atmosphere.strength },
        uSunDirView: sunDirView,
      },
      vertexShader: ATMOSPHERE_VERTEX,
      fragmentShader: ATMOSPHERE_FRAGMENT,
      transparent: true,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      depthWrite: false,
    });
    disposables.push(m);
    const shell = new THREE.Mesh(ctx.sphere, m);
    shell.scale.setScalar(ATMOSPHERE_RADIUS);
    group.add(shell);
  }

  // --- rings: in the equatorial plane, which has the pole's orientation but no spin ------------------------
  if (style.ring) {
    const { inner, outer, texture } = style.ring;
    const geometry = new THREE.RingGeometry(inner, outer, 128);
    geometry.setAttribute('uv', new THREE.BufferAttribute(ringRadialUvs(geometry.getAttribute('position').array, inner, outer), 2));
    // The strip is RGBA: RGB is the colour, the alpha channel the ring's opacity, which `transparent` applies
    // through `map`. (Used as an alphaMap too, its sRGB-decoded green channel would make the rings vanish.)
    // A faint emissive copy of the texture keeps the rings visible when seen edge-on to the light or from
    // their unlit side, where a lit-only material would go black; real rings scatter light through.
    const m = new THREE.MeshStandardMaterial({
      color: info.color, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false,
      alphaTest: 0.01, roughness: 0.95, metalness: 0, emissive: 0xffffff, emissiveIntensity: 0,
    });
    whenLoaded(texture, (t) => {
      m.map = t;
      m.emissiveMap = t;
      m.emissiveIntensity = RING_GLOW;
      m.color.set(0xffffff);
      m.opacity = 1;
      m.needsUpdate = true;
    });
    disposables.push(geometry, m);
    const ring = new THREE.Mesh(geometry, m);
    ring.rotation.x = -Math.PI / 2; // RingGeometry lies in local XY; the equator is local XZ (pole +Y).
    const equator = new THREE.Group();
    orient(style, 0, 0, equator.quaternion); // W is irrelevant for a ring: any spin about the pole.
    equator.add(ring);
    group.add(equator);
  }

  return {
    group,
    update(timeS, sunDir) {
      orient(style, timeS, style.rotationPeriodHours, body.quaternion);
      if (clouds) orient(style, timeS, style.rotationPeriodHours / CLOUD_SPIN_FACTOR, clouds.quaternion);
      sunDirView.value.copy(sunDir);
    },
    axes(timeS) {
      return bodyAxes(style.pole.raDeg, style.pole.decDeg, spinAngle(timeS, style.rotationPeriodHours, style.primeMeridianDeg));
    },
    dispose() {
      disposed = true;
      for (const d of disposables) d.dispose();
    },
  };
}
