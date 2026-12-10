import { OutputShader } from 'three/addons/shaders/OutputShader.js';
import { describe, expect, it } from 'vitest';
import { glowOutputFragmentShader } from './bloomPasses';

describe('glowOutputFragmentShader', () => {
  it("adds the glow to the scene sample of three's OutputShader, before tone mapping", () => {
    const shader = glowOutputFragmentShader();
    expect(shader).toContain('uniform sampler2D tGlow;');
    expect(shader).toContain('gl_FragColor = texture2D( tDiffuse, vUv ) + texture2D( tGlow, vUv );');
    expect(shader).not.toContain('gl_FragColor = texture2D( tDiffuse, vUv );');
    // Everything after the sample (tone mapping, colour space) is OutputShader's own.
    const tail = (s: string) => s.slice(s.indexOf('// tone mapping'));
    expect(tail(shader)).toBe(tail(OutputShader.fragmentShader));
    expect(shader.indexOf('tGlow, vUv')).toBeLessThan(shader.indexOf('// tone mapping'));
  });

  it('refuses a shader it does not recognise, instead of dropping the glow', () => {
    expect(() => glowOutputFragmentShader('void main() { gl_FragColor = vec4(1.0); }')).toThrow(/OutputShader changed/);
  });
});
