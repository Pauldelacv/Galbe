import { z } from 'zod';
import { ASSET_URI_PATTERN, unit } from './schema/common.ts';
import { FramePointSchema } from './schema/cover.ts';

/*
 * Post-processing effects. The document stores an ordered list of `EffectSpec` with
 * loosely-typed params; the definitions below describe every built-in effect's params
 * (type, range, default, label) once, and drive validation, defaults and the inspector UI.
 * Engines register an implementation per `type` (see @galbe/engine `effects/`).
 *
 * Length params marked `unit: 'px'` are pixels at the document's base frame size
 * (`frame.height`): they scale with export resolution, so previews match exports.
 *
 * v0.5: effects can declare a movable centre (`center`), a timeline-driven animation
 * (`animated`, through a whole-number `cycles` param so loops stay seamless) and frame
 * feedback (`feedback`, e.g. trails). The centre's motion is stored once per effect in
 * `EffectSpec.motion`, shared by every effect that has a centre.
 */

export type EffectStage = 'hdr' | 'display';

interface ParamBase {
  label: string;
  hint?: string;
}
export interface NumberParam extends ParamBase {
  kind: 'number';
  default: number;
  min: number;
  max: number;
  softMin?: number;
  softMax?: number;
  step?: number;
  precision?: number;
  unit?: string;
  integer?: boolean;
}
export interface BooleanParam extends ParamBase {
  kind: 'boolean';
  default: boolean;
}
export interface ColorParam extends ParamBase {
  kind: 'color';
  default: string;
}
export interface SelectParam extends ParamBase {
  kind: 'select';
  default: string;
  options: readonly { value: string; label: string }[];
}
export interface AssetParam extends ParamBase {
  kind: 'asset';
  /** Builtin choices offered next to "Import…". */
  builtins: readonly { value: string; label: string }[];
  default: string;
  accept: string;
}
export type EffectParam = NumberParam | BooleanParam | ColorParam | SelectParam | AssetParam;
export type EffectParamValue = number | boolean | string;

export const EFFECT_CATEGORIES = [
  { id: 'light', label: 'Light & lens' },
  { id: 'colour', label: 'Colour' },
  { id: 'distort', label: 'Distort' },
  { id: 'pattern', label: 'Pattern' },
  { id: 'paint', label: 'Paint & print' },
  { id: 'digital', label: 'Digital' },
] as const;
export type EffectCategory = (typeof EFFECT_CATEGORIES)[number]['id'];

type Params = Record<string, EffectParamValue>;

export interface EffectDefinition {
  type: string;
  label: string;
  description: string;
  /** `hdr` effects run on linear light before tone mapping; `display` effects after. */
  stage: EffectStage;
  /** Group in the effect browser. */
  category: EffectCategory;
  params: Readonly<Record<string, EffectParam>>;
  /** Params shown only when another param has a given value. */
  showIf?: Readonly<Record<string, (params: Params) => boolean>>;
  /** The effect has a centre on the frame that can move (auto, pointer, drag). */
  center?: boolean;
  /** The effect moves with the timeline through its `cycles` param (whole cycles per loop). */
  animated?: boolean;
  /**
   * The effect reads previous frames (trails). Returns how much of the previous frame is
   * kept per timeline frame (0–1), which tells hosts how long the image takes to settle.
   */
  feedback?: (params: Params) => number;
  /**
   * How far (document pixels) the effect reads around each pixel, for export tile padding.
   * `Infinity` = anywhere in the frame (mirrors, kaleidoscopes…): the frame renders in one
   * tile whenever the GPU allows it.
   */
  support?: (params: Params) => number;
}

const num = (
  label: string,
  value: number,
  min: number,
  max: number,
  extra: Partial<NumberParam> = {},
): NumberParam => ({ kind: 'number', label, default: value, min, max, ...extra });
const bool = (label: string, value: boolean, hint?: string): BooleanParam => ({
  kind: 'boolean',
  label,
  default: value,
  ...(hint ? { hint } : {}),
});
const color = (label: string, value: string): ColorParam => ({
  kind: 'color',
  label,
  default: value,
});
const select = (
  label: string,
  value: string,
  options: [string, string][],
  hint?: string,
): SelectParam => ({
  kind: 'select',
  label,
  default: value,
  options: options.map(([v, l]) => ({ value: v, label: l })),
  ...(hint ? { hint } : {}),
});
const px = (label: string, value: number, min: number, max: number, softMax?: number) =>
  num(label, value, min, max, {
    unit: ' px',
    step: 0.5,
    precision: 1,
    ...(softMax !== undefined ? { softMax } : {}),
  });

const cycles = (value: number, label = 'Speed') =>
  num(label, value, 0, 16, {
    integer: true,
    step: 1,
    precision: 0,
    hint: 'Cycles per timeline loop (whole numbers keep loops seamless; 0 = still)',
  });
const seed = (value: number) =>
  num('Seed', value, 0, 9999, { integer: true, step: 1, precision: 0 });
const degrees = (label: string, value: number, min = -180, max = 180) =>
  num(label, value, min, max, { unit: '°', step: 1, precision: 0 });
const n = (p: Params, key: string): number => Number(p[key] ?? 0);

/** Procedural LUTs computed by the engine (no file). */
export const BUILTIN_LUTS = [
  { value: 'builtin:luts/teal-orange', label: 'Teal & orange' },
  { value: 'builtin:luts/warm', label: 'Warm' },
  { value: 'builtin:luts/cool', label: 'Cool' },
  { value: 'builtin:luts/bleach', label: 'Bleach bypass' },
  { value: 'builtin:luts/cross', label: 'Cross process' },
  { value: 'builtin:luts/noir', label: 'Noir' },
] as const;

export const EFFECT_DEFINITIONS: readonly EffectDefinition[] = [
  {
    type: 'bloom',
    label: 'Bloom',
    description: 'Glow around bright areas (emissive materials, highlights).',
    stage: 'hdr',
    category: 'light',
    params: {
      intensity: num('Intensity', 1.2, 0, 10, { softMax: 4 }),
      threshold: num('Threshold', 0.85, 0, 4, {
        softMax: 2,
        hint: 'Brightness that starts to glow',
      }),
      smoothing: num('Smoothing', 0.3, 0, 1),
      radius: num('Radius', 0.65, 0, 1),
    },
    support: () => 160,
  },
  {
    type: 'dof',
    label: 'Depth of field',
    description: 'Camera focus: blurs what is in front of or behind the focus distance.',
    stage: 'hdr',
    category: 'light',
    params: {
      autoFocus: bool('Auto focus', true, 'Focus on the camera target'),
      focusDistance: num('Focus', 7, 0.05, 200, { softMax: 30, unit: ' u' }),
      focusRange: num('Range', 1.5, 0.01, 50, { softMax: 10, unit: ' u' }),
      bokeh: px('Blur', 6, 0, 40, 20),
    },
    showIf: { focusDistance: (p) => !p.autoFocus },
    support: (p) => n(p, 'bokeh') * 4,
  },
  {
    type: 'adjust',
    label: 'Colour adjust',
    description: 'Brightness, contrast, saturation and hue.',
    stage: 'display',
    category: 'colour',
    params: {
      brightness: num('Brightness', 0, -1, 1),
      contrast: num('Contrast', 0, -1, 1),
      saturation: num('Saturation', 0, -1, 1),
      hue: num('Hue', 0, -180, 180, { unit: '°', step: 1, precision: 0 }),
    },
  },
  {
    type: 'lut',
    label: 'LUT',
    description: 'Colour grade from a 3D lookup table (.cube) or a built-in look.',
    stage: 'display',
    category: 'colour',
    params: {
      lut: {
        kind: 'asset',
        label: 'Look',
        builtins: BUILTIN_LUTS,
        default: 'builtin:luts/teal-orange',
        accept: '.cube',
      },
      intensity: num('Mix', 1, 0, 1),
    },
  },
  {
    type: 'gradientMap',
    label: 'Gradient map',
    description: 'Maps the image’s brightness onto a gradient of two to four colours.',
    stage: 'display',
    category: 'colour',
    params: {
      count: select('Colours', '3', [
        ['2', 'Two'],
        ['3', 'Three'],
        ['4', 'Four'],
      ]),
      color1: color('Colour 1', '#1b0b3a'),
      color2: color('Colour 2', '#e0457b'),
      color3: color('Colour 3', '#ffd27a'),
      color4: color('Colour 4', '#ffffff'),
      contrast: num('Contrast', 0, -1, 1),
      reverse: bool('Reverse', false),
      mix: num('Mix', 1, 0, 1),
    },
    showIf: {
      color3: (p) => p.count !== '2',
      color4: (p) => p.count === '4',
    },
  },
  {
    type: 'chromaticAberration',
    label: 'Chromatic aberration',
    description: 'Colour fringes away from the centre, like a cheap lens.',
    stage: 'display',
    category: 'light',
    params: {
      amount: px('Amount', 4, 0, 60, 20),
      radial: bool('Radial', true, 'Stronger away from the centre'),
    },
    center: true,
    support: (p) => n(p, 'amount'),
  },
  {
    type: 'vignette',
    label: 'Vignette',
    description: 'Darkens (or tints) the frame around its centre.',
    stage: 'display',
    category: 'light',
    params: {
      darkness: num('Darkness', 0.55, 0, 1),
      offset: num('Size', 0.45, 0, 1),
      softness: num('Softness', 0.5, 0.01, 1),
      color: color('Colour', '#000000'),
    },
    center: true,
  },
  {
    type: 'lens',
    label: 'Lens distortion',
    description: 'Barrel (fisheye) or pincushion distortion around the centre.',
    stage: 'display',
    category: 'light',
    params: {
      distortion: num('Distortion', 0.35, -1, 1, { hint: 'Positive bulges, negative pinches' }),
      zoom: num('Zoom', 1, 0.5, 3, { softMax: 2 }),
      fringe: px('Fringe', 0, 0, 40, 16),
      edge: select('Outside', 'clamp', [
        ['clamp', 'Stretch edges'],
        ['mirror', 'Mirror'],
        ['clear', 'Transparent'],
      ]),
    },
    center: true,
    support: () => Number.POSITIVE_INFINITY,
  },
  {
    type: 'tiltShift',
    label: 'Tilt-shift',
    description: 'Sharp band through the centre, blurred above and below: a miniature look.',
    stage: 'display',
    category: 'light',
    params: {
      focus: num('Focus band', 0.18, 0, 1, { hint: 'Height of the sharp band (frame height)' }),
      transition: num('Transition', 0.3, 0.01, 1),
      blur: px('Blur', 14, 0, 80, 40),
      angle: degrees('Angle', 0, -90, 90),
      boost: num('Colour boost', 0.2, 0, 1),
    },
    center: true,
    support: (p) => n(p, 'blur') * 1.2,
  },
  {
    type: 'glassLens',
    label: 'Glass lens',
    description: 'A glass bead on the frame that magnifies and refracts what is behind it.',
    stage: 'display',
    category: 'light',
    params: {
      shape: select('Shape', 'circle', [
        ['circle', 'Circle'],
        ['rounded', 'Rounded square'],
        ['pill', 'Pill'],
      ]),
      radius: px('Radius', 220, 10, 2000, 700),
      refraction: num('Refraction', 0.6, 0, 2),
      bevel: num('Bevel', 0.45, 0.02, 1, { hint: 'Width of the curved edge' }),
      dispersion: px('Dispersion', 4, 0, 40, 16),
      frost: px('Frost', 0, 0, 40, 16),
      highlight: num('Highlight', 0.6, 0, 1),
      tint: color('Tint', '#ffffff'),
    },
    center: true,
    support: (p) =>
      n(p, 'radius') * (1 + n(p, 'refraction')) + n(p, 'frost') * 2 + n(p, 'dispersion'),
  },
  {
    type: 'liquid',
    label: 'Liquid',
    description: 'Flowing, molten displacement — over the whole frame or around the centre.',
    stage: 'display',
    category: 'distort',
    params: {
      amount: px('Amount', 40, 0, 400, 160),
      scale: px('Scale', 280, 10, 2000, 900),
      detail: num('Detail', 0.5, 0, 1),
      radius: px('Radius', 0, 0, 4000, 1500),
      softness: num('Edge softness', 0.6, 0.01, 1),
      cycles: cycles(1),
      seed: seed(3),
    },
    showIf: { softness: (p) => n(p, 'radius') > 0 },
    center: true,
    animated: true,
    support: (p) => n(p, 'amount') * 1.5,
  },
  {
    type: 'ripple',
    label: 'Ripple',
    description: 'Rings spreading from the centre, like a drop on water.',
    stage: 'display',
    category: 'distort',
    params: {
      amplitude: px('Amplitude', 10, 0, 200, 60),
      wavelength: px('Wavelength', 70, 4, 1000, 300),
      reach: px('Reach', 600, 10, 6000, 2000),
      decay: num('Decay', 0.5, 0, 1),
      shading: num('Shading', 0.35, 0, 1),
      cycles: cycles(2),
    },
    center: true,
    animated: true,
    support: (p) => n(p, 'amplitude') * 1.5,
  },
  {
    type: 'waves',
    label: 'Waves',
    description: 'Sine waves running across the frame, like a flag or heat haze.',
    stage: 'display',
    category: 'distort',
    params: {
      amplitude: px('Amplitude', 14, 0, 300, 80),
      wavelength: px('Wavelength', 220, 8, 2000, 800),
      angle: degrees('Direction', 0),
      cross: bool('Cross waves', false, 'Add a second wave at right angles'),
      cycles: cycles(1),
    },
    animated: true,
    support: (p) => n(p, 'amplitude') * 2,
  },
  {
    type: 'melt',
    label: 'Melt',
    description: 'The image drips, column by column.',
    stage: 'display',
    category: 'distort',
    params: {
      amount: px('Length', 120, 0, 1200, 400),
      width: px('Drip width', 26, 2, 400, 120),
      variation: num('Variation', 0.7, 0, 1),
      direction: select('Direction', 'down', [
        ['down', 'Down'],
        ['up', 'Up'],
        ['left', 'Left'],
        ['right', 'Right'],
      ]),
      cycles: cycles(1),
      seed: seed(5),
    },
    animated: true,
    support: (p) => n(p, 'amount'),
  },
  {
    type: 'stretch',
    label: 'Stretch',
    description: 'Pixels smeared from a line through the centre, slit-scan style.',
    stage: 'display',
    category: 'distort',
    params: {
      angle: degrees('Direction', 0),
      sides: select('Sides', 'one', [
        ['one', 'One side'],
        ['both', 'Both sides'],
      ]),
      amount: num('Amount', 1, 0, 1),
    },
    center: true,
    support: () => Number.POSITIVE_INFINITY,
  },
  {
    type: 'trail',
    label: 'Trail',
    description: 'Moving things leave a fading trail (frame feedback).',
    stage: 'display',
    category: 'distort',
    params: {
      persistence: num('Persistence', 0.82, 0, 0.98, {
        hint: 'Share of the trail kept each frame',
      }),
      blend: select('Blend', 'lighten', [
        ['lighten', 'Lighten'],
        ['mix', 'Smear'],
        ['add', 'Add'],
      ]),
      zoom: num('Zoom', 0, -0.1, 0.1, {
        precision: 3,
        step: 0.001,
        hint: 'Per frame, about the centre',
      }),
      driftX: px('Drift X', 0, -60, 60),
      driftY: px('Drift Y', 0, -60, 60),
      tint: color('Tint', '#ffffff'),
    },
    center: true,
    feedback: (p) => n(p, 'persistence'),
    support: () => Number.POSITIVE_INFINITY,
  },
  {
    type: 'kaleidoscope',
    label: 'Kaleidoscope',
    description: 'Mirrored wedges around the centre.',
    stage: 'display',
    category: 'pattern',
    params: {
      segments: num('Segments', 6, 2, 24, { integer: true, step: 1, precision: 0 }),
      angle: degrees('Rotation', 0),
      zoom: num('Zoom', 1, 0.2, 4, { softMax: 2.5 }),
      cycles: cycles(0, 'Spin'),
    },
    center: true,
    animated: true,
    support: () => Number.POSITIVE_INFINITY,
  },
  {
    type: 'mirror',
    label: 'Mirror',
    description: 'Reflects one half of the frame onto the other, through the centre.',
    stage: 'display',
    category: 'pattern',
    params: {
      mode: select('Keep', 'left', [
        ['left', 'Left half'],
        ['right', 'Right half'],
        ['top', 'Top half'],
        ['bottom', 'Bottom half'],
        ['quad', 'Top-left quarter'],
      ]),
      angle: degrees('Axis angle', 0, -90, 90),
    },
    center: true,
    support: () => Number.POSITIVE_INFINITY,
  },
  {
    type: 'gridRepeat',
    label: 'Grid repeat',
    description: 'The frame repeated in a grid of tiles.',
    stage: 'display',
    category: 'pattern',
    params: {
      columns: num('Columns', 3, 1, 16, { integer: true, step: 1, precision: 0 }),
      rows: num('Rows', 3, 1, 16, { integer: true, step: 1, precision: 0 }),
      gap: px('Gap', 0, 0, 200, 60),
      stagger: num('Stagger', 0, 0, 1, { hint: 'Shifts every other row' }),
      zoom: num('Zoom', 1, 0.25, 4, { softMax: 2.5, hint: 'Content scale inside each tile' }),
      flip: bool('Alternate mirror', false),
      gapColor: color('Gap colour', '#000000'),
    },
    showIf: { gapColor: (p) => n(p, 'gap') > 0 },
    center: true,
    support: () => Number.POSITIVE_INFINITY,
  },
  {
    type: 'mosaic',
    label: 'Mosaic',
    description: 'Tiles of flat colour: squares, hexagons or dots, with grout.',
    stage: 'display',
    category: 'pattern',
    params: {
      shape: select('Shape', 'hexagon', [
        ['square', 'Squares'],
        ['hexagon', 'Hexagons'],
        ['dot', 'Dots'],
      ]),
      size: px('Size', 28, 4, 300, 120),
      gap: px('Gap', 2, 0, 40, 12),
      grout: color('Grout', '#101014'),
    },
    center: true,
    support: (p) => n(p, 'size'),
  },
  {
    type: 'pixel',
    label: 'Pixelate',
    description: 'Big square pixels.',
    stage: 'display',
    category: 'pattern',
    params: { size: px('Pixel', 8, 1, 200, 64) },
    support: (p) => n(p, 'size'),
  },
  {
    type: 'watercolour',
    label: 'Watercolour',
    description: 'Soft washes, darker pigment at the edges and paper grain.',
    stage: 'display',
    category: 'paint',
    params: {
      wobble: px('Wobble', 6, 0, 60, 24),
      bleed: px('Bleed', 4, 0, 40, 16),
      edges: num('Edge darkening', 0.6, 0, 1),
      granulation: num('Granulation', 0.35, 0, 1),
      paper: num('Paper texture', 0.5, 0, 1),
      paperColor: color('Paper', '#fbf7ee'),
      seed: seed(2),
    },
    support: (p) => n(p, 'wobble') + n(p, 'bleed') * 3,
  },
  {
    type: 'oilPaint',
    label: 'Oil paint',
    description: 'Painterly strokes (Kuwahara filter) with a little impasto relief.',
    stage: 'display',
    category: 'paint',
    params: {
      radius: px('Brush', 6, 1, 40, 16),
      relief: num('Relief', 0.3, 0, 1),
      texture: num('Canvas', 0.25, 0, 1),
    },
    support: (p) => n(p, 'radius') * 2 + 2,
  },
  {
    type: 'toon',
    label: 'Edge / toon',
    description: 'Ink outlines, flat colour bands, or both.',
    stage: 'display',
    category: 'paint',
    params: {
      mode: select('Style', 'toon', [
        ['toon', 'Toon (bands + lines)'],
        ['lines', 'Lines on paper'],
        ['outline', 'Lines over image'],
      ]),
      levels: num('Bands', 4, 2, 10, { integer: true, step: 1, precision: 0 }),
      thickness: px('Line', 1.5, 0.5, 10),
      threshold: num('Sensitivity', 0.6, 0, 1),
      ink: color('Ink', '#111111'),
      paper: color('Paper', '#fdfcf8'),
    },
    showIf: { levels: (p) => p.mode === 'toon', paper: (p) => p.mode === 'lines' },
    support: (p) => n(p, 'thickness') * 2,
  },
  {
    type: 'grain',
    label: 'Film grain',
    description: 'Deterministic film grain (identical in every export).',
    stage: 'display',
    category: 'paint',
    params: {
      amount: num('Amount', 0.08, 0, 1, { softMax: 0.4 }),
      size: px('Size', 1.5, 0.5, 10),
      monochrome: bool('Monochrome', true),
      seed: seed(1),
    },
    support: (p) => n(p, 'size'),
  },
  {
    type: 'halftone',
    label: 'Halftone',
    description: 'Print-style dot screen.',
    stage: 'display',
    category: 'paint',
    params: {
      mode: select('Mode', 'mono', [
        ['mono', 'Mono'],
        ['cmyk', 'CMYK'],
        ['color', 'Colour dots'],
      ]),
      shape: select('Shape', 'dot', [
        ['dot', 'Dots'],
        ['line', 'Lines'],
        ['square', 'Squares'],
      ]),
      size: px('Cell', 10, 2, 120, 40),
      angle: num('Angle', 45, -90, 90, { unit: '°', step: 1, precision: 0 }),
      ink: color('Ink', '#111111'),
      paper: color('Paper', '#f4f1ea'),
      mix: num('Mix', 1, 0, 1),
    },
    showIf: { ink: (p) => p.mode === 'mono', paper: (p) => p.mode !== 'color' },
    support: (p) => n(p, 'size'),
  },
  {
    type: 'risograph',
    label: 'Risograph',
    description: 'Two-ink stencil print: grainy fluorescent inks, slightly out of register.',
    stage: 'display',
    category: 'paint',
    params: {
      inkA: color('Ink 1', '#ff48b0'),
      inkB: color('Ink 2', '#0078bf'),
      paper: color('Paper', '#f5f0e6'),
      misregistration: px('Misregistration', 3, 0, 40, 12),
      grain: num('Grain', 0.55, 0, 1),
      grainSize: px('Grain size', 1.5, 0.5, 8),
      contrast: num('Contrast', 0.15, -1, 1),
      seed: seed(4),
    },
    support: (p) => n(p, 'misregistration') + n(p, 'grainSize'),
  },
  {
    type: 'dither',
    label: 'Dithering',
    description: 'Ordered (Bayer) dithering with a reduced palette.',
    stage: 'display',
    category: 'digital',
    params: {
      pattern: select('Pattern', 'bayer4', [
        ['bayer2', 'Bayer 2×2'],
        ['bayer4', 'Bayer 4×4'],
        ['bayer8', 'Bayer 8×8'],
      ]),
      palette: select('Palette', 'duotone', [
        ['color', 'Colour levels'],
        ['mono', 'Greyscale'],
        ['duotone', 'Two colours'],
      ]),
      levels: num('Levels', 2, 2, 16, { integer: true, step: 1, precision: 0 }),
      pixelSize: px('Pixel', 2, 1, 32),
      dark: color('Dark', '#14121f'),
      light: color('Light', '#f2efe6'),
    },
    showIf: { dark: (p) => p.palette === 'duotone', light: (p) => p.palette === 'duotone' },
    support: (p) => n(p, 'pixelSize'),
  },
  {
    type: 'ascii',
    label: 'ASCII',
    description: 'Renders the image with text characters.',
    stage: 'display',
    category: 'digital',
    params: {
      cell: px('Cell', 12, 4, 80, 40),
      colorMode: select('Colour', 'original', [
        ['original', 'Image colours'],
        ['mono', 'Ink on background'],
      ]),
      ink: color('Ink', '#e8ffe8'),
      background: color('Background', '#050805'),
      invert: bool('Invert', false),
    },
    showIf: { ink: (p) => p.colorMode === 'mono', background: (p) => p.colorMode === 'mono' },
    support: (p) => n(p, 'cell'),
  },
  {
    type: 'glitch',
    label: 'Glitch',
    description: 'Digital block displacement and RGB split (deterministic).',
    stage: 'display',
    category: 'digital',
    params: {
      amount: num('Amount', 0.5, 0, 1),
      block: px('Block', 40, 4, 400, 160),
      split: px('RGB split', 6, 0, 80, 30),
      seed: seed(7),
    },
    support: (p) => n(p, 'block') + n(p, 'split') * 1.4,
  },
  {
    type: 'pixelSort',
    label: 'Pixel sort',
    description: 'Runs of pixels within a brightness range sorted into streaks.',
    stage: 'display',
    category: 'digital',
    params: {
      direction: select('Direction', 'down', [
        ['down', 'Down'],
        ['up', 'Up'],
        ['right', 'Right'],
        ['left', 'Left'],
      ]),
      low: num('From', 0.3, 0, 1, { hint: 'Darkest brightness that gets sorted' }),
      high: num('To', 0.95, 0, 1, { hint: 'Brightest brightness that gets sorted' }),
      length: px('Max length', 220, 4, 2000, 800),
      order: select('Order', 'dark', [
        ['dark', 'Dark first'],
        ['light', 'Light first'],
      ]),
    },
    support: (p) => n(p, 'length'),
  },
  {
    type: 'crt',
    label: 'CRT',
    description: 'Curved tube, scanlines, phosphor mask and glow.',
    stage: 'display',
    category: 'digital',
    params: {
      curvature: num('Curvature', 0.25, 0, 1),
      scanlines: px('Line pitch', 3, 1, 20),
      scanlineStrength: num('Scanlines', 0.5, 0, 1),
      mask: select('Mask', 'aperture', [
        ['aperture', 'Aperture grille'],
        ['slot', 'Slot mask'],
        ['none', 'None'],
      ]),
      maskStrength: num('Mask strength', 0.35, 0, 1),
      glow: num('Glow', 0.3, 0, 1),
      cycles: cycles(0, 'Roll'),
    },
    animated: true,
    support: () => Number.POSITIVE_INFINITY,
  },
];

const BY_TYPE = new Map(EFFECT_DEFINITIONS.map((definition) => [definition.type, definition]));

export function getEffectDefinition(type: string): EffectDefinition | undefined {
  return BY_TYPE.get(type);
}

/**
 * How an effect's centre moves. `fixed`: it stays where it is (keyframe it to animate it).
 * `auto`: it travels along a path around that position, driven by the timeline
 * (deterministic, seamless over whole cycles). `pointer`: it follows the visitor's cursor.
 * `drag`: it can be grabbed and thrown, and springs back. Pointer and drag work in the
 * studio's Interact mode and in embeds; image and video exports show the rest position.
 */
export const EFFECT_MOTION_MODES = ['fixed', 'auto', 'pointer', 'drag'] as const;
export type EffectMotionMode = (typeof EFFECT_MOTION_MODES)[number];
export const EFFECT_PATHS = ['orbit', 'figure8', 'sweep', 'bob', 'drift'] as const;
export type EffectPath = (typeof EFFECT_PATHS)[number];

export const EffectSpringSchema = z.object({
  /** Heavier = slower to start and to stop. */
  mass: z.number().min(0.1).max(10).default(1),
  /** 0 = snaps to the target, 1 = glides slowly. */
  smooth: unit().default(0.35),
  /** 0 = no overshoot, 1 = very bouncy. */
  bounce: unit().default(0.3),
});
export type EffectSpring = z.infer<typeof EffectSpringSchema>;

export const EffectMotionSchema = z.object({
  /** Centre on the frame: 0,0 = top-left, 1,1 = bottom-right. Keyframable. */
  center: FramePointSchema.default([0.5, 0.5]),
  mode: z.enum(EFFECT_MOTION_MODES).default('fixed'),
  /** Auto: the path the centre follows around its position. */
  path: z.enum(EFFECT_PATHS).default('orbit'),
  /** Auto: size of the path, as a fraction of the frame height. */
  radius: z.number().min(0).max(2).default(0.15),
  /** Auto: trips along the path per timeline loop (negative = the other way). */
  cycles: z.number().int().min(-32).max(32).default(1),
  /** Pointer and drag: how the centre catches up with the cursor. */
  spring: EffectSpringSchema.prefault({}),
});
export type EffectMotion = z.infer<typeof EffectMotionSchema>;

export const EffectSpecSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  enabled: z.boolean().default(true),
  params: z.record(z.string(), z.union([z.number(), z.boolean(), z.string()])).default({}),
  /** Centre and its motion, for effects that have a centre (v0.5). */
  motion: EffectMotionSchema.optional(),
});
export type EffectSpec = z.infer<typeof EffectSpecSchema>;

/** The effect's motion with defaults (effects without a stored motion sit at the centre). */
export function effectMotion(spec: Pick<EffectSpec, 'motion'>): EffectMotion {
  return spec.motion ?? EffectMotionSchema.parse({});
}

/** Whether an effect changes over time on its own (flow, auto centre). */
export function isEffectAnimated(spec: EffectSpec): boolean {
  if (!spec.enabled) return false;
  const definition = getEffectDefinition(spec.type);
  if (!definition) return false;
  if (definition.animated && Number(resolveEffectParams(spec).cycles ?? 0) !== 0) return true;
  const motion = spec.motion;
  return !!definition.center && motion?.mode === 'auto' && motion.cycles !== 0 && motion.radius > 0;
}

/**
 * Phase of an animated effect at time `t`, in [0, 1): `cycles` whole cycles over the
 * timeline, so a looping timeline loops the effect seamlessly.
 */
export function effectPhase(cyclesPerLoop: number, t: number, duration: number): number {
  if (!cyclesPerLoop || duration <= 0) return 0;
  const x = (cyclesPerLoop * t) / duration;
  return x - Math.floor(x);
}

const TAU = Math.PI * 2;

/**
 * Offset of an auto path at phase `p` (one trip = 1), in units of the path radius, x to
 * the right and y down. Every path is periodic in `p`, so whole cycles loop seamlessly.
 */
export function effectPathOffset(path: EffectPath, p: number): [number, number] {
  const a = TAU * p;
  switch (path) {
    case 'orbit':
      return [Math.cos(a), Math.sin(a)];
    case 'figure8':
      return [Math.sin(a), Math.sin(2 * a) * 0.5];
    case 'sweep':
      return [Math.sin(a), 0];
    case 'bob':
      return [0, -Math.abs(Math.sin(a)) * 2 + 1];
    case 'drift':
      // Sums of whole harmonics: wanders without repeating within a cycle, loops exactly.
      return [
        0.6 * Math.sin(a + 0.4) + 0.28 * Math.sin(3 * a + 1.7) + 0.12 * Math.cos(5 * a + 0.6),
        0.55 * Math.cos(2 * a + 0.8) + 0.3 * Math.sin(3 * a + 2.9) + 0.15 * Math.cos(4 * a + 1.1),
      ];
  }
}

/**
 * The centre of an effect at time `t`: its (keyframed) position, moved along its auto path.
 * `aspect` is the frame's width / height (the radius is measured in frame heights).
 */
export function effectCenterAt(
  motion: EffectMotion,
  t: number,
  duration: number,
  aspect: number,
): [number, number] {
  const [x, y] = motion.center;
  if (motion.mode !== 'auto' || !motion.cycles || !motion.radius) return [x, y];
  const [dx, dy] = effectPathOffset(motion.path, effectPhase(motion.cycles, t, duration));
  return [x + (dx * motion.radius) / Math.max(aspect, 1e-6), y + dy * motion.radius];
}

const HEX = /^#[0-9a-f]{6}$/i;

/** One param value coerced into its definition (clamped, defaulted). */
export function coerceParam(param: EffectParam, value: unknown): EffectParamValue {
  switch (param.kind) {
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return param.default;
      const clamped = Math.min(param.max, Math.max(param.min, value));
      return param.integer ? Math.round(clamped) : clamped;
    }
    case 'boolean':
      return typeof value === 'boolean' ? value : param.default;
    case 'color':
      return typeof value === 'string' && HEX.test(value) ? value.toLowerCase() : param.default;
    case 'select':
      return typeof value === 'string' && param.options.some((o) => o.value === value)
        ? value
        : param.default;
    case 'asset':
      return typeof value === 'string' && ASSET_URI_PATTERN.test(value) ? value : param.default;
  }
}

/**
 * Full, valid params for an effect: unknown keys dropped, missing ones defaulted. Unknown
 * effect types (from a newer Galbe or a plugin) keep their params untouched.
 */
export function resolveEffectParams(
  spec: Pick<EffectSpec, 'type' | 'params'>,
): Record<string, EffectParamValue> {
  const definition = getEffectDefinition(spec.type);
  if (!definition) return { ...spec.params };
  const out: Record<string, EffectParamValue> = {};
  for (const [key, param] of Object.entries(definition.params))
    out[key] = coerceParam(param, spec.params[key]);
  return out;
}

export function defaultEffectParams(type: string): Record<string, EffectParamValue> {
  return resolveEffectParams({ type, params: {} });
}
