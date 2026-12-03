import { GalbeEffect, srgb } from './customEffects.ts';

/*
 * The v0.5 effects. Same conventions as `customEffects.ts`: full-frame render pixels
 * (`framePx`), document pixels × `uPxScale`, frame heights × `frameH()`, colours in sRGB.
 * Centred effects read `uCenter`; animated ones read `uFlow` (cycles, loop-safe).
 *
 * Distortions sample with `frameSample` (clamped to the frame) or `mirrorPx`, so they never
 * read past the image; their reach is declared to the stack for export tile padding.
 */

// --- distort ----------------------------------------------------------------------------

export const createLiquidEffect = () =>
  new GalbeEffect(
    'GalbeLiquid',
    /* glsl */ `
uniform float amount;
uniform float scale;
uniform float detail;
uniform float focus;
uniform float radius;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  vec2 p = px / max(scale * uPxScale, 1.0);
  // A slow flow field bends a second one (domain warping); both loop with the flow.
  vec2 w = vec2(loopNoise(p * 0.7 + 3.1, uFlow, 1.2), loopNoise(p * 0.7 + 7.7, uFlow + 0.25, 1.2));
  vec2 q = p + w * (0.6 + detail * 1.4);
  vec2 d = vec2(loopNoise(q, uFlow, 2.0), loopNoise(q + 19.3, -uFlow, 2.0));
  d += detail * 0.5 * vec2(gnoise(q * 2.3 + d * 2.0 + 41.0), gnoise(q * 2.3 - d * 2.0 + 13.0));
  float r = length(px - uCenter) / max(radius * frameH(), 1.0);
  float falloff = exp(-r * r * 2.0);
  vec2 offset = d * amount * uPxScale * 1.6 * mix(1.0, falloff, focus);
  // Moving the centre drags the liquid along (pointer, drag or an auto path).
  vec2 push = -uVelocity * frameH() * 0.1 * falloff;
  float limit = max(amount * uPxScale * 3.0, 1.0);
  offset += push * min(1.0, limit / max(length(push), 1e-3));
  outputColor = frameSample(px + offset);
}`,
    { amount: 40, scale: 260, detail: 0.5, focus: 0, radius: 0.35 },
    true,
  );

export const createRippleEffect = () =>
  new GalbeEffect(
    'GalbeRipple',
    /* glsl */ `
uniform float amplitude;
uniform float wavelength;
uniform float reach;
uniform float shading;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  vec2 d = px - uCenter;
  float r = length(d);
  float wl = max(wavelength * uPxScale, 2.0);
  float phase = r / wl - uFlow;
  float envelope = exp(-pow(r / max(reach * frameH(), 1.0), 2.0));
  vec2 dir = r > 1e-3 ? d / r : vec2(0.0);
  float amp = amplitude * uPxScale * envelope;
  vec4 c = frameSample(px - dir * sin(TAU * phase) * amp);
  float slope = cos(TAU * phase) * min(1.0, amp / wl * 6.0);
  c.rgb *= max(0.0, 1.0 + slope * shading * 0.6);
  outputColor = c;
}`,
    { amplitude: 12, wavelength: 70, reach: 0.8, shading: 0.25 },
    true,
  );

export const createWavesEffect = () =>
  new GalbeEffect(
    'GalbeWaves',
    /* glsl */ `
uniform float amplitude;
uniform float wavelength;
uniform float angle;
uniform bool crossed;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  vec2 p = px - uFrameOrigin;
  float a = radians(angle);
  vec2 dir = vec2(cos(a), sin(a));
  vec2 nrm = vec2(-dir.y, dir.x);
  float wl = max(wavelength * uPxScale, 2.0);
  float amp = amplitude * uPxScale;
  vec2 offset = nrm * sin(TAU * (dot(p, dir) / wl - uFlow)) * amp;
  if (crossed) offset += dir * sin(TAU * (dot(p, nrm) / wl - uFlow) + 1.7) * amp;
  outputColor = frameSample(px + offset);
}`,
    { amplitude: 16, wavelength: 180, angle: 0, crossed: false },
    true,
  );

export const createMeltEffect = () =>
  new GalbeEffect(
    'GalbeMelt',
    /* glsl */ `
uniform float amount;
uniform float width;
uniform float variation;
uniform float direction; // 0 down, 1 up, 2 left, 3 right
uniform float seed;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  vec2 lo = uFrameOrigin;
  vec2 hi = uFrameOrigin + uFrameSize;
  vec2 dir;
  float t;
  float across;
  if (direction < 0.5) { dir = vec2(0.0, -1.0); t = (hi.y - px.y) / uFrameSize.y; across = px.x; }
  else if (direction < 1.5) { dir = vec2(0.0, 1.0); t = (px.y - lo.y) / uFrameSize.y; across = px.x; }
  else if (direction < 2.5) { dir = vec2(-1.0, 0.0); t = (hi.x - px.x) / uFrameSize.x; across = px.y; }
  else { dir = vec2(1.0, 0.0); t = (px.x - lo.x) / uFrameSize.x; across = px.y; }
  float column = across / max(width * uPxScale, 1.0);
  float smoothN = gnoise(vec2(column, seed * 1.37)) * 0.7 + 0.5;
  float id = floor(column);
  float drip = mix(hash12(vec2(id, seed)), hash12(vec2(id + 1.0, seed)), smoothstep(0.0, 1.0, fract(column)));
  float n = clamp(mix(smoothN, drip, 0.5), 0.0, 1.0);
  float pulse = 0.8 + 0.2 * sin(TAU * (uFlow + n));
  float len = amount * uPxScale * mix(1.0, n * 1.6, variation) * pulse;
  float ramp = pow(clamp(t, 0.0, 1.0), 0.8);
  outputColor = frameSample(px - dir * len * ramp);
}`,
    { amount: 140, width: 36, variation: 0.7, direction: 0, seed: 3 },
    true,
  );

export const createStretchEffect = () =>
  new GalbeEffect(
    'GalbeStretch',
    /* glsl */ `
uniform float angle;
uniform float keep;
uniform float amount;
uniform float sides; // 0 both, 1 positive, 2 negative
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  float a = radians(angle);
  vec2 dir = vec2(cos(a), sin(a));
  vec2 d = px - uCenter;
  float along = dot(d, dir);
  vec2 perp = d - dir * along;
  float half_ = keep * uPxScale * 0.5;
  float m = abs(along);
  bool side = sides < 0.5 || (sides < 1.5 ? along > 0.0 : along < 0.0);
  if (m > half_ && side) along = sign(along) * (half_ + (m - half_) * (1.0 - amount));
  outputColor = frameSample(uCenter + perp + dir * along);
}`,
    { angle: 0, keep: 360, amount: 1, sides: 0 },
    true,
  );

export const createLensDistortionEffect = () =>
  new GalbeEffect(
    'GalbeLensDistortion',
    /* glsl */ `
uniform float amount;
uniform float zoom;
uniform float fringe;
uniform float edges; // 0 mirror, 1 stretch, 2 empty
vec4 sampleEdge(vec2 p) {
  if (edges < 0.5) return frameSample(mirrorPx(p));
  if (edges < 1.5) return frameSample(p);
  if (any(lessThan(p, uFrameOrigin)) || any(greaterThan(p, uFrameOrigin + uFrameSize)))
    return vec4(0.0);
  return frameSample(p);
}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 d = framePx(uv) - uCenter;
  vec2 q = d / (0.5 * length(uFrameSize));
  float r2 = dot(q, q);
  vec3 k = amount * vec3(1.0 + fringe * 0.15, 1.0, 1.0 - fringe * 0.15);
  vec3 f = (1.0 + k * r2 + 0.25 * k * r2 * r2) / zoom;
  vec4 g = sampleEdge(uCenter + d * f.g);
  float r = sampleEdge(uCenter + d * f.r).r;
  float b = sampleEdge(uCenter + d * f.b).b;
  outputColor = vec4(r, g.g, b, g.a);
}`,
    { amount: 0.3, zoom: 1, fringe: 0.15, edges: 0 },
    true,
  );

export const createGlassLensEffect = () =>
  new GalbeEffect(
    'GalbeGlassLens',
    /* glsl */ `
uniform float radius;
uniform float refraction;
uniform float shape; // 0 sphere, 1 magnifier
uniform float dispersion;
uniform float frost;
uniform float rim;
vec4 refracted(vec2 px, vec2 d, float R, float h, float r, float k, float blur) {
  float m = shape < 0.5
    ? 1.0 - k * 0.55 * h
    : 1.0 - k * 0.5 * smoothstep(1.0, 0.8, r);
  vec2 src = uCenter + d * R * m;
  if (blur < 0.5) return frameSample(src);
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 2.39996;
    float s = blur * sqrt((float(i) + 0.5) / 8.0);
    acc += frameSample(src + s * vec2(cos(a), sin(a)));
  }
  return acc / 8.0;
}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  float R = max(radius * frameH(), 1.0);
  vec2 d = (px - uCenter) / R;
  float r = length(d);
  if (r >= 1.0) { outputColor = inputColor; return; }
  float h = sqrt(max(1.0 - r * r, 0.0));
  float blur = frost * R * 0.08;
  vec4 g = refracted(px, d, R, h, r, refraction, blur);
  vec3 c = g.rgb;
  if (dispersion > 0.0) {
    c.r = refracted(px, d, R, h, r, refraction * (1.0 + dispersion * 0.12), blur).r;
    c.b = refracted(px, d, R, h, r, refraction * (1.0 - dispersion * 0.12), blur).b;
  }
  // Rim light and a soft highlight, as if lit from the top left.
  vec3 n = normalize(vec3(d, h));
  float spec = pow(max(dot(n, normalize(vec3(-0.45, 0.55, 0.7))), 0.0), 60.0);
  float fresnel = pow(1.0 - h, 3.0);
  c += rim * (fresnel * 0.6 + spec * 1.5) * vec3(1.0);
  float aa = smoothstep(1.0, 1.0 - 1.5 / R, r);
  outputColor = mix(inputColor, vec4(c, max(g.a, rim * fresnel)), aa);
}`,
    { radius: 0.22, refraction: 0.6, shape: 0, dispersion: 0.3, frost: 0, rim: 0.5 },
    true,
  );

export const createKaleidoscopeEffect = () =>
  new GalbeEffect(
    'GalbeKaleidoscope',
    /* glsl */ `
uniform float segments;
uniform float rotation;
uniform float zoom;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 d = framePx(uv) - uCenter;
  float r = length(d) / max(zoom, 0.01);
  float seg = TAU / max(segments, 1.0);
  float a = atan(d.y, d.x) - radians(rotation) - TAU * uFlow / max(segments, 1.0);
  a = mod(a, seg);
  a = abs(a - seg * 0.5);
  // The mirrored slice is centred on the line from the centre to the right.
  float source = a - seg * 0.25;
  outputColor = frameSample(mirrorPx(uCenter + r * vec2(cos(source), sin(source))));
}`,
    { segments: 6, rotation: 0, zoom: 1 },
    true,
  );

export const createMirrorEffect = () =>
  new GalbeEffect(
    'GalbeMirror',
    /* glsl */ `
uniform float axis; // 0 vertical (left ↔ right), 1 horizontal (top ↔ bottom), 2 both
uniform bool swap;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  vec2 c = uCenter;
  if (axis < 0.5 || axis > 1.5) {
    if (swap ? px.x < c.x : px.x > c.x) px.x = 2.0 * c.x - px.x;
  }
  if (axis > 0.5) {
    if (swap ? px.y > c.y : px.y < c.y) px.y = 2.0 * c.y - px.y;
  }
  outputColor = frameSample(mirrorPx(px));
}`,
    { axis: 0, swap: false },
    true,
  );

export const createGridRepeatEffect = () =>
  new GalbeEffect(
    'GalbeGridRepeat',
    /* glsl */ `
uniform float columns;
uniform float rows;
uniform float gap;
uniform vec3 gapColor;
uniform float offset;
uniform bool mirror;
uniform float scroll; // 0 right, 1 left, 2 up, 3 down
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  vec2 tile = uFrameSize / vec2(max(columns, 1.0), max(rows, 1.0));
  vec2 rel = (px - uCenter) / tile + 0.5;
  vec2 dir = scroll < 0.5 ? vec2(1.0, 0.0) : scroll < 1.5 ? vec2(-1.0, 0.0) : scroll < 2.5 ? vec2(0.0, 1.0) : vec2(0.0, -1.0);
  rel -= dir * uFlow;
  rel.x += offset * mod(floor(rel.y), 2.0);
  vec2 cell = floor(rel);
  vec2 f = fract(rel);
  if (mirror) f = mix(f, 1.0 - f, mod(cell, 2.0));
  vec2 g = min(vec2(gap * uPxScale) / tile, vec2(0.9));
  vec2 inner = (f - g * 0.5) / (1.0 - g);
  vec2 edge = min(inner, 1.0 - inner) * tile * (1.0 - g);
  float inside = clamp(min(edge.x, edge.y) + 0.5, 0.0, 1.0);
  if (gap <= 0.0) inside = 1.0;
  vec4 c = frameSample(uFrameOrigin + clamp(inner, 0.0, 1.0) * uFrameSize);
  outputColor = mix(vec4(toLinear(gapColor), 1.0), c, inside);
}`,
    {
      columns: 3,
      rows: 3,
      gap: 0,
      gapColor: srgb('#0d0d10'),
      offset: 0,
      mirror: false,
      scroll: 0,
    },
    true,
  );

// --- stylise ----------------------------------------------------------------------------

export const createMosaicEffect = () =>
  new GalbeEffect(
    'GalbeMosaic',
    /* glsl */ `
uniform float shape; // 0 squares, 1 hexagons, 2 dots
uniform float size;
uniform float gap;
uniform vec3 gapColor;
uniform float relief;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  float s = max(size * uPxScale, 2.0);
  vec2 centre;
  vec2 local;
  float edge; // distance to the tile's border, in render pixels
  if (shape > 0.5 && shape < 1.5) {
    // Pointy-top hexagons, centres s apart horizontally.
    vec2 r = vec2(1.0, 1.7320508);
    vec2 p = px / s;
    vec2 a = mod(p, r) - r * 0.5;
    vec2 b = mod(p - r * 0.5, r) - r * 0.5;
    vec2 gv = dot(a, a) < dot(b, b) ? a : b;
    centre = (p - gv) * s;
    local = gv * s;
    vec2 q = abs(gv);
    float hex = max(dot(q, vec2(0.8660254, 0.5)), q.y);
    edge = (0.5 - hex) * s;
  } else {
    vec2 cell = floor(px / s);
    centre = (cell + 0.5) * s;
    local = px - centre;
    edge = shape < 0.5
      ? s * 0.5 - max(abs(local.x), abs(local.y))
      : s * 0.5 - length(local);
  }
  vec4 c = frameSample(centre);
  float g = gap * uPxScale * 0.5;
  float inside = smoothstep(g - 0.6, g + 0.6, edge);
  if (gap <= 0.0 && shape < 1.5) inside = 1.0;
  float bevel = smoothstep(s * 0.22, 0.0, edge - g);
  float light = dot(normalize(local + 1e-4), vec2(-0.7071, 0.7071));
  c.rgb *= max(0.0, 1.0 + relief * bevel * light * 0.6);
  outputColor = mix(vec4(toLinear(gapColor), 1.0), c, inside);
}`,
    { shape: 1, size: 24, gap: 2, gapColor: srgb('#121214'), relief: 0.25 },
    true,
  );

export const createPixelSortEffect = () =>
  new GalbeEffect(
    'GalbePixelSort',
    /* glsl */ `
uniform float direction; // 0 down, 1 up, 2 right, 3 left
uniform float low;
uniform float high;
uniform float span;
uniform float sortBy; // 0 brightness, 1 hue, 2 saturation
float sortKey(vec3 linear) {
  vec3 c = clamp(toSrgb(linear), 0.0, 1.0);
  if (sortBy < 0.5) return luma(c);
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  float delta = mx - mn;
  if (sortBy > 1.5) return mx > 0.0 ? delta / mx : 0.0;
  if (delta < 1e-5) return 0.0;
  float h = mx == c.r ? mod((c.g - c.b) / delta, 6.0) : mx == c.g ? (c.b - c.r) / delta + 2.0 : (c.r - c.g) / delta + 4.0;
  return h / 6.0;
}
bool sorted(float k) { return k >= min(low, high) && k <= max(low, high); }
const int STEPS = 40;
const int K = 12;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  if (!sorted(sortKey(inputColor.rgb))) { outputColor = inputColor; return; }
  vec2 px = framePx(uv);
  vec2 dir = direction < 0.5 ? vec2(0.0, -1.0) : direction < 1.5 ? vec2(0.0, 1.0) : direction < 2.5 ? vec2(1.0, 0.0) : vec2(-1.0, 0.0);
  float stride = max(1.0, span * uPxScale / float(STEPS));
  float back = 0.0;
  for (int i = 1; i <= STEPS; i++) {
    vec2 q = px - dir * stride * float(i);
    if (any(lessThan(q, vec2(0.0))) || any(greaterThan(q, uFull))) break;
    if (!sorted(sortKey(frameSample(q).rgb))) break;
    back = stride * float(i);
  }
  float fwd = 0.0;
  for (int i = 1; i <= STEPS; i++) {
    vec2 q = px + dir * stride * float(i);
    if (any(lessThan(q, vec2(0.0))) || any(greaterThan(q, uFull))) break;
    if (!sorted(sortKey(frameSample(q).rgb))) break;
    fwd = stride * float(i);
  }
  float len = back + fwd + stride;
  vec2 start = px - dir * (back + stride * 0.5);
  vec4 cols[K];
  float keys[K];
  for (int k = 0; k < K; k++) {
    cols[k] = frameSample(start + dir * len * (float(k) + 0.5) / float(K));
    keys[k] = sortKey(cols[k].rgb);
  }
  for (int i = 0; i < K; i++) {
    for (int j = 0; j < K - 1; j++) {
      if (keys[j] > keys[j + 1]) {
        float tk = keys[j]; keys[j] = keys[j + 1]; keys[j + 1] = tk;
        vec4 tc = cols[j]; cols[j] = cols[j + 1]; cols[j + 1] = tc;
      }
    }
  }
  float t = clamp((back + stride * 0.5) / len * float(K) - 0.5, 0.0, float(K - 1));
  int i0 = int(floor(t));
  int i1 = min(i0 + 1, K - 1);
  outputColor = mix(cols[i0], cols[i1], fract(t));
}`,
    { direction: 0, low: 0.3, high: 0.95, span: 240, sortBy: 0 },
    true,
  );

export const createOilPaintEffect = () =>
  new GalbeEffect(
    'GalbeOilPaint',
    /* glsl */ `
uniform float brush;
uniform float relief;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  float r = max(brush * uPxScale, 1.0);
  vec3 sum = vec3(0.0);
  float weights = 0.0;
  float alpha = 0.0;
  // Generalised Kuwahara: four quadrants, each weighted by how flat it is.
  for (int q = 0; q < 4; q++) {
    vec2 sgn = vec2(q == 0 || q == 2 ? -1.0 : 1.0, q < 2 ? -1.0 : 1.0);
    vec3 m = vec3(0.0);
    vec3 m2 = vec3(0.0);
    float a = 0.0;
    for (int i = 0; i < 4; i++) {
      for (int j = 0; j < 4; j++) {
        vec4 s = frameSample(px + sgn * vec2(float(i), float(j)) * (r / 3.0));
        vec3 c = toSrgb(s.rgb);
        m += c;
        m2 += c * c;
        a += s.a;
      }
    }
    m /= 16.0;
    vec3 v = max(m2 / 16.0 - m * m, 0.0);
    float sigma = v.r + v.g + v.b;
    float w = 1.0 / (1e-6 + pow(sigma * 40.0, 4.0) + 1e-3);
    sum += m * w;
    weights += w;
    alpha += a / 16.0 * w;
  }
  vec3 c = sum / weights;
  // Impasto: light the brush strokes from the top left.
  float e = r * 0.6;
  float gx = luma(toSrgb(frameSample(px + vec2(e, 0.0)).rgb)) - luma(toSrgb(frameSample(px - vec2(e, 0.0)).rgb));
  float gy = luma(toSrgb(frameSample(px + vec2(0.0, e)).rgb)) - luma(toSrgb(frameSample(px - vec2(0.0, e)).rgb));
  c *= max(0.0, 1.0 + relief * dot(vec2(gx, gy), vec2(-0.7071, 0.7071)) * 1.2);
  outputColor = vec4(toLinear(clamp(c, 0.0, 1.0)), alpha / weights);
}`,
    { brush: 6, relief: 0.3 },
    true,
  );

export const createWatercolorEffect = () =>
  new GalbeEffect(
    'GalbeWatercolor',
    /* glsl */ `
uniform float wash;
uniform float bleed;
uniform float edges;
uniform float pigments;
uniform float paper;
uniform float grain;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  float gs = max(grain * uPxScale, 4.0);
  vec2 wobble = vec2(gnoise(px / gs * 1.7 + 4.0), gnoise(px / gs * 1.7 + 9.0));
  vec2 p = px + wobble * bleed * uPxScale;
  float rw = max(wash * uPxScale, 0.5);
  vec3 acc = vec3(0.0);
  float alpha = 0.0;
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 2.39996;
    vec4 s = frameSample(p + rw * sqrt((float(i) + 0.5) / 12.0) * vec2(cos(a), sin(a)));
    acc += clamp(toSrgb(s.rgb), 0.0, 1.0);
    alpha += s.a;
  }
  acc /= 12.0;
  vec3 levels = acc * pigments;
  vec3 c = (floor(levels) + smoothstep(0.3, 0.7, fract(levels))) / pigments;
  // Pigment pools where the wash changes: darker edges.
  float e = rw * 1.5 + 1.0;
  float gx = luma(toSrgb(frameSample(p + vec2(e, 0.0)).rgb)) - luma(toSrgb(frameSample(p - vec2(e, 0.0)).rgb));
  float gy = luma(toSrgb(frameSample(p + vec2(0.0, e)).rgb)) - luma(toSrgb(frameSample(p - vec2(0.0, e)).rgb));
  float edge = clamp(length(vec2(gx, gy)) * 2.5, 0.0, 1.0) * edges;
  c *= 1.0 - edge * 0.45;
  c = mix(c, vec3(1.0), 0.06);
  float texture_ = gnoise(px / (gs * 0.25)) * 0.6 + gnoise(px / (gs * 0.06)) * 0.4;
  c *= 1.0 + texture_ * paper * 0.22;
  c -= paper * 0.06 * (1.0 - luma(c)) * max(texture_, 0.0);
  outputColor = vec4(toLinear(clamp(c, 0.0, 1.0)), alpha / 12.0);
}`,
    { wash: 5, bleed: 8, edges: 0.6, pigments: 10, paper: 0.45, grain: 140 },
    true,
  );

export const createToonEffect = () =>
  new GalbeEffect(
    'GalbeToon',
    /* glsl */ `
uniform float mode; // 0 toon, 1 outlines only
uniform float levels;
uniform float threshold;
uniform float width;
uniform vec3 line;
uniform vec3 paper;
float lumaAt(vec2 px) { return luma(clamp(toSrgb(frameSample(px).rgb), 0.0, 1.0)); }
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  float w = max(width * uPxScale, 0.5);
  float tl = lumaAt(px + vec2(-w, w));
  float t = lumaAt(px + vec2(0.0, w));
  float tr = lumaAt(px + vec2(w, w));
  float l = lumaAt(px + vec2(-w, 0.0));
  float r = lumaAt(px + vec2(w, 0.0));
  float bl = lumaAt(px + vec2(-w, -w));
  float b = lumaAt(px + vec2(0.0, -w));
  float br = lumaAt(px + vec2(w, -w));
  float gx = tr + 2.0 * r + br - tl - 2.0 * l - bl;
  float gy = tl + 2.0 * t + tr - bl - 2.0 * b - br;
  float g = length(vec2(gx, gy));
  float thr = 0.05 + threshold * 1.2;
  float e = smoothstep(thr, thr * 1.4 + 0.02, g);
  vec3 result;
  float alpha;
  if (mode < 0.5) {
    vec3 c = clamp(toSrgb(inputColor.rgb), 0.0, 1.0);
    float y = luma(c);
    float yq = clamp((floor(y * levels) + 0.5) / levels, 0.0, 1.0);
    c = clamp(c * (yq / max(y, 1e-3)), 0.0, 1.0);
    result = mix(c, line, e);
    alpha = max(inputColor.a, e);
  } else {
    result = mix(paper, line, e);
    alpha = 1.0;
  }
  outputColor = vec4(toLinear(result), alpha);
}`,
    {
      mode: 0,
      levels: 4,
      threshold: 0.25,
      width: 1.5,
      line: srgb('#111111'),
      paper: srgb('#fbf9f4'),
    },
    true,
  );

// --- print & screen ---------------------------------------------------------------------

export const createRisographEffect = () =>
  new GalbeEffect(
    'GalbeRisograph',
    /* glsl */ `
uniform vec3 ink1;
uniform vec3 ink2;
uniform vec3 paper;
uniform float misregistration;
uniform float grain;
uniform float grainSize;
uniform float seed;
// How much of each ink reproduces a colour: inks multiply the paper, so in log space the
// colour is a linear mix of the two inks — solved by least squares.
vec2 coverage(vec3 c) {
  vec3 base = max(paper, vec3(0.004));
  vec3 L = log(max(c, vec3(0.004)) / base);
  vec3 A = log(max(ink1, vec3(0.004)) / base);
  vec3 B = log(max(ink2, vec3(0.004)) / base);
  float aa = dot(A, A);
  float ab = dot(A, B);
  float bb = dot(B, B);
  float det = aa * bb - ab * ab;
  vec2 k = det > 1e-6
    ? vec2(bb * dot(A, L) - ab * dot(B, L), aa * dot(B, L) - ab * dot(A, L)) / det
    : vec2(dot(A, L) / max(aa, 1e-6), 0.0);
  return clamp(k, 0.0, 1.0);
}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  vec2 shift = vec2(0.8, -0.6) * misregistration * uPxScale;
  float k1 = coverage(clamp(toSrgb(frameSample(px).rgb), 0.0, 1.0)).x;
  float k2 = coverage(clamp(toSrgb(frameSample(px - shift).rgb), 0.0, 1.0)).y;
  vec2 cell = floor(px / max(grainSize * uPxScale, 1.0));
  float n1 = hash12(cell + seed * 13.1);
  float n2 = hash12(cell + seed * 7.7 + 91.0);
  float d1 = mix(k1, step(n1, k1), grain);
  float d2 = mix(k2, step(n2, k2), grain);
  float blot = gnoise(px / (40.0 * uPxScale) + seed) * 0.15 * grain;
  d1 = clamp(d1 * (1.0 - blot), 0.0, 1.0);
  d2 = clamp(d2 * (1.0 + blot), 0.0, 1.0);
  vec3 base = max(paper, vec3(1e-3));
  vec3 c = paper * mix(vec3(1.0), ink1 / base, d1) * mix(vec3(1.0), ink2 / base, d2);
  outputColor = vec4(toLinear(clamp(c, 0.0, 1.0)), 1.0);
}`,
    {
      ink1: srgb('#ff48b0'),
      ink2: srgb('#0078bf'),
      paper: srgb('#f4efe4'),
      misregistration: 3,
      grain: 0.6,
      grainSize: 1.5,
      seed: 5,
    },
    true,
  );

export const createCrtEffect = () =>
  new GalbeEffect(
    'GalbeCrt',
    /* glsl */ `
uniform float scanlines;
uniform float line;
uniform float mask; // 0 aperture grille, 1 shadow mask, 2 none
uniform float curvature;
uniform float glow;
uniform float roll;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  vec2 half_ = uFrameSize * 0.5;
  vec2 fc = uFrameOrigin + half_;
  vec2 q = (px - fc) / half_;
  q *= 1.0 + curvature * 0.18 * dot(q, q);
  vec2 src = fc + q * half_;
  if (any(greaterThan(abs(q), vec2(1.0)))) { outputColor = vec4(0.0); return; }
  vec4 s = frameSample(src);
  vec3 c = s.rgb;
  float lp = max(line * uPxScale, 1.0);
  if (glow > 0.0) {
    vec3 halo = (frameSample(src + vec2(lp * 1.5, 0.0)).rgb + frameSample(src - vec2(lp * 1.5, 0.0)).rgb
      + frameSample(src + vec2(0.0, lp * 1.5)).rgb + frameSample(src - vec2(0.0, lp * 1.5)).rgb) * 0.25;
    c = mix(c, max(c, halo), glow) + halo * glow * 0.12;
  }
  float row = sin((src.y - uFrameOrigin.y) / lp * 3.14159265);
  c *= mix(1.0, (0.35 + 0.65 * row * row) * 1.25, scanlines);
  if (mask < 1.5) {
    float column = floor(px.x / max(lp / 1.5, 1.0));
    if (mask > 0.5) column += mod(floor(px.y / lp), 2.0) * 1.5;
    float k = mod(floor(column), 3.0);
    vec3 m = k < 0.5 ? vec3(1.0, 0.4, 0.4) : k < 1.5 ? vec3(0.4, 1.0, 0.4) : vec3(0.4, 0.4, 1.0);
    c *= mix(vec3(1.0), m * 1.45, 0.55);
  }
  float y = fract((src.y - uFrameOrigin.y) / uFrameSize.y + uFlow);
  float bar = smoothstep(0.0, 0.06, y) * smoothstep(0.22, 0.06, y);
  c *= 1.0 + roll * bar * 0.4;
  vec2 corner = smoothstep(vec2(1.0), vec2(0.97), abs(q));
  outputColor = vec4(c * corner.x * corner.y, s.a);
}`,
    { scanlines: 0.5, line: 3, mask: 0, curvature: 0.15, glow: 0.3, roll: 0.15 },
    true,
  );

// --- colour & lens ----------------------------------------------------------------------

export const createGradientMapEffect = () =>
  new GalbeEffect(
    'GalbeGradientMap',
    /* glsl */ `
uniform vec3 shadows;
uniform vec3 midtones;
uniform vec3 highlights;
uniform float midpoint;
uniform float mix_;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = clamp(toSrgb(inputColor.rgb), 0.0, 1.0);
  float y = luma(c);
  vec3 g = y < midpoint
    ? mix(shadows, midtones, y / midpoint)
    : mix(midtones, highlights, (y - midpoint) / (1.0 - midpoint));
  outputColor = vec4(toLinear(mix(c, g, mix_)), inputColor.a);
}`,
    {
      shadows: srgb('#1b1035'),
      midtones: srgb('#e0457b'),
      highlights: srgb('#ffe9a8'),
      midpoint: 0.5,
      mix_: 1,
    },
  );

export const createTiltShiftEffect = () =>
  new GalbeEffect(
    'GalbeTiltShift',
    /* glsl */ `
uniform float shape; // 0 band, 1 round
uniform float blur;
uniform float focus;
uniform float feather;
uniform float angle;
uniform float saturation;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = framePx(uv);
  vec2 d = px - uCenter;
  float dist;
  if (shape < 0.5) {
    float a = radians(angle);
    dist = abs(dot(d, vec2(-sin(a), cos(a))));
  } else dist = length(d);
  float H = frameH();
  float amount = clamp((dist - focus * H * 0.5) / max(feather * H, 1.0), 0.0, 1.0);
  amount = amount * amount * (3.0 - 2.0 * amount);
  float r = blur * uPxScale * amount;
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 24; i++) {
    float a = float(i) * 2.39996;
    acc += frameSample(px + r * sqrt((float(i) + 0.5) / 24.0) * vec2(cos(a), sin(a)));
  }
  acc /= 24.0;
  vec3 c = clamp(toSrgb(acc.rgb), 0.0, 1.0);
  c = mix(vec3(luma(c)), c, 1.0 + saturation);
  outputColor = vec4(toLinear(clamp(c, 0.0, 1.0)), acc.a);
}`,
    { shape: 0, blur: 16, focus: 0.2, feather: 0.3, angle: 0, saturation: 0.15 },
    true,
  );
