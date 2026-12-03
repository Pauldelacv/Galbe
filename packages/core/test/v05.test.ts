import { describe, expect, it } from 'vitest';
import {
  createEffect,
  createMediaDocument,
  createStarterDocument,
  defaultEffectParams,
  diffAnimatable,
  EFFECT_CATEGORIES,
  EFFECT_DEFINITIONS,
  EFFECT_PATHS,
  EffectInteraction,
  effectCenterAt,
  effectMotion,
  effectPathOffset,
  effectPhase,
  evaluateScene,
  GalbeDocumentSchema,
  isAnimated,
  isEffectAnimated,
  keyChanges,
  loadDocument,
  springSettled,
  stepSpring,
} from '../src/index.ts';

const NEW_EFFECTS = [
  'liquid',
  'ripple',
  'waves',
  'melt',
  'stretch',
  'lens',
  'kaleidoscope',
  'mirror',
  'pixelSort',
  'risograph',
  'watercolour',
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
  it('adds twenty effects, each in a known category with valid defaults', () => {
    const types = EFFECT_DEFINITIONS.map((definition) => definition.type);
    for (const type of NEW_EFFECTS) expect(types, type).toContain(type);
    expect(new Set(types).size).toBe(types.length);
    expect(EFFECT_DEFINITIONS.length).toBe(32);
    const categories = new Set(EFFECT_CATEGORIES.map((category) => category.id));
    for (const definition of EFFECT_DEFINITIONS) {
      expect(categories.has(definition.category), definition.type).toBe(true);
      const params = defaultEffectParams(definition.type);
      for (const [key, param] of Object.entries(definition.params)) {
        expect(params[key], `${definition.type}.${key}`).toBe(param.default);
        if (param.kind === 'number') {
          expect(param.default).toBeGreaterThanOrEqual(param.min);
          expect(param.default).toBeLessThanOrEqual(param.max);
        }
        if (param.kind === 'select')
          expect(param.options.map((o) => o.value)).toContain(param.default);
      }
      if (definition.animated) expect(definition.params.cycles?.kind).toBe('number');
      const support = definition.support?.(params) ?? 0;
      expect(support).toBeGreaterThanOrEqual(0);
    }
  });

  it('gives centred effects a motion, others none', () => {
    expect(createEffect('glassLens').motion).toEqual({
      center: [0.5, 0.5],
      mode: 'fixed',
      path: 'orbit',
      radius: 0.15,
      cycles: 1,
      spring: { mass: 1, smooth: 0.35, bounce: 0.3 },
    });
    expect(createEffect('grain').motion).toBeUndefined();
    expect(effectMotion(createEffect('grain')).center).toEqual([0.5, 0.5]);
  });

  it('keeps documents without effect motion valid (additive change)', () => {
    const doc = createStarterDocument();
    const raw = JSON.parse(JSON.stringify(doc));
    raw.effects = [{ id: 'a', type: 'vignette', params: {} }];
    const loaded = loadDocument(raw);
    expect(loaded.effects[0]!.motion).toBeUndefined();
    expect(GalbeDocumentSchema.parse(loaded).effects[0]!.enabled).toBe(true);
  });
});

describe('effect time and motion', () => {
  it('computes seamless phases from whole cycles', () => {
    expect(effectPhase(2, 0, 4)).toBe(0);
    expect(effectPhase(2, 1, 4)).toBeCloseTo(0.5);
    expect(effectPhase(2, 4, 4)).toBeCloseTo(0);
    expect(effectPhase(-1, 1, 4)).toBeCloseTo(0.75);
    expect(effectPhase(0, 3, 4)).toBe(0);
  });

  it('loops every auto path exactly', () => {
    for (const path of EFFECT_PATHS) {
      const a = effectPathOffset(path, 0);
      const b = effectPathOffset(path, 1);
      expect(a[0]).toBeCloseTo(b[0], 9);
      expect(a[1]).toBeCloseTo(b[1], 9);
      for (let i = 0; i <= 20; i++) {
        const [x, y] = effectPathOffset(path, i / 20);
        expect(Math.abs(x)).toBeLessThanOrEqual(1.0001);
        expect(Math.abs(y)).toBeLessThanOrEqual(1.0001);
      }
    }
  });

  it('moves auto centres in evaluateScene and leaves the source untouched', () => {
    const doc = createStarterDocument();
    const effect = createEffect('ripple', {}, { mode: 'auto', path: 'orbit', radius: 0.2 });
    doc.effects.push(effect);
    const quarter = evaluateScene(doc, doc.animation.duration / 4).doc;
    const centre = quarter.effects[0]!.motion!.center;
    // A quarter of an orbit: straight down by the radius (y grows downwards).
    expect(centre[0]).toBeCloseTo(0.5, 6);
    expect(centre[1]).toBeCloseTo(0.7, 6);
    expect(doc.effects[0]!.motion!.center).toEqual([0.5, 0.5]);
    // Horizontal travel is measured in frame heights too.
    doc.frame = { preset: '16:9', width: 1920, height: 1080 };
    const start = evaluateScene(doc, 0).doc.effects[0]!.motion!.center;
    expect(start[0]).toBeCloseTo(0.5 + 0.2 * (1080 / 1920), 6);
    expect(effectCenterAt(effect.motion!, 0, 4, 1)).toEqual([0.7, 0.5]);
  });

  it('keys and evaluates effect centres like any other value', () => {
    const doc = createStarterDocument();
    const effect = createEffect('glassLens');
    doc.effects.push(effect);
    const after = structuredClone(doc);
    after.effects[0]!.motion!.center = [0.2, 0.3];
    const changes = diffAnimatable(doc, after);
    expect(changes.map((change) => change.path)).toEqual([
      `effects.${effect.id}.motion.center.0`,
      `effects.${effect.id}.motion.center.1`,
    ]);
    keyChanges(after.animation, changes, 2, true);
    const evaluated = evaluateScene(after, 1).doc.effects[0]!.motion!.center;
    expect(evaluated[0]).toBeGreaterThan(0.2);
    expect(evaluated[0]).toBeLessThan(0.5);
  });

  it('counts flowing effects and auto centres as animation', () => {
    const doc = createStarterDocument();
    expect(isAnimated(doc)).toBe(false);
    doc.effects.push(createEffect('liquid', { cycles: 0 }));
    expect(isAnimated(doc)).toBe(false);
    doc.effects[0]!.params.cycles = 2;
    expect(isEffectAnimated(doc.effects[0]!)).toBe(true);
    expect(isAnimated(doc)).toBe(true);
    doc.effects[0]!.enabled = false;
    expect(isAnimated(doc)).toBe(false);
    doc.effects.push(createEffect('vignette', {}, { mode: 'auto' }));
    expect(isAnimated(doc)).toBe(true);
    doc.effects[1]!.motion!.mode = 'pointer';
    expect(isAnimated(doc)).toBe(false);
  });
});

describe('springs and pointer interaction', () => {
  const spring = { mass: 1, smooth: 0.35, bounce: 0.3 };

  it('reaches its target, overshooting only with bounce', () => {
    const run = (bounce: number) => {
      let state = { x: 0, y: 0, vx: 0, vy: 0 };
      let peak = 0;
      for (let i = 0; i < 240; i++) {
        state = stepSpring(state, [1, 0], { ...spring, bounce }, 1 / 60);
        peak = Math.max(peak, state.x);
      }
      return { state, peak };
    };
    const firm = run(0);
    expect(firm.peak).toBeLessThanOrEqual(1.0001);
    expect(springSettled(firm.state, [1, 0], 1e-3)).toBe(true);
    const bouncy = run(0.8);
    expect(bouncy.peak).toBeGreaterThan(1.2);
  });

  it('is independent of the frame rate', () => {
    let a = { x: 0, y: 0, vx: 0, vy: 0 };
    let b = { ...a };
    for (let i = 0; i < 30; i++) a = stepSpring(a, [1, 1], spring, 1 / 30);
    for (let i = 0; i < 120; i++) b = stepSpring(b, [1, 1], spring, 1 / 120);
    expect(a.x).toBeCloseTo(b.x, 2);
  });

  it('heavier springs are slower', () => {
    const at = (mass: number) =>
      stepSpring({ x: 0, y: 0, vx: 0, vy: 0 }, [1, 0], { ...spring, mass }, 0.1).x;
    expect(at(4)).toBeLessThan(at(1));
  });

  it('follows the pointer and returns to rest when it leaves', () => {
    const effect = createEffect('glassLens', {}, { mode: 'pointer', spring: { smooth: 0 } });
    const interaction = new EffectInteraction();
    interaction.move([0.9, 0.1]);
    let frame = interaction.step([effect], 0);
    expect(frame.centers.get(effect.id)).toEqual([0.5, 0.5]);
    for (let i = 0; i < 60; i++) frame = interaction.step([effect], 1 / 60);
    expect(frame.centers.get(effect.id)![0]).toBeCloseTo(0.9, 3);
    expect(frame.active).toBe(false);
    interaction.move(null);
    frame = interaction.step([effect], 1 / 60);
    expect(frame.active).toBe(true);
    for (let i = 0; i < 60; i++) frame = interaction.step([effect], 1 / 60);
    expect(frame.centers.get(effect.id)![1]).toBeCloseTo(0.5, 3);
  });

  it('grabs drag effects near their centre only, and springs back on release', () => {
    const effect = createEffect('ripple', {}, { mode: 'drag', center: [0.3, 0.3] });
    const interaction = new EffectInteraction();
    expect(interaction.press([0.9, 0.9], [effect], 1)).toBe(false);
    interaction.release();
    expect(interaction.press([0.32, 0.31], [effect], 1)).toBe(true);
    expect(interaction.grabbing).toBe(true);
    interaction.move([0.62, 0.61]);
    let frame = interaction.step([effect], 0);
    for (let i = 0; i < 90; i++) frame = interaction.step([effect], 1 / 60);
    // Keeps the grab offset: the centre moved by the pointer's travel.
    expect(frame.centers.get(effect.id)![0]).toBeCloseTo(0.6, 2);
    interaction.release();
    for (let i = 0; i < 120; i++) frame = interaction.step([effect], 1 / 60);
    expect(frame.centers.get(effect.id)![0]).toBeCloseTo(0.3, 3);
    // Disabled or fixed effects are ignored.
    const fixed = createEffect('ripple');
    expect(interaction.step([fixed], 1 / 60).centers.size).toBe(0);
  });
});

describe('image and video projects', () => {
  it('sizes the frame to the source and uses it as the background', () => {
    const image = createMediaDocument({
      kind: 'image',
      uri: `asset:${'a'.repeat(32)}`,
      width: 1600,
      height: 900,
      name: 'Photo',
    });
    expect(image.frame).toEqual({ preset: 'custom', width: 1600, height: 900 });
    expect(image.background).toMatchObject({ type: 'image', image: `asset:${'a'.repeat(32)}` });
    expect(image.nodes).toEqual([]);
    expect(image.name).toBe('Photo');
    expect(isAnimated(image)).toBe(false);

    const square = createMediaDocument({
      kind: 'image',
      uri: `asset:${'b'.repeat(32)}`,
      width: 1080,
      height: 1080,
    });
    expect(square.frame.preset).toBe('1:1');
  });

  it('caps huge sources and takes a video’s duration', () => {
    const video = createMediaDocument({
      kind: 'video',
      uri: `asset:${'c'.repeat(32)}`,
      width: 12000,
      height: 6000,
      duration: 7.25,
    });
    expect(video.frame.width).toBe(8192);
    expect(video.frame.height).toBe(4096);
    expect(video.animation.duration).toBe(7.25);
    expect(video.background.type).toBe('video');
    expect(isAnimated(video)).toBe(true);
  });
});
