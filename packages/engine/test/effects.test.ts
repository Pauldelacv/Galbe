import {
  createEffect,
  createStarterDocument,
  EFFECT_DEFINITIONS,
  resolveEffectParams,
} from '@galbe/core';
import { PerspectiveCamera, type Vector2, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import type { GalbeEffect } from '../src/effects/customEffects.ts';
import { BUILTIN_LUT_IDS, builtinLut, parseCubeLut } from '../src/effects/luts.ts';
import {
  getEffectImplementation,
  hasEffectImplementation,
  PostStack,
} from '../src/effects/PostStack.ts';

describe('LUTs', () => {
  it('parses .cube files', () => {
    const lines = [
      'TITLE "Test"',
      '# comment',
      'LUT_3D_SIZE 2',
      'DOMAIN_MIN 0 0 0',
      'DOMAIN_MAX 1 1 1',
    ];
    for (let b = 0; b < 2; b++)
      for (let g = 0; g < 2; g++) for (let r = 0; r < 2; r++) lines.push(`${r} ${g} ${b * 0.5}`);
    const lut = parseCubeLut(lines.join('\n'));
    expect(lut.size).toBe(2);
    expect(lut.title).toBe('Test');
    expect(Array.from(lut.data.slice(-3))).toEqual([1, 1, 0.5]);
  });

  it('rejects broken files', () => {
    expect(() => parseCubeLut('LUT_3D_SIZE 2\n0 0 0')).toThrow(/expected 8/);
    expect(() => parseCubeLut('LUT_1D_SIZE 16')).toThrow(/1D/);
  });

  it('computes every built-in look in range', () => {
    for (const id of BUILTIN_LUT_IDS) {
      const lut = builtinLut(id, 9)!;
      expect(lut.data.length).toBe(9 ** 3 * 3);
      expect(Math.min(...lut.data)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...lut.data)).toBeLessThanOrEqual(1);
    }
  });
});

describe('effect registry', () => {
  it('implements every built-in effect definition', () => {
    for (const definition of EFFECT_DEFINITIONS)
      expect(hasEffectImplementation(definition.type), definition.type).toBe(true);
  });
});

describe('v0.5 effects in the stack', () => {
  const frame = {
    fullWidth: 1920,
    fullHeight: 1080,
    offsetX: 0,
    offsetY: 0,
    width: 1920,
    height: 1080,
    pxScale: 1,
  };
  const context = { focusDistance: 7, lut: () => null, time: 1, duration: 4 };

  it('passes selects as option indices, centres and phases', () => {
    const spec = createEffect('mosaic', { shape: 'dot' }, { center: [0.25, 0.75] });
    const implementation = getEffectImplementation('mosaic')!;
    const effect = implementation.create(new PerspectiveCamera()) as GalbeEffect;
    implementation.update(effect, resolveEffectParams(spec), frame, context, spec);
    expect(effect.uniforms.get('shape')!.value).toBe(2);
    const centre = effect.uniforms.get('uCenter')!.value as Vector2;
    // Render pixels from the bottom-left.
    expect(centre.x).toBeCloseTo(480);
    expect(centre.y).toBeCloseTo(270);

    const ripple = createEffect('ripple', { cycles: 2 });
    const rippleImpl = getEffectImplementation('ripple')!;
    const rippleEffect = rippleImpl.create(new PerspectiveCamera()) as GalbeEffect;
    const live = new Map([[ripple.id, [0.5, 0.25] as const]]);
    rippleImpl.update(
      rippleEffect,
      resolveEffectParams(ripple),
      frame,
      { ...context, centers: live },
      ripple,
    );
    expect(rippleEffect.uniforms.get('uPhase')!.value).toBeCloseTo(0.5);
    expect((rippleEffect.uniforms.get('uCenter')!.value as Vector2).y).toBeCloseTo(810);
  });

  it('renames uniforms that clash with GLSL built-ins', () => {
    const spec = createEffect('pixelSort', { length: 300 });
    const implementation = getEffectImplementation('pixelSort')!;
    const effect = implementation.create(new PerspectiveCamera()) as GalbeEffect;
    implementation.update(effect, resolveEffectParams(spec), frame, context, spec);
    expect(effect.uniforms.get('length_')!.value).toBe(300);
    expect(effect.uniforms.get('direction')!.value).toBe(0);
  });

  it('derives tile support, global effects and trail settling from definitions', () => {
    const post = new PostStack({} as WebGLRenderer);
    const sync = (effects: ReturnType<typeof createEffect>[]) =>
      post.sync(effects, {
        frameHeight: 1080,
        render: createStarterDocument().render,
        context: { ...context, fps: 30 },
      });
    sync([createEffect('mosaic', { size: 40 })]);
    expect(post.support).toBe(40);
    expect(post.global).toBe(false);
    expect(post.hasFeedback).toBe(false);
    expect(post.feedbackSettle).toBe(0);
    sync([createEffect('mosaic', { size: 40 }), createEffect('kaleidoscope')]);
    expect(post.global).toBe(true);
    sync([createEffect('trail', { persistence: 0.5 })]);
    expect(post.hasFeedback).toBe(true);
    // 0.5^n < 1/400 after ~8.6 frames.
    expect(post.feedbackSettle).toBeCloseTo(Math.log(400) / Math.log(2) / 30, 5);
    const disabled = createEffect('trail');
    disabled.enabled = false;
    sync([disabled]);
    expect(post.hasFeedback).toBe(false);
  });
});
