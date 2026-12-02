import { describe, expect, it } from 'vitest';
import {
  createDocument,
  createEffect,
  createMediaDocument,
  EFFECT_CATEGORIES,
  EFFECT_DEFINITIONS,
  type EffectSpec,
  effectIsAnimated,
  effectPlacement,
  evaluateScene,
  GalbeDocumentSchema,
  isAnimated,
  loopRate,
  motionPathOffset,
  resolveEffectMotion,
  resolveEffectParams,
} from '../src/index.ts';

const NEW_EFFECTS = [
  'liquid',
  'ripple',
  'waves',
  'melt',
  'stretch',
  'lensDistortion',
  'kaleidoscope',
  'mirror',
  'pixelSort',
  'risograph',
  'watercolor',
  'oilPaint',
  'toon',
  'crt',
  'mosaic',
  'trail',
  'gradientMap',
  'tiltShift',
  'gridRepeat',
  'glassLens',
];

describe('v0.5 effect definitions', () => {
  it('defines the twenty new effects, each in a known category', () => {
    const types = new Set(EFFECT_DEFINITIONS.map((definition) => definition.type));
    for (const type of NEW_EFFECTS) expect(types.has(type), type).toBe(true);
    expect(EFFECT_DEFINITIONS.length).toBe(32);
    const categories = new Set(EFFECT_CATEGORIES.map((category) => category.id));
    for (const definition of EFFECT_DEFINITIONS)
      expect(categories.has(definition.category), definition.type).toBe(true);
  });

  it('gives every param a default inside its range, and animated effects a speed', () => {
    for (const definition of EFFECT_DEFINITIONS) {
      for (const [key, param] of Object.entries(definition.params)) {
        if (param.kind !== 'number') continue;
        expect(param.default, `${definition.type}.${key}`).toBeGreaterThanOrEqual(param.min);
        expect(param.default, `${definition.type}.${key}`).toBeLessThanOrEqual(param.max);
      }
      if (definition.animated)
        expect(definition.params.speed?.kind, definition.type).toBe('number');
      for (const key of Object.keys(definition.showIf ?? {}))
        expect(definition.params[key], `${definition.type} showIf ${key}`).toBeDefined();
    }
  });

  it('keeps v0.4 effects (no centre, no motion) valid and unchanged', () => {
    const doc = createDocument();
    doc.effects.push({ id: 'a', type: 'vignette', enabled: true, params: { darkness: 0.4 } });
    const parsed = GalbeDocumentSchema.parse(JSON.parse(JSON.stringify(doc)));
    expect(parsed.effects[0]).toEqual({
      id: 'a',
      type: 'vignette',
      enabled: true,
      params: { darkness: 0.4 },
    });
    expect(resolveEffectMotion(parsed.effects[0]!).mode).toBe('static');
  });

  it('fills partial motion settings with defaults', () => {
    const spec = createEffect('ripple');
    spec.motion = { mode: 'pointer' } as EffectSpec['motion'];
    const parsed = GalbeDocumentSchema.parse({ ...createDocument(), effects: [spec] });
    expect(parsed.effects[0]!.motion).toMatchObject({ mode: 'pointer', mass: 1, bounce: 0.3 });
  });

  it('coerces select params of new effects', () => {
    const params = resolveEffectParams({ type: 'mosaic', params: { shape: 'stars', size: 9999 } });
    expect(params.shape).toBe('hexagons');
    expect(params.size).toBe(400);
  });
});

describe('effect motion', () => {
  it('rounds rates to whole cycles per loop', () => {
    expect(loopRate(0.3, { duration: 4, loop: true })).toBeCloseTo(0.25);
    expect(loopRate(0.05, { duration: 4, loop: true })).toBeCloseTo(0.25); // at least one
    expect(loopRate(0.3, { duration: 4, loop: false })).toBe(0.3);
    expect(loopRate(0, { duration: 4, loop: true })).toBe(0);
  });

  it('closes every auto path after one cycle', () => {
    for (const path of ['orbit', 'sway', 'bob', 'figure8', 'drift'] as const) {
      const [x0, y0] = motionPathOffset(path, 0);
      const [x1, y1] = motionPathOffset(path, 1);
      expect(x1).toBeCloseTo(x0, 9);
      expect(y1).toBeCloseTo(y0, 9);
      // Bounded by about one radius.
      for (let c = 0; c < 1; c += 0.05) {
        const [x, y] = motionPathOffset(path, c);
        expect(Math.hypot(x, y)).toBeLessThan(1.6);
      }
    }
  });

  it('places static, auto and interactive centres deterministically', () => {
    const spec = createEffect('glassLens');
    spec.center = [0.3, 0.6];
    const context = { aspect: 2, animation: { duration: 4, loop: true } };
    expect(effectPlacement(spec, 1.3, context)).toEqual({ center: [0.3, 0.6], velocity: [0, 0] });

    spec.motion = resolveEffectMotion({ motion: { ...resolveEffectMotion({}), mode: 'auto' } });
    spec.motion.radius = 0.2;
    spec.motion.speed = 0.25;
    const start = effectPlacement(spec, 0, context);
    // Orbit: starts to the right of the centre, a radius in frame heights (halved in x for 2:1).
    expect(start.center[0]).toBeCloseTo(0.3 + 0.1);
    expect(start.center[1]).toBeCloseTo(0.6);
    // Moving downwards at 2π·r·rate frame heights per second.
    expect(start.velocity[1]).toBeCloseTo(2 * Math.PI * 0.2 * 0.25, 3);
    const end = effectPlacement(spec, 4, context);
    expect(end.center[0]).toBeCloseTo(start.center[0], 9);
    expect(end.center[1]).toBeCloseTo(start.center[1], 9);
    expect(effectPlacement(spec, 1.7, context)).toEqual(effectPlacement(spec, 1.7, context));

    // Pointer and drag are live interactions: exports see the rest centre.
    spec.motion.mode = 'pointer';
    expect(effectPlacement(spec, 1, context).center).toEqual([0.3, 0.6]);
  });

  it('counts animated effects as animation', () => {
    const doc = createDocument();
    expect(isAnimated(doc)).toBe(false);
    doc.effects.push(createEffect('mosaic'));
    expect(isAnimated(doc)).toBe(false);
    const waves = createEffect('waves');
    doc.effects.push(waves);
    expect(effectIsAnimated(waves)).toBe(true);
    expect(isAnimated(doc)).toBe(true);
    waves.params.speed = 0;
    expect(isAnimated(doc)).toBe(false);
    const lens = createEffect('glassLens');
    lens.motion = { ...resolveEffectMotion({}), mode: 'auto' };
    doc.effects.push(lens);
    expect(isAnimated(doc)).toBe(true);
    lens.enabled = false;
    expect(isAnimated(doc)).toBe(false);
  });

  it('keyframes an effect centre like any other value', () => {
    const doc = createDocument();
    const lens = createEffect('glassLens');
    lens.center = [0.2, 0.5];
    doc.effects.push(lens);
    doc.animation.tracks.push({
      id: 't',
      path: `effects.${lens.id}.center.0`,
      enabled: true,
      keyframes: [
        { id: 'k1', time: 0, value: 0.2, easing: 'linear' },
        { id: 'k2', time: 2, value: 0.8, easing: 'linear' },
      ],
    });
    expect(evaluateScene(doc, 1).doc.effects[0]!.center).toEqual([0.5, 0.5]);
    expect(lens.center).toEqual([0.2, 0.5]);
  });
});

describe('media projects', () => {
  it('takes the size of an image and nothing else', () => {
    const doc = createMediaDocument({
      name: 'Photo',
      kind: 'image',
      uri: `asset:${'a'.repeat(32)}`,
      width: 3024,
      height: 4032,
    });
    expect(doc.frame).toEqual({ preset: 'custom', width: 3024, height: 4032 });
    expect(doc.background).toMatchObject({
      type: 'image',
      image: `asset:${'a'.repeat(32)}`,
      fit: 'cover',
    });
    expect(doc.nodes).toEqual([]);
    expect(doc.environment.hdri).toBeNull();
    expect(GalbeDocumentSchema.safeParse(doc).success).toBe(true);
  });

  it('takes the size and length of a video', () => {
    const doc = createMediaDocument({
      name: 'Clip',
      kind: 'video',
      uri: `asset:${'b'.repeat(32)}`,
      width: 1920,
      height: 1080,
      duration: 7.4321,
    });
    expect(doc.frame).toMatchObject({ width: 1920, height: 1080 });
    expect(doc.background).toMatchObject({ type: 'video', video: `asset:${'b'.repeat(32)}` });
    expect(doc.animation.duration).toBeCloseTo(7.432);
  });

  it('scales sources past the frame limit down, and clamps odd durations', () => {
    const big = createMediaDocument({
      name: 'Huge',
      kind: 'image',
      uri: `asset:${'c'.repeat(32)}`,
      width: 40000,
      height: 20000,
    });
    expect(big.frame).toMatchObject({ width: 16384, height: 8192 });
    const endless = createMediaDocument({
      name: 'Stream',
      kind: 'video',
      uri: `asset:${'d'.repeat(32)}`,
      width: 640,
      height: 360,
      duration: Number.POSITIVE_INFINITY,
    });
    expect(endless.animation.duration).toBe(4);
  });
});
