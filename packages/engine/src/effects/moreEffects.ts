import { Color } from 'three';
import { GalbeEffect } from './customEffects.ts';

/*
 * The v0.5 effects. Same conventions as `customEffects.ts`: full-frame render pixels with a
 * bottom-left origin (`framePx`), sizes in document pixels × `uPxScale`, colours as sRGB.
 * `uCenter` is the effect's centre (moved by its motion), `uFrameOrigin`/`uFrameSize` the
 * frame's rectangle and `uPhase` the phase of its timeline animation: every animated effect
 * only uses periodic functions of the phase, so whole cycles loop seamlessly.
 */

/** Gradient noise and a loop helper (moving around a circle in noise space loops exactly). */
const NOISE = /* glsl */ `
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float gnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(hash22(i) * 2.0 - 1.0, f);
  float b = dot(hash22(i + vec2(1.0, 0.0)) * 2.0 - 1.0, f - vec2(1.0, 0.0));
  float c = dot(hash22(i + vec2(0.0, 1.0)) * 2.0 - 1.0, f - vec2(0.0, 1.0));
  float d = dot(hash22(i + vec2(1.0, 1.0)) * 2.0 - 1.0, f - vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y) * 1.4;
}
vec2 loopCircle(float radius) { return vec2(cos(TAU * uPhase), sin(TAU * uPhase)) * radius; }
`;

/** Reflects a point back into the frame (for effects that sample far outside it). */
const FRAME = /* glsl */ `
vec2 mirrorInFrame(vec2 px) {
  vec2 q = (px - uFrameOrigin) / uFrameSize;
  q = 1.0 - abs(1.0 - mod(q, 2.0));
  return uFrameOrigin + q * uFrameSize;
}
bool outsideFrame(vec2 px) {
  vec2 q = (px - uFrameOrigin) / uFrameSize;
  return q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0;
}
vec3 srgbAt(vec2 px) { return clamp(toSrgb(samplePx(px).rgb), 0.0, 1.0); }
`;

const effect = (
  name: string,
  body: string,
  uniforms: Record<string, unknown>,
  convolution = true,
): GalbeEffect => new GalbeEffect(name, body, uniforms, convolution);

export const createLiquidEffect = () =>
  effect(
    'GalbeLiquid',
    /* glsl */ `${NOISE}
uniform float amount;
uniform float scale;
uniform float detail;
uniform float radius;
uniform float softness;
uniform float seed;
float fbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    float w = i < 2 ? 1.0 : clamp(detail * 3.0 - float(i - 2), 0.0, 1.0);
    sum += amp * w * gnoise(p);
    norm += amp * w;
    p = r * p * 2.03 + 17.1;
    amp *= 0.5;
  }
  return sum / max(norm, 1e-4);
}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  float s = max(scale * uPxScale, 1.0);
  vec2 q = (px - uCenter) / s + vec2(seed * 7.13, seed * 3.71);
  vec2 l = loopCircle(0.9);
  // Domain warping: noise displaced by noise, flowing around a loop.
  vec2 w = vec2(fbm(q + l), fbm(q + vec2(5.2, 1.3) - l.yx));
  vec2 d = vec2(
    fbm(q + 1.6 * w + vec2(1.7, 9.2) + l * 0.6),
    fbm(q + 1.6 * w + vec2(8.3, 2.8) - l * 0.6)
  );
  float mask = 1.0;
  if (radius > 0.0) {
    float r = radius * uPxScale;
    mask = 1.0 - smoothstep(r * (1.0 - softness), r, length(px - uCenter));
  }
  outputColor = samplePx(px + d * amount * uPxScale * mask);
}`,
    { amount: 40, scale: 280, detail: 0.5, radius: 0, softness: 0.6, seed: 3 },
  );

export const createRippleEffect = () =>
  effect(
    'GalbeRipple',
    /* glsl */ `
uniform float amplitude;
uniform float wavelength;
uniform float reach;
uniform float decay;
uniform float shading;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  vec2 d = px - uCenter;
  float r = length(d);
  vec2 dir = r > 1e-3 ? d / r : vec2(0.0);
  float wl = max(wavelength * uPxScale, 1.0);
  float env = pow(clamp(1.0 - r / max(reach * uPxScale, 1.0), 0.0, 1.0), 1.0 + decay * 3.0);
  // Calm at the very centre, so the rings start from a point.
  env *= smoothstep(0.0, wl * 0.5, r);
  float a = TAU * (r / wl - uPhase);
  vec4 c = samplePx(px - dir * sin(a) * amplitude * uPxScale * env);
  c.rgb *= 1.0 + cos(a) * env * shading * 0.4;
  outputColor = c;
}`,
    { amplitude: 10, wavelength: 70, reach: 600, decay: 0.5, shading: 0.35 },
  );

export const createWavesEffect = () =>
  effect(
    'GalbeWaves',
    /* glsl */ `
uniform float amplitude;
uniform float wavelength;
uniform float angle;
uniform bool cross_;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  float a = radians(angle);
  vec2 dir = vec2(cos(a), sin(a));
  vec2 perp = vec2(-dir.y, dir.x);
  float wl = max(wavelength * uPxScale, 1.0);
  vec2 p = px - uFrameOrigin;
  float amp = amplitude * uPxScale;
  vec2 offset = perp * sin(TAU * (dot(p, dir) / wl - uPhase)) * amp;
  if (cross_) offset += dir * sin(TAU * (dot(p, perp) * 1.37 / wl - uPhase) + 1.3) * amp * 0.7;
  outputColor = samplePx(px + offset);
}`,
    { amplitude: 14, wavelength: 220, angle: 0, cross_: false },
  );

export const createMeltEffect = () =>
  effect(
    'GalbeMelt',
    /* glsl */ `${NOISE}
uniform float amount;
uniform float width;
uniform float variation;
uniform float direction; // 0 down, 1 up, 2 left, 3 right
uniform float seed;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  vec2 q = (px - uFrameOrigin) / uFrameSize;
  // m: where the drips run; t: 0 at the edge they hang from, 1 at the far edge.
  vec2 m;
  float t;
  float across;
  if (direction < 0.5) { m = vec2(0.0, -1.0); t = 1.0 - q.y; across = px.x; }
  else if (direction < 1.5) { m = vec2(0.0, 1.0); t = q.y; across = px.x; }
  else if (direction < 2.5) { m = vec2(-1.0, 0.0); t = 1.0 - q.x; across = px.y; }
  else { m = vec2(1.0, 0.0); t = q.x; across = px.y; }
  float x = across / max(width * uPxScale, 1.0) + seed * 13.7;
  vec2 l = loopCircle(0.5);
  float n = clamp(0.5 + 0.5 * gnoise(vec2(x, 0.37) + l), 0.0, 1.0);
  float fine = clamp(0.5 + 0.5 * gnoise(vec2(x * 3.1, 4.2) + l * 1.5), 0.0, 1.0);
  float drip = mix(1.0, pow(n, 2.2) * 1.7 + fine * 0.3, variation);
  float len = amount * uPxScale * drip * smoothstep(0.0, 1.0, clamp(t, 0.0, 1.0));
  outputColor = samplePx(px - m * len);
}`,
    { amount: 120, width: 26, variation: 0.7, direction: 0, seed: 5 },
  );

export const createStretchEffect = () =>
  effect(
    'GalbeStretch',
    /* glsl */ `
uniform float angle;
uniform float sides; // 0 one, 1 both
uniform float amount;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  float a = radians(angle);
  vec2 dir = vec2(cos(a), sin(a));
  float s = dot(px - uCenter, dir);
  float over = sides < 0.5 ? max(s, 0.0) : s;
  outputColor = samplePx(px - dir * over * amount);
}`,
    { angle: 0, sides: 0, amount: 1 },
  );

export const createLensEffect = () =>
  effect(
    'GalbeLens',
    /* glsl */ `${FRAME}
uniform float distortion;
uniform float zoom;
uniform float fringe;
uniform float edge; // 0 clamp, 1 mirror, 2 transparent
vec4 lensSample(vec2 src) {
  if (edge > 0.5 && edge < 1.5) return samplePx(mirrorInFrame(src));
  if (edge > 1.5 && outsideFrame(src)) return vec4(0.0);
  return samplePx(clamp(src, uFrameOrigin + 0.5, uFrameOrigin + uFrameSize - 0.5));
}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  // Radius 1 = half the frame's shorter side; positive distortion bulges (barrel).
  float norm = 0.5 * min(uFrameSize.x, uFrameSize.y);
  vec2 d = (px - uCenter) / norm;
  float r2 = dot(d, d);
  vec2 src = uCenter + d * norm * (1.0 + distortion * r2) / max(zoom, 1e-3);
  if (fringe <= 0.0) {
    outputColor = lensSample(src);
    return;
  }
  vec2 shift = d * r2 * fringe * uPxScale;
  vec4 g = lensSample(src);
  outputColor = vec4(lensSample(src + shift).r, g.g, lensSample(src - shift).b, g.a);
}`,
    { distortion: 0.35, zoom: 1, fringe: 0, edge: 0 },
  );

export const createKaleidoscopeEffect = () =>
  effect(
    'GalbeKaleidoscope',
    /* glsl */ `${FRAME}
uniform float segments;
uniform float angle;
uniform float zoom;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  vec2 d = (px - uCenter) / max(zoom, 1e-3);
  float r = length(d);
  float rot = radians(angle) + TAU * uPhase;
  float wedge = TAU / max(segments, 2.0);
  float th = mod(atan(d.y, d.x) - rot, wedge);
  th = min(th, wedge - th);
  vec2 src = uCenter + r * vec2(cos(th + rot), sin(th + rot));
  outputColor = samplePx(mirrorInFrame(src));
}`,
    { segments: 6, angle: 0, zoom: 1 },
  );

export const createMirrorEffect = () =>
  effect(
    'GalbeMirror',
    /* glsl */ `${FRAME}
uniform float mode; // 0 keep left, 1 right, 2 top, 3 bottom, 4 top-left quarter
uniform float angle;
vec2 reflectSide(vec2 px, vec2 n) {
  float s = dot(px - uCenter, n);
  return s > 0.0 ? px - 2.0 * s * n : px;
}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  float a = radians(angle);
  vec2 right = vec2(cos(a), sin(a));
  vec2 up = vec2(-right.y, right.x);
  if (mode < 0.5) px = reflectSide(px, right);
  else if (mode < 1.5) px = reflectSide(px, -right);
  else if (mode < 2.5) px = reflectSide(px, -up);
  else if (mode < 3.5) px = reflectSide(px, up);
  else px = reflectSide(reflectSide(px, right), -up);
  outputColor = samplePx(mirrorInFrame(px));
}`,
    { mode: 0, angle: 0 },
  );

export const createGridRepeatEffect = () =>
  effect(
    'GalbeGridRepeat',
    /* glsl */ `${FRAME}
uniform float columns;
uniform float rows;
uniform float gap;
uniform float stagger;
uniform float zoom;
uniform bool flip;
uniform vec3 gapColor;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  vec2 tile = uFrameSize / vec2(max(columns, 1.0), max(rows, 1.0));
  vec2 q = px - uFrameOrigin;
  // Rows count from the top, so stagger and mirroring start at the top-left tile.
  float row = floor((uFrameSize.y - q.y) / tile.y);
  q.x += stagger * tile.x * mod(row, 2.0);
  vec2 id = vec2(floor(q.x / tile.x), row);
  vec2 local = vec2(q.x - id.x * tile.x, q.y - floor(q.y / tile.y) * tile.y);
  float g = gap * uPxScale * 0.5;
  vec2 inner = max(tile - 2.0 * g, vec2(1.0));
  vec2 f = (local - g) / inner;
  if (f.x < 0.0 || f.y < 0.0 || f.x > 1.0 || f.y > 1.0) {
    outputColor = vec4(toLinear(gapColor), 1.0);
    return;
  }
  if (flip && mod(id.x + id.y, 2.0) > 0.5) f.x = 1.0 - f.x;
  // The frame, scaled to cover the tile, around the centre.
  float tileAspect = inner.x / inner.y;
  vec2 span = uFrameSize / max(zoom, 1e-3);
  if (span.x / tileAspect <= span.y) span.y = span.x / tileAspect;
  else span.x = span.y * tileAspect;
  outputColor = samplePx(mirrorInFrame(uCenter + (f - 0.5) * span));
}`,
    {
      columns: 3,
      rows: 3,
      gap: 0,
      stagger: 0,
      zoom: 1,
      flip: false,
      gapColor: new Color(0, 0, 0),
    },
  );

export const createMosaicEffect = () =>
  effect(
    'GalbeMosaic',
    /* glsl */ `
uniform float shape; // 0 squares, 1 hexagons, 2 dots
uniform float size;
uniform float gap;
uniform vec3 grout;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  float s = max(size * uPxScale, 2.0);
  vec2 p = (px - uCenter) / s;
  vec2 centre;
  float dist;
  if (shape > 0.5 && shape < 1.5) {
    // Pointy-top hexagons, neighbours one cell apart (in-radius 0.5).
    const vec2 r = vec2(1.0, 1.7320508);
    vec2 a = mod(p, r) - r * 0.5;
    vec2 b = mod(p - r * 0.5, r) - r * 0.5;
    vec2 gv = dot(a, a) < dot(b, b) ? a : b;
    centre = p - gv;
    vec2 g = abs(gv);
    dist = max(dot(g, vec2(0.5, 0.8660254)), g.x);
  } else {
    centre = floor(p) + 0.5;
    vec2 g = abs(p - centre);
    dist = shape < 0.5 ? max(g.x, g.y) : length(g);
  }
  float inner = 0.5 - gap * uPxScale / (2.0 * s);
  float aa = 1.0 / s;
  float inside = 1.0 - smoothstep(inner - aa, inner + aa, dist);
  vec4 c = samplePx(uCenter + centre * s);
  outputColor = mix(vec4(toLinear(grout), 1.0), c, inside);
}`,
    { shape: 1, size: 28, gap: 2, grout: new Color(0.06, 0.06, 0.08) },
  );

export const createPixelSortEffect = () =>
  effect(
    'GalbePixelSort',
    /* glsl */ `
uniform float direction; // 0 down, 1 up, 2 right, 3 left
uniform float low;
uniform float high;
uniform float length_;
uniform float order; // 0 dark first, 1 light first
const int STEPS = 32;
float lumaAt(vec2 px) { return luma(clamp(toSrgb(samplePx(px).rgb), 0.0, 1.0)); }
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  float l0 = luma(clamp(toSrgb(inputColor.rgb), 0.0, 1.0));
  if (l0 < low || l0 > high || length_ <= 0.0) {
    outputColor = inputColor;
    return;
  }
  vec2 d = direction < 0.5 ? vec2(0.0, -1.0)
    : direction < 1.5 ? vec2(0.0, 1.0)
    : direction < 2.5 ? vec2(1.0, 0.0)
    : vec2(-1.0, 0.0);
  float stepPx = max(length_ * uPxScale / float(STEPS), 1.0);
  float a = dot(px, d);
  vec2 base = px - d * a;
  // Samples sit on a fixed grid along the axis, so every pixel of a run sees the same run.
  float i0 = floor(a / stepPx);
  float start = i0;
  float end = i0;
  float lo = l0;
  float hi = l0;
  for (int i = 1; i <= STEPS; i++) {
    float k = i0 - float(i);
    float l = lumaAt(base + d * (k + 0.5) * stepPx);
    if (l < low || l > high) break;
    start = k;
    lo = min(lo, l);
    hi = max(hi, l);
  }
  for (int i = 1; i <= STEPS; i++) {
    float k = i0 + float(i);
    float l = lumaAt(base + d * (k + 0.5) * stepPx);
    if (l < low || l > high) break;
    end = k;
    lo = min(lo, l);
    hi = max(hi, l);
  }
  float span = end - start + 1.0;
  if (span < 2.0) {
    outputColor = inputColor;
    return;
  }
  float t = clamp((a / stepPx - start) / span, 0.0, 1.0);
  float target = mix(lo, hi, order < 0.5 ? t : 1.0 - t);
  // The run's sample whose brightness is closest to where this pixel falls once sorted.
  vec4 best = inputColor;
  float bestDistance = 2.0;
  for (int i = 0; i <= 2 * STEPS; i++) {
    float k = start + float(i);
    if (k > end) break;
    vec4 c = samplePx(base + d * (k + 0.5) * stepPx);
    float dl = abs(luma(clamp(toSrgb(c.rgb), 0.0, 1.0)) - target);
    if (dl < bestDistance) {
      bestDistance = dl;
      best = c;
    }
  }
  outputColor = best;
}`,
    { direction: 0, low: 0.3, high: 0.95, length_: 220, order: 0 },
  );

export const createRisographEffect = () =>
  effect(
    'GalbeRisograph',
    /* glsl */ `
uniform vec3 inkA;
uniform vec3 inkB;
uniform vec3 paper;
uniform float misregistration;
uniform float grain;
uniform float grainSize;
uniform float contrast;
uniform float seed;
// Coverage of the two inks that best reproduces a colour printed on the paper
// (least squares on paper − a·paper·(1 − inkA) − b·paper·(1 − inkB)).
vec2 separate(vec3 c) {
  vec3 u = paper * (1.0 - inkA);
  vec3 v = paper * (1.0 - inkB);
  vec3 r = paper - c;
  float uu = dot(u, u);
  float uv2 = dot(u, v);
  float vv = dot(v, v);
  float det = uu * vv - uv2 * uv2;
  if (abs(det) < 1e-5) return vec2(clamp(dot(r, u) / max(uu, 1e-5), 0.0, 1.0), 0.0);
  float a = (dot(r, u) * vv - dot(r, v) * uv2) / det;
  float b = (dot(r, v) * uu - dot(r, u) * uv2) / det;
  return clamp(vec2(a, b), 0.0, 1.0);
}
vec3 prepared(vec4 s) {
  vec3 c = clamp(toSrgb(s.rgb), 0.0, 1.0);
  return clamp((c - 0.5) * (1.0 + contrast) + 0.5, 0.0, 1.0);
}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  vec2 shift = vec2(0.8, -0.6) * misregistration * uPxScale;
  float a = separate(prepared(inputColor)).x;
  float b = separate(prepared(samplePx(px + shift))).y;
  vec2 cell = floor(px / max(grainSize * uPxScale, 1.0));
  a = clamp(a + (hash12(cell + seed * 1.7) - 0.5) * grain * (1.0 - a * 0.4), 0.0, 1.0);
  b = clamp(b + (hash12(cell + seed * 3.1 + 41.3) - 0.5) * grain * (1.0 - b * 0.4), 0.0, 1.0);
  vec3 printed = paper * mix(vec3(1.0), inkA, a) * mix(vec3(1.0), inkB, b);
  outputColor = vec4(toLinear(printed), 1.0);
}`,
    {
      inkA: new Color(1, 0.28, 0.69),
      inkB: new Color(0, 0.47, 0.75),
      paper: new Color(0.96, 0.94, 0.9),
      misregistration: 3,
      grain: 0.55,
      grainSize: 1.5,
      contrast: 0.15,
      seed: 4,
    },
  );

export const createWatercolourEffect = () =>
  effect(
    'GalbeWatercolour',
    /* glsl */ `${NOISE}${FRAME}
uniform float wobble;
uniform float bleed;
uniform float edges;
uniform float granulation;
uniform float paper;
uniform vec3 paperColor;
uniform float seed;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  vec2 q = px / (48.0 * uPxScale) + seed * 3.17;
  vec2 p = px + vec2(gnoise(q), gnoise(q + 7.31)) * wobble * uPxScale;
  float r = bleed * uPxScale;
  vec4 centre = samplePx(p);
  vec3 sum = clamp(toSrgb(centre.rgb), 0.0, 1.0);
  vec3 squares = sum * sum;
  float alpha = centre.a;
  for (int i = 0; i < 8; i++) {
    float angle = float(i) * 2.39996323 + 0.5;
    vec4 s = samplePx(p + r * sqrt((float(i) + 0.5) / 8.0) * vec2(cos(angle), sin(angle)));
    vec3 c = clamp(toSrgb(s.rgb), 0.0, 1.0);
    sum += c;
    squares += c * c;
    alpha += s.a;
  }
  vec3 mean = sum / 9.0;
  alpha /= 9.0;
  vec3 variance = max(squares / 9.0 - mean * mean, 0.0);
  float edge = clamp(sqrt(variance.r + variance.g + variance.b) * 3.0, 0.0, 1.0);
  // Pigment pools at the edges of washes, and settles in the paper's grain.
  vec3 pigment = mix(mean, mean * mean, edge * edges);
  float settle = 0.5 + 0.5 * gnoise(px / (2.5 * uPxScale) + seed);
  pigment *= 1.0 - granulation * 0.35 * settle * (1.0 - luma(pigment));
  float tooth = 0.5 + 0.3 * gnoise(px / (6.0 * uPxScale) + 31.7) + 0.2 * gnoise(px / (1.5 * uPxScale));
  vec3 sheet = paperColor * (1.0 - paper * 0.12 * tooth);
  // Washes are transparent: where the image is, they tint the sheet.
  vec3 result = mix(sheet, pigment * (1.0 - paper * 0.08 * tooth), alpha);
  outputColor = vec4(toLinear(clamp(result, 0.0, 1.0)), 1.0);
}`,
    {
      wobble: 6,
      bleed: 4,
      edges: 0.6,
      granulation: 0.35,
      paper: 0.5,
      paperColor: new Color(0.98, 0.97, 0.93),
      seed: 2,
    },
  );

export const createOilPaintEffect = () =>
  effect(
    'GalbeOilPaint',
    /* glsl */ `${FRAME}
uniform float radius;
uniform float relief;
uniform float texture_;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  float r = max(radius * uPxScale, 1.0);
  float stepPx = r / 3.0;
  // Kuwahara: the mean of the quadrant with the least variance.
  vec3 m0 = vec3(0.0); vec3 m1 = vec3(0.0); vec3 m2 = vec3(0.0); vec3 m3 = vec3(0.0);
  vec3 s0 = vec3(0.0); vec3 s1 = vec3(0.0); vec3 s2 = vec3(0.0); vec3 s3 = vec3(0.0);
  for (int j = 0; j <= 3; j++) {
    for (int i = 0; i <= 3; i++) {
      vec2 o = vec2(float(i), float(j)) * stepPx;
      vec3 c0 = srgbAt(px + vec2(-o.x, -o.y)); m0 += c0; s0 += c0 * c0;
      vec3 c1 = srgbAt(px + vec2(o.x, -o.y)); m1 += c1; s1 += c1 * c1;
      vec3 c2 = srgbAt(px + vec2(o.x, o.y)); m2 += c2; s2 += c2 * c2;
      vec3 c3 = srgbAt(px + vec2(-o.x, o.y)); m3 += c3; s3 += c3 * c3;
    }
  }
  m0 /= 16.0; m1 /= 16.0; m2 /= 16.0; m3 /= 16.0;
  vec3 v0 = abs(s0 / 16.0 - m0 * m0);
  vec3 v1 = abs(s1 / 16.0 - m1 * m1);
  vec3 v2 = abs(s2 / 16.0 - m2 * m2);
  vec3 v3 = abs(s3 / 16.0 - m3 * m3);
  float e0 = v0.r + v0.g + v0.b;
  float e1 = v1.r + v1.g + v1.b;
  float e2 = v2.r + v2.g + v2.b;
  float e3 = v3.r + v3.g + v3.b;
  vec3 result = m0;
  float best = e0;
  if (e1 < best) { best = e1; result = m1; }
  if (e2 < best) { best = e2; result = m2; }
  if (e3 < best) { best = e3; result = m3; }
  // Impasto: the paint's brightness as a height field, lit from the top-left.
  float h = r * 0.5;
  float gx = luma(srgbAt(px + vec2(h, 0.0))) - luma(srgbAt(px - vec2(h, 0.0)));
  float gy = luma(srgbAt(px + vec2(0.0, h))) - luma(srgbAt(px - vec2(0.0, h)));
  result *= 1.0 + (gy - gx) * relief * 1.5;
  // Canvas weave.
  vec2 w = px / (3.0 * uPxScale);
  result *= 1.0 - texture_ * 0.12 * (sin(w.x * 3.1) * sin(w.y * 3.1) * 0.5 + 0.5);
  outputColor = vec4(toLinear(clamp(result, 0.0, 1.0)), inputColor.a);
}`,
    { radius: 6, relief: 0.3, texture_: 0.25 },
  );

export const createToonEffect = () =>
  effect(
    'GalbeToon',
    /* glsl */ `
uniform float mode; // 0 toon, 1 lines on paper, 2 lines over the image
uniform float levels;
uniform float thickness;
uniform float threshold;
uniform vec3 ink;
uniform vec3 paper;
float lumaAt(vec2 px) {
  vec4 s = samplePx(px);
  // Silhouettes against transparency count as edges too.
  return luma(clamp(toSrgb(s.rgb), 0.0, 1.0)) * 0.8 + s.a * 0.2;
}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  float t = max(thickness * uPxScale, 0.5);
  float tl = lumaAt(px + vec2(-t, t));
  float tc = lumaAt(px + vec2(0.0, t));
  float tr = lumaAt(px + vec2(t, t));
  float ml = lumaAt(px + vec2(-t, 0.0));
  float mr = lumaAt(px + vec2(t, 0.0));
  float bl = lumaAt(px + vec2(-t, -t));
  float bc = lumaAt(px + vec2(0.0, -t));
  float br = lumaAt(px + vec2(t, -t));
  float gx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl);
  float gy = (tl + 2.0 * tc + tr) - (bl + 2.0 * bc + br);
  float cut = mix(1.2, 0.08, threshold);
  float edge = smoothstep(cut, cut * 1.6, length(vec2(gx, gy)));
  vec3 c = clamp(toSrgb(inputColor.rgb), 0.0, 1.0);
  if (mode < 0.5) {
    float l = luma(c);
    float band = (floor(l * levels) + 0.5) / levels;
    vec3 flat_ = clamp(c * (band / max(l, 1e-3)), 0.0, 1.0);
    outputColor = vec4(toLinear(mix(flat_, ink, edge)), max(inputColor.a, edge));
  } else if (mode < 1.5) {
    outputColor = vec4(toLinear(mix(paper, ink, edge)), 1.0);
  } else {
    outputColor = vec4(toLinear(mix(c, ink, edge)), max(inputColor.a, edge));
  }
}`,
    {
      mode: 0,
      levels: 4,
      thickness: 1.5,
      threshold: 0.6,
      ink: new Color(0.07, 0.07, 0.07),
      paper: new Color(0.99, 0.99, 0.97),
    },
  );

export const createCrtEffect = () =>
  effect(
    'GalbeCrt',
    /* glsl */ `${FRAME}
uniform float curvature;
uniform float scanlines;
uniform float scanlineStrength;
uniform float mask; // 0 aperture grille, 1 slot mask, 2 none
uniform float maskStrength;
uniform float glow;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  vec2 q = (px - uFrameOrigin) / uFrameSize * 2.0 - 1.0;
  vec2 w = q + q * (q.yx * q.yx) * curvature * 0.3;
  vec2 e = abs(w);
  if (e.x > 1.0 || e.y > 1.0) {
    outputColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  vec2 src = uFrameOrigin + (w * 0.5 + 0.5) * uFrameSize;
  vec3 c = srgbAt(src);
  float g = 2.5 * uPxScale;
  vec3 halo = (srgbAt(src + vec2(g, 0.0)) + srgbAt(src - vec2(g, 0.0)) +
    srgbAt(src + vec2(0.0, g)) + srgbAt(src - vec2(0.0, g))) * 0.25;
  c = c + halo * halo * glow * 0.8;
  float pitch = max(scanlines * uPxScale, 1.0);
  float line = 0.5 + 0.5 * cos(TAU * (src.y - uFrameOrigin.y) / pitch);
  c *= mix(1.0, 0.45 + 0.75 * line, scanlineStrength);
  if (mask < 1.5) {
    float cell = max(pitch / 3.0, 1.0);
    float shift = mask > 0.5 ? mod(floor(px.y / pitch), 2.0) * 1.5 : 0.0;
    float column = mod(floor(px.x / cell + shift), 3.0);
    vec3 phosphor = column < 0.5 ? vec3(1.0, 0.25, 0.25)
      : column < 1.5 ? vec3(0.25, 1.0, 0.25)
      : vec3(0.25, 0.25, 1.0);
    c *= mix(vec3(1.0), phosphor * 1.7, maskStrength);
  }
  // A faint bright band rolling down the tube (once per cycle).
  float y = 1.0 - (src.y - uFrameOrigin.y) / uFrameSize.y;
  float roll = fract(y - uPhase) - 0.5;
  c *= 1.0 + 0.07 * exp(-roll * roll * 120.0);
  // Tube shading and rounded corners.
  float corner = 1.0 - smoothstep(0.0, 0.03, length(max(e - 0.94, 0.0)) - 0.03);
  c *= clamp(1.0 - dot(w, w) * 0.15, 0.0, 1.0) * corner;
  outputColor = vec4(toLinear(clamp(c, 0.0, 1.0)), 1.0);
}`,
    {
      curvature: 0.25,
      scanlines: 3,
      scanlineStrength: 0.5,
      mask: 0,
      maskStrength: 0.35,
      glow: 0.3,
    },
  );

export const createGradientMapEffect = () =>
  effect(
    'GalbeGradientMap',
    /* glsl */ `
uniform float count; // 0: two colours, 1: three, 2: four
uniform vec3 color1;
uniform vec3 color2;
uniform vec3 color3;
uniform vec3 color4;
uniform float contrast;
uniform bool reverse;
uniform float mix_;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  float a = inputColor.a;
  vec3 c = clamp(toSrgb(inputColor.rgb / max(a, 1e-4)), 0.0, 1.0);
  float l = clamp((luma(c) - 0.5) * (1.0 + contrast) + 0.5, 0.0, 1.0);
  if (reverse) l = 1.0 - l;
  float x = l * (count + 1.0);
  vec3 g = x < 1.0 ? mix(color1, color2, x)
    : x < 2.0 ? mix(color2, color3, x - 1.0)
    : mix(color3, color4, x - 2.0);
  outputColor = vec4(toLinear(mix(c, g, mix_)) * a, a);
}`,
    {
      count: 1,
      color1: new Color(0.1, 0.04, 0.23),
      color2: new Color(0.88, 0.27, 0.48),
      color3: new Color(1, 0.82, 0.48),
      color4: new Color(1, 1, 1),
      contrast: 0,
      reverse: false,
      mix_: 1,
    },
    false,
  );

export const createTiltShiftEffect = () =>
  effect(
    'GalbeTiltShift',
    /* glsl */ `
uniform float focus;
uniform float transition;
uniform float blur;
uniform float angle;
uniform float boost;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  float a = radians(angle);
  vec2 normal = vec2(-sin(a), cos(a));
  float d = abs(dot(px - uCenter, normal)) / uFrameSize.y;
  float band = focus * 0.5;
  float r = blur * uPxScale * smoothstep(band, band + transition * 0.5 + 1e-4, d);
  vec4 c = inputColor;
  if (r >= 0.5) {
    vec4 acc = inputColor;
    for (int i = 0; i < 24; i++) {
      float k = (float(i) + 0.5) / 24.0;
      float angle_ = float(i) * 2.39996323;
      acc += samplePx(px + sqrt(k) * r * vec2(cos(angle_), sin(angle_)));
    }
    c = acc / 25.0;
  }
  vec3 s = clamp(toSrgb(c.rgb), 0.0, 1.0);
  s = mix(vec3(luma(s)), s, 1.0 + boost * 0.6);
  s = (s - 0.5) * (1.0 + boost * 0.15) + 0.5;
  outputColor = vec4(toLinear(clamp(s, 0.0, 1.0)), c.a);
}`,
    { focus: 0.18, transition: 0.3, blur: 14, angle: 0, boost: 0.2 },
  );

export const createGlassLensEffect = () =>
  effect(
    'GalbeGlassLens',
    /* glsl */ `
uniform float shape; // 0 circle, 1 rounded square, 2 pill
uniform float radius;
uniform float refraction;
uniform float bevel;
uniform float dispersion;
uniform float frost;
uniform float highlight;
uniform vec3 tint;
float sdBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float lensSd(vec2 d, float R) {
  if (shape < 0.5) return length(d) - R;
  if (shape < 1.5) return sdBox(d, vec2(R), R * 0.35);
  return sdBox(d, vec2(R * 1.6, R * 0.7), R * 0.7);
}
vec4 frosted(vec2 p, float r) {
  if (r < 0.5) return samplePx(p);
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 12; i++) {
    float k = (float(i) + 0.5) / 12.0;
    float angle = float(i) * 2.39996323;
    acc += samplePx(p + sqrt(k) * r * vec2(cos(angle), sin(angle)));
  }
  return acc / 12.0;
}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  float R = max(radius * uPxScale, 1.0);
  vec2 d = px - uCenter;
  float sd = lensSd(d, R);
  if (sd > 1.5) {
    outputColor = inputColor;
    return;
  }
  vec2 n = vec2(lensSd(d + vec2(1.0, 0.0), R) - lensSd(d - vec2(1.0, 0.0), R),
    lensSd(d + vec2(0.0, 1.0), R) - lensSd(d - vec2(0.0, 1.0), R));
  n = n / max(length(n), 1e-5);
  float t = clamp(-sd / max(bevel * R, 1.0), 0.0, 1.0);
  float rim = 1.0 - t;
  float slope = rim * rim;
  // Magnifies the middle, bends light inwards at the rim.
  vec2 src = uCenter + d / (1.0 + refraction * 0.45) - n * slope * refraction * R * 0.3;
  vec2 split = n * dispersion * uPxScale * (0.3 + slope);
  float fr = frost * uPxScale;
  vec4 g = frosted(src, fr);
  vec3 col = vec3(frosted(src + split, fr).r, g.g, frosted(src - split, fr).b) * toLinear(tint);
  vec3 normal3 = normalize(vec3(n * slope * 1.8, 1.0));
  vec3 light = normalize(vec3(-0.45, 0.55, 0.7));
  float spec = pow(max(dot(reflect(-light, normal3), vec3(0.0, 0.0, 1.0)), 0.0), 18.0);
  float rimLight = smoothstep(0.75, 1.0, rim) * 0.35;
  float shine = (spec * 0.9 + rimLight) * highlight;
  col += shine;
  col *= 1.0 - smoothstep(0.6, 1.0, rim) * max(dot(n, vec2(0.7071, -0.7071)), 0.0) * 0.25;
  float coverage = 1.0 - smoothstep(-1.0, 1.0, sd);
  outputColor = mix(inputColor, vec4(col, max(g.a, clamp(shine, 0.0, 1.0))), coverage);
}`,
    {
      shape: 0,
      radius: 220,
      refraction: 0.6,
      bevel: 0.45,
      dispersion: 4,
      frost: 0,
      highlight: 0.6,
      tint: new Color(1, 1, 1),
    },
  );
