import {
  type EffectPlacement,
  type EffectSpec,
  type EffectStage,
  effectPlacement,
  getEffectDefinition,
  loopRate,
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
  type EffectRuntime,
  type FrameInfo,
  type GalbeEffect,
  STILL_RUNTIME,
} from './customEffects.ts';
import {
  createCrtEffect,
  createGlassLensEffect,
  createGradientMapEffect,
  createGridRepeatEffect,
  createKaleidoscopeEffect,
  createLensDistortionEffect,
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
  createWatercolorEffect,
  createWavesEffect,
} from './moreEffects.ts';
import { createTrailEffect, TrailEffect, viewKey } from './trail.ts';

export type EffectParams = Record<string, number | boolean | string>;

export interface EffectTiming {
  duration: number;
  fps: number;
  loop: boolean;
}

export interface EffectContext {
  /** Camera distance to its target, for auto focus. */
  focusDistance: number;
  /** Resolves a LUT asset URI to a 3D texture (async; null while loading). */
  lut: (uri: string) => Data3DTexture | null;
  /** The document's timeline (time-driven and temporal effects). */
  animation?: EffectTiming;
}

/**
 * An effect implementation. `create` builds the postprocessing effect, `update` applies
 * params each frame (cheap: uniforms only). `support` is how far (in document pixels) the
 * effect reads around a pixel, for export tile padding — `Infinity` when it can read
 * anywhere in the frame. Register more with `registerEffect`.
 */
export interface EffectImplementation {
  create(camera: Camera): Effect;
  update(
    effect: Effect,
    params: EffectParams,
    frame: FrameInfo,
    context: EffectContext,
    runtime: EffectRuntime,
  ): void;
  support?(params: EffectParams, frame: { width: number; height: number }): number;
}

const registry = new Map<string, EffectImplementation>();

export function registerEffect(type: string, implementation: EffectImplementation): void {
  registry.set(type, implementation);
}

export function hasEffectImplementation(type: string): boolean {
  return registry.has(type);
}

/** Select params whose shader values are not the option's index. */
const SELECT_VALUES: Record<string, Record<string, number>> = {
  pattern: { bayer2: 2, bayer4: 4, bayer8: 8 },
};

/**
 * Copies params onto a GalbeEffect's uniforms: selects become their option's index (or a
 * `SELECT_VALUES` entry), `rename` maps params whose names GLSL reserves.
 */
function galbe(
  type: string,
  factory: () => GalbeEffect,
  options: {
    rename?: Record<string, string>;
    support?: EffectImplementation['support'];
  } = {},
): EffectImplementation {
  const definition = getEffectDefinition(type);
  return {
    create: factory,
    update(effect, params, frame, _context, runtime) {
      const target = effect as GalbeEffect;
      target.setFrame(frame);
      target.setRuntime(runtime);
      for (const [key, value] of Object.entries(params)) {
        let uniform: unknown = value;
        const param = definition?.params[key];
        if (param?.kind === 'select' && typeof value === 'string') {
          uniform =
            SELECT_VALUES[key]?.[value] ??
            Math.max(
              0,
              param.options.findIndex((option) => option.value === value),
            );
        }
        target.set(options.rename?.[key] ?? key, uniform);
      }
    },
    ...(options.support ? { support: options.support } : {}),
  };
}

const n = (value: unknown): number => Math.abs(Number(value) || 0);

registerEffect('bloom', {
  create: () => new BloomEffect({ mipmapBlur: true, levels: 8 }),
  update(effect, p) {
    const bloom = effect as BloomEffect;
    bloom.intensity = Number(p.intensity);
    bloom.luminanceMaterial.threshold = Number(p.threshold);
    bloom.luminanceMaterial.smoothing = Number(p.smoothing);
    bloom.mipmapBlurPass.radius = Number(p.radius);
  },
  support: () => 160,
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
  support: (p) => n(p.bokeh) * 4,
});

registerEffect('adjust', galbe('adjust', createAdjustEffect));
registerEffect(
  'chromaticAberration',
  galbe('chromaticAberration', createChromaticAberrationEffect, { support: (p) => n(p.amount) }),
);
registerEffect('vignette', galbe('vignette', createVignetteEffect));
registerEffect('grain', galbe('grain', createGrainEffect, { support: (p) => n(p.size) }));
registerEffect('pixel', galbe('pixel', createPixelEffect, { support: (p) => n(p.size) }));
registerEffect(
  'halftone',
  galbe('halftone', createHalftoneEffect, { rename: { mix: 'mix_' }, support: (p) => n(p.size) }),
);
registerEffect('dither', galbe('dither', createDitherEffect, { support: (p) => n(p.pixelSize) }));
registerEffect('ascii', galbe('ascii', createAsciiEffect, { support: (p) => n(p.cell) }));
registerEffect(
  'glitch',
  galbe('glitch', createGlitchEffect, { support: (p) => n(p.block) * 2 + n(p.split) * 2 }),
);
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

// v0.5
const anywhere = () => Number.POSITIVE_INFINITY;
registerEffect('liquid', galbe('liquid', createLiquidEffect, { support: (p) => n(p.amount) * 5 }));
registerEffect('ripple', galbe('ripple', createRippleEffect, { support: (p) => n(p.amplitude) }));
registerEffect('waves', galbe('waves', createWavesEffect, { support: (p) => n(p.amplitude) * 2 }));
registerEffect('melt', galbe('melt', createMeltEffect, { support: (p) => n(p.amount) * 1.6 }));
registerEffect('stretch', galbe('stretch', createStretchEffect, { support: anywhere }));
registerEffect(
  'lensDistortion',
  galbe('lensDistortion', createLensDistortionEffect, { support: anywhere }),
);
registerEffect(
  'glassLens',
  galbe('glassLens', createGlassLensEffect, {
    support: (p, frame) => n(p.radius) * frame.height * (1 + n(p.refraction)),
  }),
);
registerEffect(
  'kaleidoscope',
  galbe('kaleidoscope', createKaleidoscopeEffect, { support: anywhere }),
);
registerEffect('mirror', galbe('mirror', createMirrorEffect, { support: anywhere }));
registerEffect('gridRepeat', galbe('gridRepeat', createGridRepeatEffect, { support: anywhere }));
registerEffect(
  'mosaic',
  galbe('mosaic', createMosaicEffect, { support: (p) => n(p.size) + n(p.gap) }),
);
registerEffect(
  'pixelSort',
  galbe('pixelSort', createPixelSortEffect, {
    rename: { length: 'span' },
    support: (p) => n(p.length) * 1.1,
  }),
);
registerEffect(
  'oilPaint',
  galbe('oilPaint', createOilPaintEffect, { support: (p) => n(p.brush) * 1.5 + 2 }),
);
registerEffect(
  'watercolor',
  galbe('watercolor', createWatercolorEffect, {
    support: (p) => n(p.wash) * 2.5 + n(p.bleed) + 2,
  }),
);
registerEffect('toon', galbe('toon', createToonEffect, { support: (p) => n(p.width) + 1 }));
registerEffect(
  'risograph',
  galbe('risograph', createRisographEffect, {
    support: (p) => n(p.misregistration) + n(p.grainSize),
  }),
);
registerEffect(
  'crt',
  galbe('crt', createCrtEffect, {
    support: (p) => (n(p.curvature) > 0 ? Number.POSITIVE_INFINITY : n(p.line) * 3),
  }),
);
registerEffect(
  'gradientMap',
  galbe('gradientMap', createGradientMapEffect, { rename: { mix: 'mix_' } }),
);
registerEffect(
  'tiltShift',
  galbe('tiltShift', createTiltShiftEffect, { support: (p) => n(p.blur) }),
);
registerEffect('trail', {
  create: createTrailEffect,
  update(effect, p, frame, context) {
    const trail = effect as TrailEffect;
    trail.setFrame(frame);
    const animation = context.animation ?? { duration: 4, fps: 30, loop: true };
    trail.configure(p, { time: frame.time ?? 0, ...animation });
  },
  support: (p) =>
    n(p.zoom) > 0 || n(p.turn) > 0
      ? Number.POSITIVE_INFINITY
      : (n(p.driftX) + n(p.driftY)) * Math.max(1, n(p.length)),
});

/**
 * Where the timeline is for a pre-roll frame at `virtual` time (which can be negative or
 * past the start): wrapped into a looping timeline, held at the start otherwise.
 */
export function prerollSceneTime(
  virtual: number,
  animation: { duration: number; loop: boolean },
): number {
  if (virtual >= 0) return virtual;
  if (animation.loop && animation.duration > 0)
    return ((virtual % animation.duration) + animation.duration) % animation.duration;
  return 0;
}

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
  private time = 0;
  private aspect = 1;
  private frameSize = { width: 1080, height: 1080 };
  private region: FrameInfo['region'];
  private placements: ReadonlyMap<string, EffectPlacement> | undefined;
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

  /**
   * Spatial support of the stack in document pixels (for export tile padding):
   * `Infinity` when an effect can read anywhere in the frame (mirror, kaleidoscope…).
   */
  get support(): number {
    let support = 0;
    for (const effect of this.effects) {
      if (!effect.enabled) continue;
      const implementation = registry.get(effect.type);
      if (!implementation?.support) continue;
      support = Math.max(
        support,
        implementation.support(resolveEffectParams(effect), this.frameSize),
      );
    }
    return support;
  }

  /**
   * Effects of the frame and how to draw them. `time` drives animated effects, auto paths
   * and trails; `placements` overrides the centre of interactive (pointer, drag) effects;
   * `region` is where the document frame lies in the output when it does not fill it.
   */
  sync(
    effects: readonly EffectSpec[],
    options: {
      frameHeight: number;
      render: RenderSettings;
      context: EffectContext;
      /** Document frame size (aspect and frame-relative sizes); defaults to a square. */
      frame?: { width: number; height: number };
      time?: number;
      placements?: ReadonlyMap<string, EffectPlacement>;
      region?: FrameInfo['region'];
    },
  ): void {
    this.effects = [...effects];
    this.frameHeight = options.frameHeight;
    this.context = options.context;
    this.time = options.time ?? 0;
    this.frameSize = options.frame ?? { width: options.frameHeight, height: options.frameHeight };
    this.aspect = this.frameSize.width / Math.max(this.frameSize.height, 1);
    this.placements = options.placements;
    this.region = options.region;
    this.toneMode = TONE_MODES[options.render.toneMapping];
    this.toneMapping.mode = this.toneMode;
  }

  private ordered(): EffectSpec[] {
    const enabled = this.effects.filter(
      (effect) => effect.enabled && registry.has(effect.type) && getEffectDefinition(effect.type),
    );
    return [
      ...enabled.filter((e) => getEffectDefinition(e.type)!.stage === 'hdr'),
      ...enabled.filter((e) => getEffectDefinition(e.type)!.stage === 'display'),
    ];
  }

  private static signatureOf(ordered: readonly EffectSpec[]): string {
    return ordered.map((effect) => `${effect.id}:${effect.type}`).join('|');
  }

  /** Whether the stack has an effect that depends on previous frames (trail). */
  get temporal(): boolean {
    return this.ordered().some((effect) => getEffectDefinition(effect.type)?.temporal);
  }

  /**
   * The (virtual) times to render before showing `time`, so temporal effects have their
   * history: empty when there is no temporal effect or the previous frame rendered for this
   * view directly precedes `time`. Render each with the scene at `prerollSceneTime(t)` and
   * `sync(…, { time: t })`, then the frame itself.
   */
  prerollTimes(time: number, view?: PostRenderView): number[] {
    const ordered = this.ordered();
    const trails = ordered.filter((effect) => getEffectDefinition(effect.type)?.temporal);
    if (!trails.length) return [];
    const animation = this.context.animation ?? { duration: 4, fps: 30, loop: true };
    const length = Math.max(
      ...trails.map((effect) => Math.round(Number(resolveEffectParams(effect).length) || 1)),
    );
    const times = Array.from(
      { length },
      (_, index) => time - (length - index) / Math.max(animation.fps, 1),
    );
    if (!this.composer || PostStack.signatureOf(ordered) !== this.signature) return times;
    const key = viewKey(this.frameInfo(view));
    const continues = this.slots.every(
      (slot) => !(slot.effect instanceof TrailEffect) || slot.effect.continues(key, time),
    );
    return continues ? [] : times;
  }

  /** Forgets the history of temporal effects (call when the scene changed). */
  resetTemporal(): void {
    for (const slot of this.slots) if (slot.effect instanceof TrailEffect) slot.effect.reset();
  }

  private frameInfo(view?: PostRenderView): FrameInfo {
    const buffer = this.renderer.getDrawingBufferSize(new Vector2());
    const fullWidth = view?.fullWidth ?? buffer.x;
    const fullHeight = view?.fullHeight ?? buffer.y;
    return {
      fullWidth,
      fullHeight,
      offsetX: view?.offsetX ?? 0,
      offsetY: view?.offsetY ?? 0,
      width: buffer.x,
      height: buffer.y,
      pxScale: (this.region ? this.region.height : fullHeight) / Math.max(this.frameHeight, 1),
      ...(this.region ? { region: this.region } : {}),
      time: this.time,
    };
  }

  private runtime(spec: EffectSpec): EffectRuntime {
    const definition = getEffectDefinition(spec.type);
    if (!definition) return STILL_RUNTIME;
    const animation = this.context.animation;
    const placement = definition.centered
      ? (this.placements?.get(spec.id) ??
        effectPlacement(spec, this.time, {
          aspect: this.aspect,
          ...(animation ? { animation } : {}),
        }))
      : STILL_RUNTIME;
    const rate = definition.animated
      ? loopRate(Number(resolveEffectParams(spec).speed) || 0, animation)
      : 0;
    // Whole cycles are invisible to every effect; keep the number small for float precision
    // (an even modulus keeps alternating patterns in step).
    const flow = (this.time * rate) % 64;
    return { center: placement.center, velocity: placement.velocity, flow };
  }

  private ensure(scene: Scene, camera: Camera): EffectComposer {
    const ordered = this.ordered();
    const signature = PostStack.signatureOf(ordered);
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
    // The composer turns the renderer's auto clear off for good; the host renders without
    // the stack once it is empty again, and must still clear (see `render`).
    const autoClear = this.renderer.autoClear;
    const composer = new EffectComposer(this.renderer, {
      frameBufferType: HalfFloatType,
      multisampling: Math.min(4, this.renderer.capabilities.maxSamples),
    });
    this.renderer.autoClear = autoClear;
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
    const frame = this.frameInfo(view);
    for (const slot of this.slots) {
      slot.implementation.update(
        slot.effect,
        resolveEffectParams(slot.spec),
        frame,
        this.context,
        this.runtime(slot.spec),
      );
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
    const autoClear = this.renderer.autoClear;
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.setClearAlpha(0);
    this.renderer.autoClear = false;
    try {
      composer.render();
    } finally {
      this.renderer.toneMapping = toneMapping;
      this.renderer.setClearAlpha(clearAlpha);
      this.renderer.autoClear = autoClear;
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
