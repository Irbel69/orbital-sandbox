import * as THREE from 'three';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputShader } from 'three/addons/shaders/OutputShader.js';

/*
 * Bloom without drawing into the scene's buffer again. Three's UnrealBloomPass ends by blending its glow
 * additively over the composer's read buffer, here the multisampled half-float target the scene is drawn
 * into: a full-screen quad over every sample, then a second resolve of the whole buffer. On an integrated
 * GPU that cost more than the scene and the bloom together (8.9 of 14.4 ms a frame at 1600 × 900). Here the
 * bloom leaves its glow in its own half-resolution target and the output pass adds it while tone mapping:
 * the blend was `scene + glow` (ONE, ONE: the blend material uses premultiplied alpha, opacity 1), so the
 * image is the same.
 */

const BLUR_X = new THREE.Vector2(1, 0);
const BLUR_Y = new THREE.Vector2(0, 1);

/**
 * UnrealBloomPass that stops before its final blend: the glow stays in `glow`. Its `render` is three's
 * (r187) without the blend and without `renderToScreen` (it is never the last pass) or masks (none are used).
 */
export class GlowPass extends UnrealBloomPass {
  private readonly quad = new FullScreenQuad();
  private readonly savedClearColor = new THREE.Color();

  /** The glow, at half the composer's resolution; valid after `render`. */
  get glow(): THREE.Texture {
    return this.renderTargetsHorizontal[0].texture;
  }

  override render(renderer: THREE.WebGLRenderer, _writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    renderer.getClearColor(this.savedClearColor);
    const savedClearAlpha = renderer.getClearAlpha();
    const savedAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setClearColor(this.clearColor, 0);
    const quad = this.quad;
    const draw = (target: THREE.WebGLRenderTarget, material: THREE.Material): void => {
      quad.material = material;
      renderer.setRenderTarget(target);
      renderer.clear();
      quad.render(renderer);
    };

    // 1. The bright areas.
    const highPass = this.highPassUniforms as Record<string, THREE.IUniform>;
    highPass.tDiffuse.value = readBuffer.texture;
    highPass.luminosityThreshold.value = this.threshold;
    draw(this.renderTargetBright, this.materialHighPassFilter);
    // 2. Blur every mip, each from the one before.
    let input = this.renderTargetBright;
    for (let i = 0; i < this.nMips; i++) {
      const blur = this.separableBlurMaterials[i];
      blur.uniforms.colorTexture.value = input.texture;
      blur.uniforms.direction.value = BLUR_X;
      draw(this.renderTargetsHorizontal[i], blur);
      blur.uniforms.colorTexture.value = this.renderTargetsHorizontal[i].texture;
      blur.uniforms.direction.value = BLUR_Y;
      draw(this.renderTargetsVertical[i], blur);
      input = this.renderTargetsVertical[i];
    }
    // 3. Composite the mips into `glow`.
    const composite = this.compositeMaterial;
    composite.uniforms.bloomStrength.value = this.strength;
    composite.uniforms.bloomRadius.value = this.radius;
    composite.uniforms.bloomTintColors.value = this.bloomTintColors;
    draw(this.renderTargetsHorizontal[0], composite);

    renderer.setClearColor(this.savedClearColor, savedClearAlpha);
    renderer.autoClear = savedAutoClear;
  }

  override dispose(): void {
    super.dispose();
    this.quad.dispose();
  }
}

const SCENE_SAMPLE = 'gl_FragColor = texture2D( tDiffuse, vUv );';

/** OutputShader's fragment shader with the glow (`tGlow`) added to the scene before tone mapping. */
export function glowOutputFragmentShader(source: string = OutputShader.fragmentShader): string {
  if (!source.includes(SCENE_SAMPLE) || !source.includes('uniform sampler2D tDiffuse;')) {
    throw new Error('OutputShader changed: update glowOutputFragmentShader');
  }
  return source
    .replace('uniform sampler2D tDiffuse;', 'uniform sampler2D tDiffuse;\nuniform sampler2D tGlow;')
    .replace(SCENE_SAMPLE, 'gl_FragColor = texture2D( tDiffuse, vUv ) + texture2D( tGlow, vUv );');
}

/** OutputPass (tone mapping, sRGB) that first adds a `GlowPass`'s glow to the scene. */
export class GlowOutputPass extends OutputPass {
  constructor(private readonly glowPass: GlowPass) {
    super();
    // `uniforms` is the material's own object, so the new uniform reaches the shader.
    this.uniforms.tGlow = { value: null };
    this.material.fragmentShader = glowOutputFragmentShader();
  }

  override render(
    renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget,
    deltaTime: number, maskActive: boolean,
  ): void {
    this.uniforms.tGlow.value = this.glowPass.glow;
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
  }
}
