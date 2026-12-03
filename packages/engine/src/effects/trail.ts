import {
  BufferAttribute,
  BufferGeometry,
  Color,
  HalfFloatType,
  LinearSRGBColorSpace,
  Mesh,
  OrthographicCamera,
  ShaderMaterial,
  type Texture,
  Uniform,
  Vector2,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { GalbeEffect } from './customEffects.ts';

/*
 * Frame feedback (the Trail effect). The effect keeps the previous output in a render
 * target and blends the new frame over a faded, optionally zoomed or drifted copy of it.
 * Hosts drive it explicitly so it stays deterministic:
 *   - `step(dt)`: the next render moves `dt` seconds forward (the fade is applied
 *     `dt × fps` times: video exports step exactly one frame at a time);
 *   - `reset()`: the next render starts a new history (exports, seeks, new projects);
 *   - otherwise the render "holds": it shows the stored trail under the current image
 *     without advancing it (re-rendering the same frame changes nothing).
 */

export interface FeedbackState {
  /** Seconds the next render moves forward; 0 = hold. */
  dt: number;
  reset: boolean;
  /** Timeline frames per second (the fade is defined per frame). */
  fps: number;
}

const BLENDS: Record<string, number> = { lighten: 0, mix: 1, add: 2 };

const ACCUMULATE = /* glsl */ `
uniform sampler2D tInput;
uniform sampler2D tHistory;
uniform vec2 uCentre;
uniform float uScale;
uniform vec2 uShift;
uniform float uFade;
uniform vec3 uTint;
uniform int uBlend;
uniform bool uHasHistory;
varying vec2 vUv;
void main() {
  vec4 current = texture2D(tInput, vUv);
  vec2 h = uCentre + (vUv - uCentre) / uScale - uShift;
  vec4 past = (!uHasHistory || h.x < 0.0 || h.y < 0.0 || h.x > 1.0 || h.y > 1.0)
    ? vec4(0.0)
    : texture2D(tHistory, h);
  past.rgb *= uTint;
  vec4 result;
  if (uBlend == 1) result = mix(current, past, uFade);
  else if (uBlend == 2) {
    past *= uFade;
    result = vec4(min(current.rgb + past.rgb, vec3(1.0)), max(current.a, past.a));
  } else {
    past *= uFade;
    result = max(current, past);
  }
  gl_FragColor = result;
}`;

/** The trail effect: shows the accumulated history, or the current frame over it (hold). */
export class TrailEffect extends GalbeEffect {
  feedback: FeedbackState = { dt: 0, reset: true, fps: 30 };
  params = {
    persistence: 0.82,
    blend: 'lighten',
    zoom: 0,
    driftX: 0,
    driftY: 0,
    tint: '#ffffff',
  };
  private targets: [WebGLRenderTarget, WebGLRenderTarget] | null = null;
  private index: 0 | 1 = 0;
  private hasHistory = false;
  private readonly material: ShaderMaterial;
  private readonly quad: Mesh;
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly tint = new Color();

  constructor() {
    super(
      'GalbeTrail',
      /* glsl */ `
uniform sampler2D trail;
uniform bool stepped;
uniform float blend;
uniform float persistence;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec4 past = texture2D(trail, uv);
  if (stepped) outputColor = past;
  else if (blend > 0.5 && blend < 1.5) outputColor = mix(inputColor, past, persistence);
  else outputColor = max(inputColor, past);
}`,
      { trail: null, stepped: false, blend: 0, persistence: 0.82 },
    );
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
    );
    this.material = new ShaderMaterial({
      uniforms: {
        tInput: new Uniform<Texture | null>(null),
        tHistory: new Uniform<Texture | null>(null),
        uCentre: new Uniform(new Vector2(0.5, 0.5)),
        uScale: new Uniform(1),
        uShift: new Uniform(new Vector2()),
        uFade: new Uniform(0),
        uTint: new Uniform(new Color(1, 1, 1)),
        uBlend: new Uniform(0),
        uHasHistory: new Uniform(false),
      },
      vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`,
      fragmentShader: ACCUMULATE,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.quad = new Mesh(geometry, this.material);
    this.quad.frustumCulled = false;
  }

  private ensureTargets(width: number, height: number): boolean {
    const current = this.targets?.[0];
    if (current && current.width === width && current.height === height) return false;
    for (const target of this.targets ?? []) target.dispose();
    const make = () =>
      new WebGLRenderTarget(width, height, { type: HalfFloatType, depthBuffer: false });
    this.targets = [make(), make()];
    this.index = 0;
    this.hasHistory = false;
    return true;
  }

  override update(renderer: WebGLRenderer, inputBuffer: WebGLRenderTarget): void {
    const { width, height } = inputBuffer;
    this.ensureTargets(width, height);
    const targets = this.targets!;
    const { dt, reset, fps } = this.feedback;
    const params = this.params;
    const stepping = reset || !this.hasHistory || dt > 0;
    this.uniforms.get('blend')!.value = BLENDS[params.blend] ?? 0;
    this.uniforms.get('persistence')!.value = params.persistence;
    this.uniforms.get('stepped')!.value = stepping;
    if (stepping) {
      const frames = reset || !this.hasHistory ? 0 : Math.min(dt * fps, 30);
      const u = this.material.uniforms;
      const centre = this.uniforms.get('uCenter')!.value as Vector2;
      const offset = this.uniforms.get('uOffset')!.value as Vector2;
      const pxScale = this.uniforms.get('uPxScale')!.value as number;
      u.tInput!.value = inputBuffer.texture;
      u.tHistory!.value = targets[this.index].texture;
      u.uHasHistory!.value = this.hasHistory && !reset;
      (u.uCentre!.value as Vector2).set(
        (centre.x - offset.x) / width,
        (centre.y - offset.y) / height,
      );
      u.uScale!.value = (1 + params.zoom) ** frames;
      (u.uShift!.value as Vector2).set(
        (params.driftX * pxScale * frames) / width,
        (-params.driftY * pxScale * frames) / height,
      );
      u.uFade!.value = frames > 0 ? params.persistence ** frames : 0;
      this.tint.setStyle(params.tint, LinearSRGBColorSpace);
      (u.uTint!.value as Color).setRGB(
        this.tint.r ** frames,
        this.tint.g ** frames,
        this.tint.b ** frames,
      );
      u.uBlend!.value = BLENDS[params.blend] ?? 0;
      const next: 0 | 1 = this.index === 0 ? 1 : 0;
      const previous = renderer.getRenderTarget();
      renderer.setRenderTarget(targets[next]);
      renderer.render(this.quad, this.camera);
      renderer.setRenderTarget(previous);
      this.index = next;
      this.hasHistory = true;
    }
    this.uniforms.get('trail')!.value = targets[this.index].texture;
    // One step per render: later renders of the same frame hold.
    this.feedback = { ...this.feedback, dt: 0, reset: false };
  }

  override dispose(): void {
    for (const target of this.targets ?? []) target.dispose();
    this.targets = null;
    this.material.dispose();
    this.quad.geometry.dispose();
    super.dispose();
  }
}

export const createTrailEffect = () => new TrailEffect();
