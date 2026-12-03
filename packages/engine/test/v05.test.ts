import {
  createEffect,
  EFFECT_DEFINITIONS,
  type EffectSpec,
  resolveEffectMotion,
} from '@galbe/core';
import { describe, expect, it } from 'vitest';
import { EffectInteraction, stepSpring } from '../src/effects/effectMotion.ts';
import { hasEffectImplementation, prerollSceneTime } from '../src/effects/PostStack.ts';
import { trailStep, viewKey } from '../src/effects/trail.ts';

const withMode = (spec: EffectSpec, mode: 'pointer' | 'drag' | 'auto' | 'static') => {
  spec.motion = { ...resolveEffectMotion(spec), mode };
  return spec;
};

describe('v0.5 effect registry', () => {
  it('implements all 32 effects', () => {
    expect(EFFECT_DEFINITIONS).toHaveLength(32);
    for (const definition of EFFECT_DEFINITIONS)
      expect(hasEffectImplementation(definition.type), definition.type).toBe(true);
  });
});

describe('springs', () => {
  it('reaches the target, smooth without overshoot and bouncy with it', () => {
    const run = (bounce: number) => {
      let state = { x: 0, y: 0, vx: 0, vy: 0 };
      let max = 0;
      for (let i = 0; i < 180; i++) {
        state = stepSpring(state, [1, 0], 1 / 60, { mass: 1, bounce });
        max = Math.max(max, state.x);
      }
      return { state, max };
    };
    const smooth = run(0);
    expect(smooth.state.x).toBeCloseTo(1, 3);
    expect(smooth.max).toBeLessThanOrEqual(1 + 1e-6);
    const bouncy = run(0.8);
    expect(bouncy.state.x).toBeCloseTo(1, 2);
    expect(bouncy.max).toBeGreaterThan(1.2);
  });

  it('does not depend on the frame rate', () => {
    let a = { x: 0, y: 0, vx: 0, vy: 0 };
    let b = { ...a };
    for (let i = 0; i < 30; i++) a = stepSpring(a, [1, 1], 1 / 30, { mass: 2, bounce: 0.4 });
    for (let i = 0; i < 120; i++) b = stepSpring(b, [1, 1], 1 / 120, { mass: 2, bounce: 0.4 });
    expect(a.x).toBeCloseTo(b.x, 6);
    expect(a.vy).toBeCloseTo(b.vy, 6);
  });

  it('lags more with a heavier mass', () => {
    const after = (mass: number) =>
      stepSpring({ x: 0, y: 0, vx: 0, vy: 0 }, [1, 0], 0.1, { mass, bounce: 0 }).x;
    expect(after(4)).toBeLessThan(after(0.5));
  });
});

describe('effect interaction', () => {
  const context = { aspect: 1, time: 0 };

  it('follows the pointer in pointer mode and returns to rest when it leaves', () => {
    const lens = withMode(createEffect('glassLens'), 'pointer');
    lens.center = [0.5, 0.5];
    const interaction = new EffectInteraction();
    expect(EffectInteraction.interactive([lens])).toBe(true);
    expect(EffectInteraction.draggable([lens])).toBe(false);
    interaction.pointer = [0.9, 0.2];
    for (let i = 0; i < 240; i++) interaction.update(1 / 60, [lens], context);
    const followed = interaction.placements.get(lens.id)!.center;
    expect(followed[0]).toBeCloseTo(0.9, 3);
    expect(followed[1]).toBeCloseTo(0.2, 3);
    interaction.pointer = null;
    let moving = true;
    for (let i = 0; i < 600 && moving; i++) moving = interaction.update(1 / 60, [lens], context);
    expect(moving).toBe(false);
    expect(interaction.placements.get(lens.id)!.center).toEqual([0.5, 0.5]);
  });

  it('follows only while pressed in drag mode', () => {
    const ripple = withMode(createEffect('ripple'), 'drag');
    const interaction = new EffectInteraction();
    expect(EffectInteraction.draggable([ripple])).toBe(true);
    interaction.pointer = [0.1, 0.1];
    for (let i = 0; i < 120; i++) interaction.update(1 / 60, [ripple], context);
    expect(interaction.placements.get(ripple.id)!.center).toEqual([0.5, 0.5]);
    interaction.pressed = true;
    for (let i = 0; i < 240; i++) interaction.update(1 / 60, [ripple], context);
    expect(interaction.placements.get(ripple.id)!.center[0]).toBeCloseTo(0.1, 3);
  });

  it('ignores static, auto, disabled and uncentred effects, and forgets removed ones', () => {
    const interaction = new EffectInteraction();
    const still = createEffect('glassLens');
    const auto = withMode(createEffect('ripple'), 'auto');
    const grain = withMode(createEffect('grain'), 'pointer');
    const off = withMode(createEffect('liquid'), 'pointer');
    off.enabled = false;
    expect(EffectInteraction.interactive([still, auto, grain, off])).toBe(false);
    interaction.update(1 / 60, [still, auto, grain, off], context);
    expect(interaction.placements.size).toBe(0);
    const lens = withMode(createEffect('glassLens'), 'pointer');
    interaction.update(1 / 60, [lens], context);
    expect(interaction.placements.size).toBe(1);
    interaction.update(1 / 60, [], context);
    expect(interaction.placements.size).toBe(0);
  });

  it('reports a velocity while moving (for effects that react to it)', () => {
    const liquid = withMode(createEffect('liquid'), 'pointer');
    const interaction = new EffectInteraction();
    interaction.update(1 / 60, [liquid], context);
    interaction.pointer = [1, 0.5];
    interaction.update(1 / 60, [liquid], context);
    interaction.update(1 / 60, [liquid], context);
    expect(interaction.placements.get(liquid.id)!.velocity[0]).toBeGreaterThan(0);
  });
});

describe('trail continuity', () => {
  const timing = { time: 0, fps: 30, duration: 4, loop: true };

  it('continues only on the next frames', () => {
    expect(trailStep(1, 1 + 1 / 30, timing)).toBeCloseTo(1);
    expect(trailStep(1, 1 + 1 / 60, timing)).toBeCloseTo(0.5);
    expect(trailStep(1, 1, timing)).toBe(0);
    expect(trailStep(1, 1.5, timing)).toBeNull();
    expect(trailStep(1, 0.9, timing)).toBeNull();
    expect(trailStep(Number.NaN, 1, timing)).toBeNull();
  });

  it('wraps around a looping timeline, not a one-shot one', () => {
    expect(trailStep(4 - 1 / 30, 0, timing)).toBeCloseTo(1);
    expect(trailStep(4 - 1 / 30, 0, { ...timing, loop: false })).toBeNull();
    // Pre-roll times before the start continue into frame 0.
    expect(trailStep(-1 / 30, 0, timing)).toBeCloseTo(1);
  });

  it('maps pre-roll times onto the timeline', () => {
    const loop = { duration: 4, loop: true };
    expect(prerollSceneTime(-0.5, loop)).toBeCloseTo(3.5);
    expect(prerollSceneTime(1.2, loop)).toBeCloseTo(1.2);
    expect(prerollSceneTime(-0.5, { duration: 4, loop: false })).toBe(0);
  });

  it('keys history by view, so every export tile has its own', () => {
    const base = { fullWidth: 100, fullHeight: 80, offsetX: 0, offsetY: 0, width: 50, height: 80 };
    expect(viewKey({ ...base, pxScale: 1 })).not.toBe(
      viewKey({ ...base, offsetX: 50, pxScale: 1 }),
    );
  });
});
