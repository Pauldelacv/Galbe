import {
  type Camera,
  type DataTexture,
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Uniform,
  Vector2,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { type FrameInfo, GalbeEffect } from './customEffects.ts';

/*
 * Trail: frame feedback. Each frame mixes the image with the previous result, moved by a
 * drift, zoom and turn, so motion leaves fading echoes.
 *
 * Feedback depends on the frames rendered before, which would make exports depend on
 * playback history. Instead, every frame records its timeline time and the view (tile) it
 * was rendered for: a frame continues the history only when it directly follows the
 * previous one (at most two frames later, wrapping around a looping timeline). Otherwise
 * the history restarts, and hosts render a short pre-roll — the `length` frames before —
 * first (`PostStack.prerollTimes`). A frame is then a pure function of the document and its
 * time, in the viewport, in still and video exports, and in every export tile.
 */

export interface TrailTiming {
  time: number;
  fps: number;
  duration: number;
  loop: boolean;
}

export const viewKey = (frame: FrameInfo): string =>
  `${frame.fullWidth}x${frame.fullHeight}:${frame.offsetX},${frame.offsetY}:${frame.width}x${frame.height}`;

/** Frames between two timeline times, or null when `next` does not continue `previous`. */
export function trailStep(previous: number, next: number, timing: TrailTiming): number | null {
  if (!Number.isFinite(previous)) return null;
  let delta = next - previous;
  const limit = 2 / timing.fps + 1e-6;
  if (delta < -1e-9 && timing.loop && timing.duration > 0 && delta + timing.duration <= limit)
    delta += timing.duration;
  if (Math.abs(delta) <= 1e-9) return 0;
  if (delta < 0 || delta > limit) return null;
  return delta * timing.fps;
}

const FEEDBACK_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FEEDBACK_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uInput;
uniform sampler2D uPrev;
uniform bool uHasPrev;
uniform float uDecay;
uniform float uBlend; // 0 mix, 1 lighten, 2 darken
uniform vec2 uResolution;
uniform vec2 uOffset;
uniform vec2 uPivot;
uniform vec2 uDrift;
uniform float uScale;
uniform float uTurn;
varying vec2 vUv;
void main() {
  vec4 current = texture2D(uInput, vUv);
  if (!uHasPrev) { gl_FragColor = current; return; }
  vec2 px = uOffset + vUv * uResolution;
  vec2 d = px - uPivot - uDrift;
  float c = cos(-uTurn);
  float s = sin(-uTurn);
  vec2 src = uPivot + vec2(c * d.x - s * d.y, s * d.x + c * d.y) / uScale;
  vec2 prevUv = (src - uOffset) / uResolution;
  vec4 echo = texture2D(uPrev, prevUv);
  if (any(lessThan(prevUv, vec2(0.0))) || any(greaterThan(prevUv, vec2(1.0)))) echo = vec4(0.0);
  vec4 result;
  if (uBlend < 0.5) result = mix(current, echo, uDecay);
  else if (uBlend < 1.5) result = max(current, echo * uDecay);
  else result = vec4(min(current.rgb, mix(vec3(1.0), echo.rgb, uDecay)), max(current.a, echo.a * uDecay));
  gl_FragColor = result;
}`;

const BLENDS: Record<string, number> = { mix: 0, lighten: 1, darken: 2 };

export class TrailEffect extends GalbeEffect {
  private targets: [WebGLRenderTarget, WebGLRenderTarget] | null = null;
  private readonly material = new ShaderMaterial({
    vertexShader: FEEDBACK_VERTEX,
    fragmentShader: FEEDBACK_FRAGMENT,
    uniforms: {
      uInput: new Uniform(null),
      uPrev: new Uniform(null),
      uHasPrev: new Uniform(false),
      uDecay: new Uniform(0.7),
      uBlend: new Uniform(0),
      uResolution: new Uniform(new Vector2(1, 1)),
      uOffset: new Uniform(new Vector2()),
      uPivot: new Uniform(new Vector2()),
      uDrift: new Uniform(new Vector2()),
      uScale: new Uniform(1),
      uTurn: new Uniform(0),
    },
    depthTest: false,
    depthWrite: false,
  });
  private readonly quadScene = new Scene();
  private readonly quadCamera: Camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private params: Record<string, number | boolean | string> = {};
  private timing: TrailTiming = { time: 0, fps: 30, duration: 4, loop: true };
  /** History: the view and time of the last frame (the "current" target holds it). */
  private history = { key: '', time: Number.NaN, hasPrev: false };

  constructor() {
    super(
      'GalbeTrail',
      /* glsl */ `
uniform sampler2D uAcc;
uniform float strength;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  outputColor = mix(inputColor, texture2D(uAcc, uv), strength);
}`,
      { uAcc: null, strength: 0.8 },
    );
    const quad = new Mesh(new PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.quadScene.add(quad);
  }

  configure(params: Record<string, number | boolean | string>, timing: TrailTiming): void {
    this.params = params;
    this.timing = timing;
    this.set('strength', Number(params.strength));
  }

  /** Frames the history must span before a frame can be shown (the pre-roll length). */
  get length(): number {
    return Math.max(1, Math.round(Number(this.params.length) || 1));
  }

  /** Whether a frame at `time` rendered for `key` would continue the history. */
  continues(key: string, time: number): boolean {
    return key === this.history.key && trailStep(this.history.time, time, this.timing) !== null;
  }

  /** Forgets the history (the scene changed): the next frame needs a pre-roll. */
  reset(): void {
    this.history = { key: '', time: Number.NaN, hasPrev: false };
  }

  override update(renderer: WebGLRenderer, inputBuffer: WebGLRenderTarget): void {
    const frame = this.frameInfo;
    if (!frame) return;
    const width = inputBuffer.width;
    const height = inputBuffer.height;
    if (!this.targets || this.targets[0].width !== width || this.targets[0].height !== height) {
      for (const target of this.targets ?? []) target.dispose();
      const make = () =>
        new WebGLRenderTarget(width, height, {
          type: HalfFloatType,
          format: RGBAFormat,
          minFilter: LinearFilter,
          magFilter: LinearFilter,
          depthBuffer: false,
        });
      this.targets = [make(), make()];
      this.reset();
    }
    const key = viewKey(frame);
    const time = frame.time ?? 0;
    const steps = key === this.history.key ? trailStep(this.history.time, time, this.timing) : null;
    // targets[0]: this frame's result; targets[1]: the previous frame's.
    if (steps !== null && steps > 0) this.targets.reverse();
    const [current, previous] = this.targets;
    const length = this.length;
    const decay = 0.01 ** (1 / length);
    const u = this.material.uniforms;
    // Re-rendering the same frame (steps 0) reuses the history it was built on.
    const hasPrev = steps === null ? false : steps > 0 ? true : this.history.hasPrev;
    const stepsForMotion = steps === null || steps === 0 ? 1 : steps;
    u.uInput!.value = inputBuffer.texture;
    u.uPrev!.value = previous.texture;
    u.uHasPrev!.value = hasPrev;
    u.uDecay!.value = decay ** stepsForMotion;
    u.uBlend!.value = BLENDS[String(this.params.blend)] ?? 0;
    (u.uResolution!.value as Vector2).set(width, height);
    (u.uOffset!.value as Vector2).set(
      frame.offsetX,
      frame.fullHeight - frame.offsetY - frame.height,
    );
    const region = frame.region ?? {
      x: 0,
      y: 0,
      width: frame.fullWidth,
      height: frame.fullHeight,
    };
    (u.uPivot!.value as Vector2).set(
      region.x + region.width / 2,
      frame.fullHeight - region.y - region.height / 2,
    );
    (u.uDrift!.value as Vector2).set(
      Number(this.params.driftX) * frame.pxScale * stepsForMotion,
      -Number(this.params.driftY) * frame.pxScale * stepsForMotion,
    );
    u.uScale!.value = (1 + Number(this.params.zoom) / 100) ** stepsForMotion;
    u.uTurn!.value = ((Number(this.params.turn) * Math.PI) / 180) * stepsForMotion;
    const target = renderer.getRenderTarget();
    renderer.setRenderTarget(current);
    renderer.render(this.quadScene, this.quadCamera);
    renderer.setRenderTarget(target);
    this.set('uAcc', current.texture as unknown as DataTexture);
    this.history = { key, time, hasPrev };
  }

  override dispose(): void {
    for (const target of this.targets ?? []) target.dispose();
    this.targets = null;
    this.material.dispose();
    super.dispose();
  }
}

export const createTrailEffect = () => new TrailEffect();
