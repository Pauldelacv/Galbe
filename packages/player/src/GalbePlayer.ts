import { type GalbeDocument, isAnimated, unpackGalbe } from '@galbe/core';
import {
  applyRenderSettings,
  EffectInteraction,
  PostStack,
  prerollSceneTime,
  SceneController,
} from '@galbe/engine';
import { drawOverlays, type OverlayContext } from '@galbe/exporters';
import { PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import {
  createMemoryAssetSource,
  type MemoryAssetSource,
  readSceneBytes,
  type SceneSource,
} from './assets.ts';
import {
  advanceTime,
  damp,
  fitFov,
  frameRect,
  type Interaction,
  orbitPosition,
  pointerOffset,
  scrollProgress,
} from './interaction.ts';
import { OverlayFonts } from './overlayFonts.ts';

const DEG = Math.PI / 180;

export interface PlayerOptions {
  /** `orbit`: drag to turn around. `mouse`: the view follows the pointer. `scroll`: the
   * page scroll drives the timeline (or turns a still scene). `none`: no interaction. */
  interaction?: Interaction;
  /** Plays the timeline in a loop (ignored when the visitor prefers reduced motion). */
  autoplay?: boolean;
  /** No background: the page shows through. */
  transparent?: boolean;
  /** Degrees the view turns at most with the pointer (mouse) or the scroll (still scenes). */
  intensity?: number;
  /** Where builtin fonts / HDRIs are served (only for scenes that were not inlined). */
  builtinBaseUrl?: string;
  /** Upper bound on the device pixel ratio (sharpness vs. GPU cost). */
  maxPixelRatio?: number;
}

export interface LoadedScene {
  document: GalbeDocument;
  /** The thumbnail stored in the `.galbe`, when there is one (PNG). */
  poster: Blob | null;
  warnings: string[];
}

/**
 * Renders a Galbe document in a page with its own loop (no React): the same engine as the
 * studio, so an embed looks like the export. Renders only when something changes, pauses
 * off-screen, respects reduced motion.
 */
export class GalbePlayer {
  readonly canvas: HTMLCanvasElement;
  readonly overlay: HTMLCanvasElement;
  readonly options: Required<Omit<PlayerOptions, 'builtinBaseUrl'>> & { builtinBaseUrl: string };
  /** Called after every rendered frame (time in seconds). */
  onFrame: ((time: number) => void) | null = null;
  /** Called as soon as the file is unpacked, with its thumbnail (before assets load). */
  onPoster: ((poster: Blob | null, document: GalbeDocument) => void) | null = null;
  /** Called when playback starts or stops. */
  onPlayingChange: ((playing: boolean) => void) | null = null;

  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera();
  private post: PostStack | null = null;
  private source: GalbeDocument | null = null;
  private controller: SceneController | null = null;
  private assets: MemoryAssetSource | null = null;
  private fonts: OverlayFonts | null = null;
  private doc: GalbeDocument | null = null;
  private shown: GalbeDocument | null = null;
  private time = 0;
  private syncedTime = Number.NaN;
  private isPlaying = false;
  private dirty = true;
  private overlayDirty = true;
  private frame = 0;
  private lastTick = 0;
  private visible = true;
  private disposed = false;
  private size = { width: 1, height: 1, ratio: 1 };
  private yaw = 0;
  private pitch = 0;
  private targetYaw = 0;
  private targetPitch = 0;
  private pointer: { x: number; y: number } | null = null;
  private drag: { id: number; x: number; y: number; yaw: number; pitch: number } | null = null;
  /** Pointer / drag effects (v0.5): their centres follow the pointer through springs. */
  private readonly effects = new EffectInteraction();
  private effectsMoving = false;
  private readonly cleanup: (() => void)[] = [];
  private readonly reducedMotion: boolean;

  constructor(
    private readonly container: HTMLElement,
    options: PlayerOptions = {},
  ) {
    this.options = {
      interaction: options.interaction ?? 'orbit',
      autoplay: options.autoplay ?? false,
      transparent: options.transparent ?? false,
      intensity: options.intensity ?? 12,
      maxPixelRatio: options.maxPixelRatio ?? 2,
      builtinBaseUrl:
        options.builtinBaseUrl ??
        (typeof document !== 'undefined' ? new URL('builtin/', document.baseURI).href : '/'),
    };
    this.reducedMotion =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.canvas = document.createElement('canvas');
    this.overlay = document.createElement('canvas');
    for (const canvas of [this.canvas, this.overlay]) {
      Object.assign(canvas.style, {
        position: 'absolute',
        inset: '0',
        width: '100%',
        height: '100%',
        display: 'block',
      });
    }
    this.overlay.style.pointerEvents = 'none';
    this.overlay.setAttribute('aria-hidden', 'true');
    container.append(this.canvas, this.overlay);

    this.renderer = new WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x000000, 0);

    this.observe();
    this.bindInteraction();
  }

  /** Loads a `.galbe` (URL, data: URL, Blob or bytes) and shows its first frame. */
  async load(source: SceneSource, { signal }: { signal?: AbortSignal } = {}): Promise<LoadedScene> {
    const bytes = await readSceneBytes(source, {
      ...(signal ? { signal } : {}),
      ...(typeof document !== 'undefined' ? { base: document.baseURI } : {}),
    });
    const unpacked = await unpackGalbe(bytes);
    if (this.disposed || signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    this.unload();

    const poster = unpacked.thumbnail
      ? new Blob([unpacked.thumbnail as Uint8Array<ArrayBuffer>], { type: 'image/png' })
      : null;
    this.onPoster?.(poster, unpacked.document);
    this.source = unpacked.document;
    const doc = this.withOptions(unpacked.document);
    const assets = createMemoryAssetSource(unpacked.assets, this.options.builtinBaseUrl);
    const controller = new SceneController({
      assets,
      onChange: () => {
        this.syncedTime = Number.NaN;
        this.dirty = true;
        this.overlayDirty = true;
      },
    });
    controller.attach(this.scene);
    // Gradient and media backgrounds are composited by the effect stack when effects are on.
    this.post = new PostStack(this.renderer, controller.background);
    this.assets = assets;
    this.controller = controller;
    this.fonts = new OverlayFonts(assets, () => {
      this.overlayDirty = true;
      this.dirty = true;
    });
    this.doc = doc;
    this.time = 0;
    this.syncedTime = Number.NaN;
    this.yaw = this.pitch = this.targetYaw = this.targetPitch = 0;
    this.effects.reset();
    this.applyPointerStyle();
    this.container.style.setProperty('--galbe-aspect', `${doc.frame.width} / ${doc.frame.height}`);

    controller.syncAt(doc, 0);
    await Promise.all([
      controller.whenReady(),
      ...doc.overlays.filter((overlay) => overlay.visible).map((o) => this.fonts!.load(o.font)),
    ]);
    if (this.disposed) throw new DOMException('Aborted', 'AbortError');
    this.syncedTime = Number.NaN;
    this.render();
    if (this.options.autoplay && this.animated && !this.reducedMotion) this.play();
    this.start();
    return { document: doc, poster, warnings: unpacked.warnings };
  }

  get document(): GalbeDocument | null {
    return this.doc;
  }

  private withOptions(doc: GalbeDocument): GalbeDocument {
    return this.options.transparent ? { ...doc, background: { type: 'transparent' } } : doc;
  }

  /** Whether the timeline changes anything. */
  get animated(): boolean {
    return !!this.doc && isAnimated(this.doc);
  }

  get duration(): number {
    return this.doc?.animation.duration ?? 0;
  }

  get currentTime(): number {
    return this.time;
  }

  set currentTime(time: number) {
    this.time = Math.min(Math.max(0, time), this.duration);
    this.dirty = true;
    this.start();
  }

  get playing(): boolean {
    return this.isPlaying;
  }

  play(): void {
    if (!this.animated || this.isPlaying) return;
    if (!this.doc!.animation.loop && this.time >= this.duration) this.time = 0;
    this.isPlaying = true;
    this.controller?.setPlaying(true);
    this.onPlayingChange?.(true);
    this.start();
  }

  pause(): void {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    this.controller?.setPlaying(false);
    this.onPlayingChange?.(false);
  }

  /** Changes options after creation (attributes of `<galbe-scene>`). */
  configure(options: Partial<PlayerOptions>): void {
    const transparentChanged =
      options.transparent !== undefined && options.transparent !== this.options.transparent;
    Object.assign(this.options, options);
    if (options.interaction) {
      this.targetYaw = this.targetPitch = 0;
      this.applyPointerStyle();
    }
    if (transparentChanged && this.source) {
      this.doc = this.withOptions(this.source);
      this.syncedTime = Number.NaN;
    }
    this.dirty = true;
    this.start();
  }

  /** Re-renders on the next animation frame. */
  invalidate(): void {
    this.dirty = true;
    this.overlayDirty = true;
    this.start();
  }

  private start(): void {
    if (this.frame || this.disposed || !this.visible || typeof requestAnimationFrame !== 'function')
      return;
    this.lastTick = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    this.frame = 0;
    if (this.disposed || !this.doc) return;
    const dt = Math.min(0.1, Math.max(0, (now - this.lastTick) / 1000));
    this.lastTick = now;
    const { interaction, intensity } = this.options;

    if (this.isPlaying && interaction !== 'scroll') {
      const { time, ended } = advanceTime(this.time, dt, this.duration, this.doc.animation.loop);
      this.time = time;
      this.dirty = true;
      if (ended) this.pause();
    }
    if (interaction === 'scroll') {
      const rect = this.container.getBoundingClientRect();
      const progress = scrollProgress(rect, window.innerHeight);
      if (this.animated) {
        const time = progress * this.duration;
        if (Math.abs(time - this.time) > 1e-4) {
          this.time = time;
          this.dirty = true;
        }
      } else this.targetYaw = (0.5 - progress) * 2 * intensity * DEG * 2;
    } else if (interaction === 'mouse' && !this.reducedMotion) {
      if (this.pointer) {
        const rect = this.container.getBoundingClientRect();
        const [x, y] = pointerOffset(this.pointer, rect, {
          width: window.innerWidth,
          height: window.innerHeight,
        });
        this.targetYaw = -x * intensity * DEG;
        this.targetPitch = y * intensity * DEG * 0.6;
      } else this.targetYaw = this.targetPitch = 0;
    }

    const yaw = damp(this.yaw, this.targetYaw, interaction === 'orbit' ? 14 : 5, dt);
    const pitch = damp(this.pitch, this.targetPitch, interaction === 'orbit' ? 14 : 5, dt);
    const settling =
      Math.abs(yaw - this.targetYaw) > 1e-5 || Math.abs(pitch - this.targetPitch) > 1e-5;
    if (yaw !== this.yaw || pitch !== this.pitch) {
      this.yaw = settling ? yaw : this.targetYaw;
      this.pitch = settling ? pitch : this.targetPitch;
      this.dirty = true;
    }

    // Centres of pointer / drag effects spring towards the pointer (or back to rest).
    const shown = this.shown;
    if (shown && this.effectsInteractive) {
      this.effects.pointer = this.effectPointer();
      this.effectsMoving = this.effects.update(dt, shown.effects, {
        aspect: shown.frame.width / shown.frame.height,
        time: this.time,
        animation: shown.animation,
      });
      if (this.effectsMoving) this.dirty = true;
    } else this.effectsMoving = false;

    if (this.dirty) this.render();
    // Keep ticking while something moves (or may move: scroll, pointer).
    if (this.isPlaying || settling || this.effectsMoving || interaction === 'scroll' || this.dirty)
      this.start();
  };

  /** Whether the scene has effects that follow the pointer (any interaction but `none`). */
  private get effectsInteractive(): boolean {
    return (
      this.options.interaction !== 'none' &&
      !!this.shown &&
      EffectInteraction.interactive(this.shown.effects)
    );
  }

  /** The pointer in frame coordinates while it is over the element, else null. */
  private effectPointer(): [number, number] | null {
    const pointer = this.pointer;
    const doc = this.doc;
    if (!pointer || !doc) return null;
    const rect = this.container.getBoundingClientRect();
    const x = pointer.x - rect.left;
    const y = pointer.y - rect.top;
    if (!this.effects.pressed && (x < 0 || y < 0 || x > rect.width || y > rect.height)) return null;
    const frame = frameRect(rect, doc.frame.width / doc.frame.height);
    return [(x - frame.x) / Math.max(frame.width, 1), (y - frame.y) / Math.max(frame.height, 1)];
  }

  private resize(): boolean {
    const rect = this.container.getBoundingClientRect();
    const ratio = Math.min(globalThis.devicePixelRatio || 1, this.options.maxPixelRatio);
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    if (width === this.size.width && height === this.size.height && ratio === this.size.ratio)
      return false;
    this.size = { width, height, ratio };
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.overlay.width = Math.round(width * ratio);
    this.overlay.height = Math.round(height * ratio);
    this.overlayDirty = true;
    return true;
  }

  /** Draws the current frame now. */
  render(): void {
    const doc = this.doc;
    const controller = this.controller;
    const post = this.post;
    if (!doc || !controller || !post || this.disposed) return;
    this.dirty = false;
    this.resize();
    if (this.time !== this.syncedTime || !this.shown) {
      this.shown = controller.syncAt(doc, this.time).doc;
      this.syncedTime = this.time;
      this.overlayDirty = true;
    }
    this.frameView(this.shown, this.time);
    // Temporal effects (trail) need the frames before this one: render those first, once.
    // Later frames continue the history while the timeline plays.
    const preroll = post.active ? post.prerollTimes(this.time) : [];
    if (preroll.length) {
      for (const virtual of preroll) {
        const past = controller.syncAt(doc, prerollSceneTime(virtual, doc.animation)).doc;
        this.frameView(past, virtual);
        controller.prepareFrame(this.renderer);
        post.render(this.scene, this.camera);
      }
      this.shown = controller.syncAt(doc, this.time).doc;
      this.frameView(this.shown, this.time);
    }
    const shown = this.shown;
    controller.prepareFrame(this.renderer);
    if (post.active) post.render(this.scene, this.camera);
    else this.renderer.render(this.scene, this.camera);

    if (this.overlayDirty) this.drawOverlays(shown);
    this.onFrame?.(this.time);
  }

  /** Points the camera and the effect stack at an evaluated frame. */
  private frameView(shown: GalbeDocument, effectTime: number): void {
    const { width, height, ratio } = this.size;
    const frameAspect = shown.frame.width / shown.frame.height;
    const spec = shown.camera;
    const position = orbitPosition(spec.position, spec.target, this.yaw, this.pitch);
    this.camera.fov = fitFov(spec.fov, frameAspect, width / height);
    this.camera.aspect = width / height;
    this.camera.near = spec.near;
    this.camera.far = spec.far;
    this.camera.position.set(...position);
    this.camera.lookAt(...spec.target);
    this.camera.updateProjectionMatrix();

    applyRenderSettings(this.renderer, shown.render);
    const [px, py, pz] = position;
    const [tx, ty, tz] = spec.target;
    const rect = frameRect(this.size, frameAspect);
    const { duration, fps, loop } = shown.animation;
    const controller = this.controller!;
    this.post!.sync(shown.effects, {
      frameHeight: shown.frame.height,
      frame: shown.frame,
      render: shown.render,
      time: effectTime,
      // Effects place themselves on the document frame, wherever it sits in the element.
      region: {
        x: rect.x * ratio,
        y: rect.y * ratio,
        width: rect.width * ratio,
        height: rect.height * ratio,
      },
      ...(this.effectsInteractive ? { placements: this.effects.placements } : {}),
      context: {
        focusDistance: Math.hypot(px - tx, py - ty, pz - tz),
        lut: (uri) => controller.luts.get(uri),
        animation: { duration, fps, loop },
      },
    });
  }

  private drawOverlays(shown: GalbeDocument): void {
    this.overlayDirty = false;
    const context = this.overlay.getContext('2d');
    if (!context) return;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, this.overlay.width, this.overlay.height);
    if (!shown.overlays.length || !this.fonts) return;
    const ratio = this.size.ratio;
    const rect = frameRect(this.size, shown.frame.width / shown.frame.height);
    context.setTransform(ratio, 0, 0, ratio, rect.x * ratio, rect.y * ratio);
    drawOverlays(
      context as unknown as OverlayContext,
      shown.overlays,
      { width: rect.width, height: rect.height },
      this.fonts.family,
    );
  }

  private observe(): void {
    if (typeof ResizeObserver !== 'undefined') {
      const resize = new ResizeObserver(() => this.invalidate());
      resize.observe(this.container);
      this.cleanup.push(() => resize.disconnect());
    }
    if (typeof IntersectionObserver !== 'undefined') {
      const intersection = new IntersectionObserver(([entry]) => {
        this.visible = entry?.isIntersecting ?? true;
        if (this.visible) this.invalidate();
        else if (this.frame) {
          cancelAnimationFrame(this.frame);
          this.frame = 0;
        }
      });
      intersection.observe(this.container);
      this.cleanup.push(() => intersection.disconnect());
    }
    const onLost = (event: Event) => event.preventDefault();
    const onRestored = () => this.invalidate();
    this.canvas.addEventListener('webglcontextlost', onLost);
    this.canvas.addEventListener('webglcontextrestored', onRestored);
  }

  /** Cursor and touch behaviour for the interaction (dragged effects take every touch). */
  private applyPointerStyle(): void {
    const { interaction } = this.options;
    const dragged =
      interaction !== 'none' && !!this.doc && EffectInteraction.draggable(this.doc.effects);
    this.canvas.style.cursor = dragged ? 'crosshair' : interaction === 'orbit' ? 'grab' : '';
    this.canvas.style.touchAction = dragged ? 'none' : interaction === 'orbit' ? 'pan-y' : '';
  }

  private bindInteraction(): void {
    const canvas = this.canvas;
    this.applyPointerStyle();
    const onDown = (event: PointerEvent) => {
      this.pointer = { x: event.clientX, y: event.clientY };
      // Dragged effects take the press (no orbit meanwhile).
      if (
        this.effectsInteractive &&
        this.shown &&
        EffectInteraction.draggable(this.shown.effects)
      ) {
        this.effects.pressed = true;
        canvas.setPointerCapture?.(event.pointerId);
        this.start();
        return;
      }
      if (this.options.interaction !== 'orbit' || this.drag) return;
      this.drag = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        yaw: this.targetYaw,
        pitch: this.targetPitch,
      };
      canvas.setPointerCapture?.(event.pointerId);
      canvas.style.cursor = 'grabbing';
    };
    const onMove = (event: PointerEvent) => {
      this.pointer = { x: event.clientX, y: event.clientY };
      if (this.options.interaction === 'mouse' || this.effectsInteractive) this.start();
      const drag = this.drag;
      if (!drag || drag.id !== event.pointerId) return;
      const scale = Math.PI / Math.max(this.size.height, 200);
      this.targetYaw = drag.yaw - (event.clientX - drag.x) * scale;
      this.targetPitch = Math.min(
        1.2,
        Math.max(-1.2, drag.pitch + (event.clientY - drag.y) * scale),
      );
      this.start();
    };
    const onUp = (event: PointerEvent) => {
      if (this.effects.pressed) {
        this.effects.pressed = false;
        // Touch has no hover: the effect returns to rest once the finger lifts.
        if (event.pointerType === 'touch') this.pointer = null;
        this.start();
      }
      if (!this.drag || this.drag.id !== event.pointerId) return;
      this.drag = null;
      this.applyPointerStyle();
    };
    const onLeave = () => {
      this.pointer = null;
      if (this.options.interaction === 'mouse' || this.effectsInteractive) this.start();
    };
    const onDoubleClick = () => {
      if (this.options.interaction !== 'orbit') return;
      this.targetYaw = this.targetPitch = 0;
      this.start();
    };
    const onScroll = () => {
      if (this.options.interaction === 'scroll') this.start();
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('dblclick', onDoubleClick);
    window.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    window.addEventListener('scroll', onScroll, { passive: true });
    this.cleanup.push(() => {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('dblclick', onDoubleClick);
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('scroll', onScroll);
    });
  }

  private unload(): void {
    this.pause();
    this.controller?.dispose();
    this.controller = null;
    this.assets?.dispose();
    this.assets = null;
    this.fonts?.dispose();
    this.fonts = null;
    this.post?.dispose();
    this.post = null;
    this.doc = this.shown = this.source = null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    for (const fn of this.cleanup) fn();
    this.unload();
    this.renderer.dispose();
    this.canvas.remove();
    this.overlay.remove();
  }
}
