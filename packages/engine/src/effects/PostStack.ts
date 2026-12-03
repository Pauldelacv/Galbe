import {
  type EffectSpec,
  type EffectStage,
  effectMotion,
  effectPhase,
  getEffectDefinition,
  type RenderSettings,
  resolveEffectParams,
} from '@galbe/core';
import {
  BloomEffect,
  DepthOfFieldEffect,
  type Effect,
  EffectComposer,
  EffectPass,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
} from 'postprocessing';
import {
  type Camera,
  Color,
  type Data3DTexture,
  HalfFloatType,
  NoToneMapping,
  PerspectiveCamera,
  type Scene,
  Vector2,
  type WebGLRenderer,
} from 'three';
import type { BackgroundLayer } from '../background/BackgroundLayer.ts';
import {
  createAdjustEffect,
  createAsciiEffect,
  createBackgroundEffect,
  createChromaticAberrationEffect,
  createDitherEffect,
  createGlitchEffect,
  createGrainEffect,
  createHalftoneEffect,
  createLutEffect,
  createPixelEffect,
  createSanitizeEffect,
  createVignetteEffect,
  type FrameInfo,
  type GalbeEffect,
} from './customEffects.ts';
import {
  createCrtEffect,
  createGlassLensEffect,
  createGradientMapEffect,
  createGridRepeatEffect,
  createKaleidoscopeEffect,
  createLensEffect,
  createLiquidEffect,
  createMeltEffect,
  createMirrorEffect,
  createMosaicEffect,
  createOilPaintEffect,
  createPixelSortEffect,
  createRippleEffect,
  createRisographEffect,
  createStretchEffect,
  createTiltShiftEffect,
  createToonEffect,
  createWatercolourEffect,
  createWavesEffect,
} from './moreEffects.ts';
import { createTrailEffect, TrailEffect } from './trail.ts';

export type EffectParams = Record<string, number | boolean | string>;

export interface EffectContext {
  /** Camera distance to its target, for auto focus. */
  focusDistance: number;
  /** Resolves a LUT asset URI to a 3D texture (async; null while loading). */
  lut: (uri: string) => Data3DTexture | null;
  /** Timeline time and loop length in seconds (animated effects; default 0 and 1). */
  time?: number;
  duration?: number;
  /** Timeline frames per second (trails fade per frame; default 30). */
  fps?: number;
  /**
   * Live centres of pointer / drag effects by effect id (frame coordinates). Effects not
   * listed use their document centre (already moved along auto paths by evaluateScene).
   */
  centers?: ReadonlyMap<string, readonly [number, number]>;
}

/**
 * An effect implementation. `create` builds the postprocessing effect, `update` applies
 * params each sync (cheap: uniforms only). Register more with `registerEffect`.
 */
export interface EffectImplementation {
  create(camera: Camera): Effect;
  update(
    effect: Effect,
    params: EffectParams,
    frame: FrameInfo,
    context: EffectContext,
    spec: EffectSpec,
  ): void;
}

const registry = new Map<string, EffectImplementation>();

export function registerEffect(type: string, implementation: EffectImplementation): void {
  registry.set(type, implementation);
}

export function hasEffectImplementation(type: string): boolean {
  return registry.has(type);
}

export function getEffectImplementation(type: string): EffectImplementation | undefined {
  return registry.get(type);
}

/** A select param's value as the index of its option (how shaders receive choices). */
function optionIndex(type: string, key: string, value: string): number | null {
  const param = getEffectDefinition(type)?.params[key];
  if (param?.kind !== 'select') return null;
  return Math.max(
    0,
    param.options.findIndex((option) => option.value === value),
  );
}

/** Centre and phase of an effect at the context's time (v0.5 effect motion). */
function applyMotion(
  target: GalbeEffect,
  spec: EffectSpec,
  params: EffectParams,
  context: EffectContext,
): void {
  const center = context.centers?.get(spec.id) ?? effectMotion(spec).center;
  const cycles = typeof params.cycles === 'number' ? params.cycles : 0;
  target.setMotion(center, effectPhase(cycles, context.time ?? 0, context.duration ?? 1));
}

/** Copies params onto a GalbeEffect's uniforms (selects become option indices). */
function galbe(
  factory: () => GalbeEffect,
  rename: Record<string, string> = {},
): EffectImplementation {
  return {
    create: factory,
    update(effect, params, frame, context, spec) {
      const target = effect as GalbeEffect;
      target.setFrame(frame);
      applyMotion(target, spec, params, context);
      for (const [key, value] of Object.entries(params)) {
        const index = typeof value === 'string' ? optionIndex(spec.type, key, value) : null;
        target.set(rename[key] ?? key, index ?? value);
      }
    },
  };
}

registerEffect('bloom', {
  create: () => new BloomEffect({ mipmapBlur: true, levels: 8 }),
  update(effect, p) {
    const bloom = effect as BloomEffect;
    bloom.intensity = Number(p.intensity);
    bloom.luminanceMaterial.threshold = Number(p.threshold);
    bloom.luminanceMaterial.smoothing = Number(p.smoothing);
    bloom.mipmapBlurPass.radius = Number(p.radius);
  },
});

registerEffect('dof', {
  create: (camera) => new DepthOfFieldEffect(camera, { resolutionScale: 0.5 }),
  update(effect, p, frame, context) {
    const dof = effect as DepthOfFieldEffect;
    const cocMaterial = dof.cocMaterial;
    cocMaterial.focusDistance = p.autoFocus ? context.focusDistance : Number(p.focusDistance);
    cocMaterial.focusRange = Number(p.focusRange);
    // Bokeh is defined in document pixels; the blur kernel works at half resolution.
    dof.bokehScale = (Number(p.bokeh) * frame.pxScale) / 4;
  },
});

registerEffect('adjust', galbe(createAdjustEffect));
registerEffect('chromaticAberration', galbe(createChromaticAberrationEffect));
registerEffect('vignette', galbe(createVignetteEffect));
registerEffect('grain', galbe(createGrainEffect));
registerEffect('pixel', galbe(createPixelEffect));
registerEffect('halftone', galbe(createHalftoneEffect, { mix: 'mix_' }));
registerEffect('dither', galbe(createDitherEffect));
registerEffect('ascii', galbe(createAsciiEffect));
registerEffect('glitch', galbe(createGlitchEffect));
// v0.5
registerEffect('liquid', galbe(createLiquidEffect));
registerEffect('ripple', galbe(createRippleEffect));
registerEffect('waves', galbe(createWavesEffect, { cross: 'cross_' }));
registerEffect('melt', galbe(createMeltEffect));
registerEffect('stretch', galbe(createStretchEffect));
registerEffect('lens', galbe(createLensEffect));
registerEffect('kaleidoscope', galbe(createKaleidoscopeEffect));
registerEffect('mirror', galbe(createMirrorEffect));
registerEffect('gridRepeat', galbe(createGridRepeatEffect));
registerEffect('mosaic', galbe(createMosaicEffect));
registerEffect('pixelSort', galbe(createPixelSortEffect, { length: 'length_' }));
registerEffect('risograph', galbe(createRisographEffect));
registerEffect('watercolour', galbe(createWatercolourEffect));
registerEffect('oilPaint', galbe(createOilPaintEffect, { texture: 'texture_' }));
registerEffect('toon', galbe(createToonEffect));
registerEffect('crt', galbe(createCrtEffect));
registerEffect('gradientMap', galbe(createGradientMapEffect, { mix: 'mix_' }));
registerEffect('tiltShift', galbe(createTiltShiftEffect));
registerEffect('glassLens', galbe(createGlassLensEffect));
registerEffect('trail', {
  create: createTrailEffect,
  update(effect, params, frame, context, spec) {
    const trail = effect as TrailEffect;
    trail.setFrame(frame);
    applyMotion(trail, spec, params, context);
    trail.params = {
      persistence: Number(params.persistence),
      blend: String(params.blend),
      zoom: Number(params.zoom),
      driftX: Number(params.driftX),
      driftY: Number(params.driftY),
      tint: String(params.tint),
    };
  },
});
registerEffect('lut', {
  create: () => createLutEffect(null),
  update(effect, p, frame, context) {
    const lut = effect as GalbeEffect;
    lut.setFrame(frame);
    const texture = context.lut(String(p.lut));
    lut.set('lut', texture);
    lut.set('lutSize', texture?.image.width ?? 2);
    lut.set('intensity', texture ? Number(p.intensity) : 0);
  },
});

const TONE_MODES: Record<RenderSettings['toneMapping'], number> = {
  neutral: ToneMappingMode.NEUTRAL,
  agx: ToneMappingMode.AGX,
  aces: ToneMappingMode.ACES_FILMIC,
  none: ToneMappingMode.LINEAR,
};

interface Slot {
  spec: EffectSpec;
  effect: Effect;
  implementation: EffectImplementation;
  stage: EffectStage;
}

export interface PostRenderView {
  fullWidth: number;
  fullHeight: number;
  offsetX: number;
  offsetY: number;
}

/** A rectangle as fractions of the output (0,0 top-left). */
export interface FrameRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Trails fade below this share of their first value before a still image is "settled". */
const FEEDBACK_EPSILON = 1 / 400;

/**
 * The post-processing stack: scene → HDR effects (bloom, DOF) → tone mapping → display
 * effects, each display effect in its own pass so they can sample their neighbours. When
 * no effect is enabled, `active` is false and hosts render directly (zero overhead).
 */
export class PostStack {
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  // Passes dispose their effects, so these are recreated on every rebuild.
  private toneMapping = new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL });
  private background: GalbeEffect;
  private sanitize = createSanitizeEffect();
  private toneMode: number = ToneMappingMode.NEUTRAL;
  private slots: Slot[] = [];
  private passes: (EffectPass | RenderPass)[] = [];
  private signature = '';
  private effects: EffectSpec[] = [];
  private frameHeight = 1080;
  private context: EffectContext = { focusDistance: 7, lut: () => null };
  private frameRect: FrameRect | null = null;
  private feedback = { dt: 0, reset: true };
  private readonly size = new Vector2();
  private pixelRatio = 0;
  private scene: Scene | null = null;
  private camera: Camera | null = null;

  /**
   * `layer`: the scene's gradient / media background; with effects on, it is composited
   * after tone mapping (like a flat colour) instead of being drawn in the scene.
   */
  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly layer?: BackgroundLayer,
  ) {
    this.background = createBackgroundEffect(layer?.uniforms);
  }

  get active(): boolean {
    return this.effects.some(
      (effect) => effect.enabled && registry.has(effect.type) && getEffectDefinition(effect.type),
    );
  }

  private get enabled(): EffectSpec[] {
    return this.effects.filter(
      (effect) => effect.enabled && registry.has(effect.type) && getEffectDefinition(effect.type),
    );
  }

  /**
   * Spatial support of the stack in document pixels (for export tile padding): how far
   * an output pixel can read from. Infinity when an effect reads the whole frame (lens,
   * kaleidoscope, trails…): such stacks are rendered in one tile (see `global`).
   */
  get support(): number {
    let support = 0;
    for (const effect of this.enabled) {
      const definition = getEffectDefinition(effect.type)!;
      if (definition.support)
        support = Math.max(support, definition.support(resolveEffectParams(effect)));
    }
    return support;
  }

  /** True when an effect reads the whole frame: tiled renders would show seams. */
  get global(): boolean {
    return this.support === Number.POSITIVE_INFINITY;
  }

  /** True when an enabled effect keeps an image between frames (trails). */
  get hasFeedback(): boolean {
    return this.enabled.some((effect) => !!getEffectDefinition(effect.type)!.feedback);
  }

  /**
   * Seconds a trail needs to fade out once the image stops changing (hosts keep
   * rendering that long so the still frame ends clean). 0 without feedback.
   */
  get feedbackSettle(): number {
    const fps = this.context.fps ?? 30;
    let frames = 0;
    for (const effect of this.enabled) {
      const keep = getEffectDefinition(effect.type)!.feedback?.(resolveEffectParams(effect)) ?? 0;
      if (keep > 0)
        frames = Math.max(frames, Math.log(FEEDBACK_EPSILON) / Math.log(Math.min(keep, 0.995)));
    }
    return frames / fps;
  }

  /** The next render moves trails `dt` seconds forward (several calls add up). */
  stepFeedback(dt: number): void {
    this.feedback.dt += Math.max(0, dt);
  }

  /** The next render starts trails afresh (no history). */
  resetFeedback(): void {
    this.feedback = { dt: 0, reset: true };
  }

  sync(
    effects: readonly EffectSpec[],
    options: {
      frameHeight: number;
      render: RenderSettings;
      context: EffectContext;
      /** Where the document frame sits in the output (embeds); default: all of it. */
      frameRect?: FrameRect | null;
    },
  ): void {
    this.effects = [...effects];
    this.frameHeight = options.frameHeight;
    this.context = options.context;
    this.frameRect = options.frameRect ?? null;
    this.toneMode = TONE_MODES[options.render.toneMapping];
    this.toneMapping.mode = this.toneMode;
  }

  private ensure(scene: Scene, camera: Camera): EffectComposer {
    const enabled = this.enabled;
    const ordered = [
      ...enabled.filter((e) => getEffectDefinition(e.type)!.stage === 'hdr'),
      ...enabled.filter((e) => getEffectDefinition(e.type)!.stage === 'display'),
    ];
    const signature = ordered.map((effect) => `${effect.id}:${effect.type}`).join('|');
    if (
      !this.composer ||
      signature !== this.signature ||
      scene !== this.scene ||
      camera !== this.camera
    ) {
      this.rebuild(ordered, scene, camera);
      this.signature = signature;
      this.scene = scene;
      this.camera = camera;
    } else {
      const byId = new Map(ordered.map((spec) => [spec.id, spec]));
      for (const slot of this.slots) slot.spec = byId.get(slot.spec.id) ?? slot.spec;
    }
    return this.composer!;
  }

  private rebuild(ordered: EffectSpec[], scene: Scene, camera: Camera): void {
    // A fresh composer each time: removing passes that used the depth texture (DOF)
    // leaves the old buffers unusable. EffectPass.dispose() also disposes its effects.
    for (const pass of this.passes) pass.dispose();
    this.composer?.dispose();
    const composer = new EffectComposer(this.renderer, {
      frameBufferType: HalfFloatType,
      multisampling: Math.min(4, this.renderer.capabilities.maxSamples),
    });
    this.composer = composer;
    this.slots = [];
    this.toneMapping = new ToneMappingEffect({ mode: this.toneMode as ToneMappingMode });
    this.background = createBackgroundEffect(this.layer?.uniforms);
    this.sanitize = createSanitizeEffect();
    this.renderPass = new RenderPass(scene, camera);
    composer.addPass(this.renderPass);
    this.passes = [this.renderPass];
    for (const spec of ordered) {
      const implementation = registry.get(spec.type)!;
      const effect = implementation.create(camera);
      const stage = getEffectDefinition(spec.type)!.stage;
      this.slots.push({ spec, effect, implementation, stage });
    }
    const passes: EffectPass[] = [];
    if (this.slots.some((s) => s.stage === 'hdr'))
      passes.push(new EffectPass(camera, this.sanitize));
    for (const slot of this.slots.filter((s) => s.stage === 'hdr'))
      passes.push(new EffectPass(camera, slot.effect));
    passes.push(new EffectPass(camera, this.toneMapping));
    passes.push(new EffectPass(camera, this.background));
    for (const slot of this.slots.filter((s) => s.stage === 'display'))
      passes.push(new EffectPass(camera, slot.effect));
    for (const pass of passes) composer.addPass(pass);
    this.passes.push(...passes);
    this.pixelRatio = 0; // force a resize
  }

  /**
   * Renders the scene through the stack into the renderer's canvas. `view` describes the
   * tile being rendered when exporting in tiles; it defaults to the whole canvas.
   */
  render(scene: Scene, camera: Camera, view?: PostRenderView): void {
    const composer = this.ensure(scene, camera);
    const size = this.renderer.getSize(new Vector2());
    const pixelRatio = this.renderer.getPixelRatio();
    if (!size.equals(this.size) || pixelRatio !== this.pixelRatio) {
      this.size.copy(size);
      this.pixelRatio = pixelRatio;
      composer.setSize(size.x, size.y, false);
    }
    const buffer = this.renderer.getDrawingBufferSize(new Vector2());
    const fullWidth = view?.fullWidth ?? buffer.x;
    const fullHeight = view?.fullHeight ?? buffer.y;
    const frame: FrameInfo = {
      fullWidth,
      fullHeight,
      offsetX: view?.offsetX ?? 0,
      offsetY: view?.offsetY ?? 0,
      width: buffer.x,
      height: buffer.y,
      pxScale: fullHeight / Math.max(this.frameHeight, 1),
    };
    const rect = this.frameRect;
    if (rect) {
      frame.frameX = rect.x * fullWidth;
      frame.frameY = rect.y * fullHeight;
      frame.frameWidth = rect.width * fullWidth;
      frame.frameHeight = rect.height * fullHeight;
    }
    const feedback = { ...this.feedback, fps: this.context.fps ?? 30 };
    this.feedback = { dt: 0, reset: false };
    for (const slot of this.slots) {
      slot.implementation.update(
        slot.effect,
        resolveEffectParams(slot.spec),
        frame,
        this.context,
        slot.spec,
      );
      if (slot.effect instanceof TrailEffect) slot.effect.feedback = feedback;
    }
    // The background composite works in full-frame coordinates too (gradients, media).
    this.background.setFrame(frame);
    if (camera instanceof PerspectiveCamera) {
      for (const slot of this.slots) {
        if (slot.effect instanceof DepthOfFieldEffect) slot.effect.mainCamera = camera;
      }
    }
    // A colour background is cleared, not shaded: keep it out of tone mapping and effects
    // that read light (bloom), and lay it under the image afterwards.
    const background = scene.background;
    const flat = background instanceof Color;
    const layered = !!this.layer?.active && this.layer.mesh.visible;
    this.background.set('enabled', flat || layered);
    this.background.set('layered', layered);
    if (flat) {
      (this.background.uniforms.get('background')!.value as Color).copy(background);
      scene.background = null;
    }
    if (layered) this.layer!.mesh.visible = false;
    const toneMapping = this.renderer.toneMapping;
    const clearAlpha = this.renderer.getClearAlpha();
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.setClearAlpha(0);
    try {
      composer.render();
    } finally {
      this.renderer.toneMapping = toneMapping;
      this.renderer.setClearAlpha(clearAlpha);
      if (flat) scene.background = background;
      if (layered) this.layer!.mesh.visible = true;
    }
  }

  dispose(): void {
    for (const pass of this.passes) pass.dispose();
    this.passes = [];
    this.slots = [];
    this.composer?.dispose();
    this.composer = null;
    this.signature = '';
  }
}
