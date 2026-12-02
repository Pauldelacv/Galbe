import { z } from 'zod';
import { ASSET_URI_PATTERN } from './schema/common.ts';

/*
 * Post-processing effects. The document stores an ordered list of `EffectSpec` with
 * loosely-typed params; the definitions below describe every built-in effect's params
 * (type, range, default, label) once, and drive validation, defaults and the inspector UI.
 * Engines register an implementation per `type` (see @galbe/engine `effects/`).
 *
 * Length params marked `unit: 'px'` are pixels at the document's base frame size
 * (`frame.height`): they scale with export resolution, so previews match exports.
 */

export type EffectStage = 'hdr' | 'display';

/** Groups of the effect picker, in display order. */
export const EFFECT_CATEGORIES = [
  { id: 'light', label: 'Light' },
  { id: 'colour', label: 'Colour' },
  { id: 'distort', label: 'Distort' },
  { id: 'stylise', label: 'Stylise' },
  { id: 'print', label: 'Print & screen' },
  { id: 'lens', label: 'Lens & film' },
] as const;
export type EffectCategory = (typeof EFFECT_CATEGORIES)[number]['id'];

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

export interface EffectDefinition {
  type: string;
  label: string;
  description: string;
  /** `hdr` effects run on linear light before tone mapping; `display` effects after. */
  stage: EffectStage;
  category: EffectCategory;
  /**
   * The effect is placed around a centre on the frame (`EffectSpec.center`), which can move
   * on its own (auto), follow the pointer or be dragged (`EffectSpec.motion`).
   */
  centered?: boolean;
  /**
   * The effect moves over time at its `speed` param (cycles per second, rounded to whole
   * cycles per loop so looping timelines stay seamless).
   */
  animated?: boolean;
  /** The effect blends each frame with the previous ones (needs a pre-roll, see trail). */
  temporal?: boolean;
  params: Readonly<Record<string, EffectParam>>;
  /** Params shown only when another param has a given value. */
  showIf?: Readonly<Record<string, (params: Record<string, EffectParamValue>) => boolean>>;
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

const deg = (label: string, value: number, min = -180, max = 180) =>
  num(label, value, min, max, { unit: '°', step: 1, precision: 0 });
const int = (label: string, value: number, min: number, max: number, hint?: string) =>
  num(label, value, min, max, {
    integer: true,
    step: 1,
    precision: 0,
    ...(hint ? { hint } : {}),
  });
const speed = (value: number, max = 4) =>
  num('Speed', value, 0, max, {
    softMax: Math.min(max, 2),
    step: 0.05,
    precision: 2,
    unit: ' /s',
    hint: 'Cycles per second (rounded to whole cycles per loop)',
  });
const seed = (value: number) => int('Seed', value, 0, 9999);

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
    type: 'chromaticAberration',
    label: 'Chromatic aberration',
    description: 'Colour fringes towards the edges, like a cheap lens.',
    stage: 'display',
    category: 'lens',
    centered: true,
    params: {
      amount: px('Amount', 4, 0, 60, 20),
      radial: bool('Radial', true, 'Stronger towards the edges'),
    },
  },
  {
    type: 'vignette',
    label: 'Vignette',
    description: 'Darkens (or tints) the corners.',
    stage: 'display',
    category: 'colour',
    centered: true,
    params: {
      darkness: num('Darkness', 0.55, 0, 1),
      offset: num('Size', 0.45, 0, 1),
      softness: num('Softness', 0.5, 0.01, 1),
      color: color('Colour', '#000000'),
    },
  },
  {
    type: 'grain',
    label: 'Film grain',
    description: 'Deterministic film grain (identical in every export).',
    stage: 'display',
    category: 'lens',
    params: {
      amount: num('Amount', 0.08, 0, 1, { softMax: 0.4 }),
      size: px('Size', 1.5, 0.5, 10),
      monochrome: bool('Monochrome', true),
      seed: num('Seed', 1, 0, 9999, { integer: true, step: 1, precision: 0 }),
    },
  },
  {
    type: 'halftone',
    label: 'Halftone',
    description: 'Print-style dot screen.',
    stage: 'display',
    category: 'print',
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
  },
  {
    type: 'dither',
    label: 'Dithering',
    description: 'Ordered (Bayer) dithering with a reduced palette.',
    stage: 'display',
    category: 'print',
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
  },
  {
    type: 'pixel',
    label: 'Pixelate',
    description: 'Big square pixels.',
    stage: 'display',
    category: 'stylise',
    params: { size: px('Pixel', 8, 1, 200, 64) },
  },
  {
    type: 'ascii',
    label: 'ASCII',
    description: 'Renders the image with text characters.',
    stage: 'display',
    category: 'stylise',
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
  },
  {
    type: 'glitch',
    label: 'Glitch',
    description: 'Digital block displacement and RGB split (deterministic).',
    stage: 'display',
    category: 'lens',
    params: {
      amount: num('Amount', 0.5, 0, 1),
      block: px('Block', 40, 4, 400, 160),
      split: px('RGB split', 6, 0, 80, 30),
      seed: num('Seed', 7, 0, 9999, { integer: true, step: 1, precision: 0 }),
    },
  },
  // v0.5 — distortions
  {
    type: 'liquid',
    label: 'Liquid',
    description: 'Flowing, molten distortion. Moves on its own; can pool around the centre.',
    stage: 'display',
    category: 'distort',
    centered: true,
    animated: true,
    params: {
      amount: px('Strength', 40, 0, 400, 160),
      scale: px('Scale', 260, 20, 2000, 900),
      detail: num('Detail', 0.5, 0, 1),
      speed: speed(0.25),
      focus: num('Focus', 0, 0, 1, { hint: '0 = everywhere, 1 = only around the centre' }),
      radius: num('Radius', 0.35, 0.02, 2, { softMax: 1, hint: 'In frame heights' }),
    },
    showIf: { radius: (p) => Number(p.focus) > 0 },
  },
  {
    type: 'ripple',
    label: 'Ripple',
    description: 'Rings spreading from the centre, like a drop in water.',
    stage: 'display',
    category: 'distort',
    centered: true,
    animated: true,
    params: {
      amplitude: px('Strength', 12, 0, 200, 60),
      wavelength: px('Wavelength', 70, 4, 1000, 300),
      speed: speed(0.5),
      reach: num('Reach', 0.8, 0.05, 4, { softMax: 2, hint: 'In frame heights' }),
      shading: num('Shading', 0.25, 0, 1),
    },
  },
  {
    type: 'waves',
    label: 'Waves',
    description: 'Sine waves across the frame.',
    stage: 'display',
    category: 'distort',
    animated: true,
    params: {
      amplitude: px('Strength', 16, 0, 300, 80),
      wavelength: px('Wavelength', 180, 8, 2000, 800),
      angle: deg('Angle', 0),
      speed: speed(0.25),
      crossed: bool('Crossed', false, 'Adds a second wave at right angles'),
    },
  },
  {
    type: 'melt',
    label: 'Melt',
    description: 'Drips the image in one direction, column by column.',
    stage: 'display',
    category: 'distort',
    animated: true,
    params: {
      amount: px('Drip', 140, 0, 1500, 500),
      width: px('Column', 36, 2, 400, 160),
      variation: num('Variation', 0.7, 0, 1),
      direction: select('Direction', 'down', [
        ['down', 'Down'],
        ['up', 'Up'],
        ['left', 'Left'],
        ['right', 'Right'],
      ]),
      speed: speed(0.15),
      seed: seed(3),
    },
  },
  {
    type: 'stretch',
    label: 'Stretch',
    description: 'Smears the image away from a line through the centre (slit-scan).',
    stage: 'display',
    category: 'distort',
    centered: true,
    params: {
      angle: deg('Angle', 0),
      keep: px('Keep', 360, 0, 4000, 1200),
      amount: num('Amount', 1, 0, 1, { hint: '1 = a full smear, less = a partial stretch' }),
      sides: select('Sides', 'both', [
        ['both', 'Both'],
        ['positive', 'One side'],
        ['negative', 'Other side'],
      ]),
    },
  },
  {
    type: 'lensDistortion',
    label: 'Lens distortion',
    description: 'Barrel (bulge) or pincushion (pinch) distortion around the centre.',
    stage: 'display',
    category: 'distort',
    centered: true,
    params: {
      amount: num('Distortion', 0.3, -1, 1, { hint: 'Positive bulges, negative pinches' }),
      zoom: num('Zoom', 1, 0.5, 2),
      fringe: num('Fringe', 0.15, 0, 1, { hint: 'Colour dispersion towards the edges' }),
      edges: select('Edges', 'mirror', [
        ['mirror', 'Mirror'],
        ['clamp', 'Stretch'],
        ['transparent', 'Empty'],
      ]),
    },
  },
  {
    type: 'glassLens',
    label: 'Glass lens',
    description:
      'A glass ball or magnifier over the image. Set its motion to Pointer to move it around.',
    stage: 'display',
    category: 'distort',
    centered: true,
    params: {
      radius: num('Radius', 0.22, 0.02, 1, { hint: 'In frame heights' }),
      refraction: num('Refraction', 0.6, -2, 2),
      shape: select('Shape', 'sphere', [
        ['sphere', 'Sphere'],
        ['lens', 'Magnifier'],
      ]),
      dispersion: num('Dispersion', 0.3, 0, 1),
      frost: num('Frost', 0, 0, 1),
      rim: num('Rim light', 0.5, 0, 1),
    },
  },
  {
    type: 'kaleidoscope',
    label: 'Kaleidoscope',
    description: 'Mirrored slices around the centre.',
    stage: 'display',
    category: 'distort',
    centered: true,
    animated: true,
    params: {
      segments: int('Segments', 6, 2, 32),
      rotation: deg('Rotation', 0),
      zoom: num('Zoom', 1, 0.2, 4),
      speed: speed(0, 2),
    },
  },
  {
    type: 'mirror',
    label: 'Mirror',
    description: 'Reflects one half of the frame onto the other, across the centre.',
    stage: 'display',
    category: 'distort',
    centered: true,
    params: {
      axis: select('Axis', 'vertical', [
        ['vertical', 'Left ↔ right'],
        ['horizontal', 'Top ↔ bottom'],
        ['both', 'Four quarters'],
      ]),
      swap: bool('Swap sides', false),
    },
  },
  {
    type: 'gridRepeat',
    label: 'Grid repeat',
    description: 'Repeats the frame in a grid of tiles.',
    stage: 'display',
    category: 'distort',
    centered: true,
    animated: true,
    params: {
      columns: int('Columns', 3, 1, 24),
      rows: int('Rows', 3, 1, 24),
      gap: px('Gap', 0, 0, 200, 60),
      gapColor: color('Gap colour', '#0d0d10'),
      offset: num('Row offset', 0, 0, 1, { hint: 'Shifts every other row, like bricks' }),
      mirror: bool('Mirror tiles', false),
      scroll: select('Scroll', 'right', [
        ['right', 'Right'],
        ['left', 'Left'],
        ['up', 'Up'],
        ['down', 'Down'],
      ]),
      speed: speed(0, 2),
    },
    showIf: { gapColor: (p) => Number(p.gap) > 0 },
  },
  // v0.5 — stylise
  {
    type: 'mosaic',
    label: 'Mosaic',
    description: 'Tiles of squares, hexagons or dots with grout between them.',
    stage: 'display',
    category: 'stylise',
    params: {
      shape: select('Shape', 'hexagons', [
        ['squares', 'Squares'],
        ['hexagons', 'Hexagons'],
        ['dots', 'Dots'],
      ]),
      size: px('Cell', 24, 4, 400, 120),
      gap: px('Gap', 2, 0, 40, 12),
      gapColor: color('Grout', '#121214'),
      relief: num('Relief', 0.25, 0, 1),
    },
  },
  {
    type: 'pixelSort',
    label: 'Pixel sort',
    description: 'Sorts runs of pixels by brightness, hue or saturation into streaks.',
    stage: 'display',
    category: 'stylise',
    params: {
      direction: select('Direction', 'down', [
        ['down', 'Down'],
        ['up', 'Up'],
        ['right', 'Right'],
        ['left', 'Left'],
      ]),
      low: num('From', 0.3, 0, 1, { hint: 'Pixels between these values are sorted' }),
      high: num('To', 0.95, 0, 1),
      length: px('Max length', 240, 8, 2000, 800),
      sortBy: select('Sort by', 'brightness', [
        ['brightness', 'Brightness'],
        ['hue', 'Hue'],
        ['saturation', 'Saturation'],
      ]),
    },
  },
  {
    type: 'oilPaint',
    label: 'Oil paint',
    description: 'Flat, brushy colour areas with soft relief (Kuwahara filter).',
    stage: 'display',
    category: 'stylise',
    params: {
      brush: px('Brush', 6, 1, 40, 20),
      relief: num('Relief', 0.3, 0, 1),
    },
  },
  {
    type: 'watercolor',
    label: 'Watercolour',
    description: 'Soft washes, pigment pooling at the edges and paper texture.',
    stage: 'display',
    category: 'stylise',
    params: {
      wash: px('Wash', 5, 1, 40, 20),
      bleed: px('Bleed', 8, 0, 80, 30),
      edges: num('Edges', 0.6, 0, 1),
      pigments: int('Pigments', 10, 2, 32),
      paper: num('Paper', 0.45, 0, 1),
      grain: px('Paper grain', 140, 10, 1000, 400),
    },
  },
  {
    type: 'toon',
    label: 'Edge / toon',
    description: 'Ink outlines and flat shading, or the outlines alone.',
    stage: 'display',
    category: 'stylise',
    params: {
      mode: select('Mode', 'toon', [
        ['toon', 'Toon'],
        ['edges', 'Outlines only'],
      ]),
      levels: int('Levels', 4, 2, 12),
      threshold: num('Threshold', 0.25, 0, 1),
      width: px('Line', 1.5, 0.5, 12, 6),
      line: color('Line colour', '#111111'),
      paper: color('Paper', '#fbf9f4'),
    },
    showIf: { levels: (p) => p.mode === 'toon', paper: (p) => p.mode === 'edges' },
  },
  // v0.5 — print & screen
  {
    type: 'risograph',
    label: 'Risograph',
    description: 'Two spot inks, grainy coverage and misregistration.',
    stage: 'display',
    category: 'print',
    params: {
      ink1: color('Ink 1', '#ff48b0'),
      ink2: color('Ink 2', '#0078bf'),
      paper: color('Paper', '#f4efe4'),
      misregistration: px('Misregistration', 3, 0, 40, 12),
      grain: num('Grain', 0.6, 0, 1),
      grainSize: px('Grain size', 1.5, 0.5, 8),
      seed: seed(5),
    },
  },
  {
    type: 'crt',
    label: 'CRT',
    description: 'Scanlines, phosphor mask, curved glass and a rolling bar.',
    stage: 'display',
    category: 'print',
    animated: true,
    params: {
      scanlines: num('Scanlines', 0.5, 0, 1),
      line: px('Line', 3, 1, 20),
      mask: select('Mask', 'aperture', [
        ['aperture', 'Aperture grille'],
        ['shadow', 'Shadow mask'],
        ['none', 'None'],
      ]),
      curvature: num('Curvature', 0.15, 0, 1),
      glow: num('Glow', 0.3, 0, 1),
      roll: num('Roll', 0.15, 0, 1),
      speed: speed(0.25),
    },
  },
  // v0.5 — colour
  {
    type: 'gradientMap',
    label: 'Gradient map',
    description: 'Maps brightness to a three-colour gradient.',
    stage: 'display',
    category: 'colour',
    params: {
      shadows: color('Shadows', '#1b1035'),
      midtones: color('Midtones', '#e0457b'),
      highlights: color('Highlights', '#ffe9a8'),
      midpoint: num('Midpoint', 0.5, 0.05, 0.95),
      mix: num('Mix', 1, 0, 1),
    },
  },
  // v0.5 — lens & film
  {
    type: 'tiltShift',
    label: 'Tilt-shift',
    description: 'Blurs outside a band of focus, for a miniature look.',
    stage: 'display',
    category: 'lens',
    centered: true,
    params: {
      shape: select('Shape', 'band', [
        ['band', 'Band'],
        ['radial', 'Round'],
      ]),
      blur: px('Blur', 16, 0, 120, 60),
      focus: num('Focus', 0.2, 0, 1, { hint: 'Sharp area, in frame heights' }),
      feather: num('Feather', 0.3, 0.01, 1),
      angle: deg('Angle', 0, -90, 90),
      saturation: num('Saturation', 0.15, -1, 1),
    },
    showIf: { angle: (p) => p.shape === 'band' },
  },
  {
    type: 'trail',
    label: 'Trail',
    description:
      'Frame feedback: motion leaves echoes that fade, drift, zoom or turn. Renders a short pre-roll so exports match.',
    stage: 'display',
    category: 'lens',
    temporal: true,
    params: {
      length: int('Length', 12, 2, 60, 'Frames until an echo fades out'),
      strength: num('Strength', 0.8, 0, 1),
      blend: select('Blend', 'mix', [
        ['mix', 'Mix'],
        ['lighten', 'Lighten'],
        ['darken', 'Darken'],
      ]),
      driftX: num('Drift X', 0, -40, 40, { unit: ' px', step: 0.5, precision: 1 }),
      driftY: num('Drift Y', 0, -40, 40, { unit: ' px', step: 0.5, precision: 1 }),
      zoom: num('Zoom', 0, -10, 10, { unit: ' %', step: 0.1, precision: 1, hint: 'Per frame' }),
      turn: num('Turn', 0, -10, 10, { unit: '°', step: 0.1, precision: 1, hint: 'Per frame' }),
    },
  },
];

const BY_TYPE = new Map(EFFECT_DEFINITIONS.map((definition) => [definition.type, definition]));

export function getEffectDefinition(type: string): EffectDefinition | undefined {
  return BY_TYPE.get(type);
}

export const EFFECT_MOTION_MODES = ['static', 'auto', 'pointer', 'drag'] as const;
export type EffectMotionMode = (typeof EFFECT_MOTION_MODES)[number];
export const EFFECT_MOTION_PATHS = ['orbit', 'sway', 'bob', 'figure8', 'drift'] as const;
export type EffectMotionPath = (typeof EFFECT_MOTION_PATHS)[number];

/**
 * How the centre of a centred effect moves (v0.5).
 * - `static`: it stays at `center` (which can be keyframed).
 * - `auto`: it travels along `path` around `center`, driven by the timeline (exports too).
 * - `pointer`: it follows the pointer in the viewport (Interact mode) and in embeds.
 * - `drag`: it follows the pointer while the button is held, then springs back.
 * Pointer and drag use a spring (`mass`, `bounce`); exports use `center`.
 */
export const EffectMotionSchema = z.object({
  mode: z.enum(EFFECT_MOTION_MODES).default('static'),
  path: z.enum(EFFECT_MOTION_PATHS).default('orbit'),
  /** Size of the auto path, in frame heights. */
  radius: z.number().min(0).max(2).default(0.2),
  /** Auto path cycles per second (rounded to whole cycles per loop). */
  speed: z.number().min(0).max(4).default(0.25),
  /** Spring mass: heavier centres lag further behind the pointer. */
  mass: z.number().min(0.1).max(5).default(1),
  /** 0 = smooth (no overshoot), 1 = very bouncy. */
  bounce: z.number().min(0).max(1).default(0.3),
});
export type EffectMotion = z.infer<typeof EffectMotionSchema>;

export const EffectSpecSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  enabled: z.boolean().default(true),
  params: z.record(z.string(), z.union([z.number(), z.boolean(), z.string()])).default({}),
  /**
   * Centre of centred effects in frame coordinates (0,0 top-left, 1,1 bottom-right); may
   * lie outside the frame. Absent = the middle of the frame (v0.5, additive).
   */
  center: z.tuple([z.number().min(-2).max(3), z.number().min(-2).max(3)]).optional(),
  motion: EffectMotionSchema.optional(),
});
export type EffectSpec = z.infer<typeof EffectSpecSchema>;

export const DEFAULT_EFFECT_CENTER: readonly [number, number] = [0.5, 0.5];
const DEFAULT_MOTION = EffectMotionSchema.parse({});

/** The effect's motion settings with every default filled in. */
export function resolveEffectMotion(spec: Pick<EffectSpec, 'motion'>): EffectMotion {
  return spec.motion ? { ...DEFAULT_MOTION, ...spec.motion } : DEFAULT_MOTION;
}

/**
 * A rate (cycles per second) adjusted so a looping timeline holds a whole number of cycles:
 * anything periodic in `t × rate` then ends where it starts.
 */
export function loopRate(
  rate: number,
  animation: { duration: number; loop: boolean } | undefined,
): number {
  if (!(rate > 0)) return 0;
  if (!animation?.loop || !(animation.duration > 0)) return rate;
  return Math.max(1, Math.round(rate * animation.duration)) / animation.duration;
}

const TAU = Math.PI * 2;

/** Offset of an auto path at phase `c` (cycles), in frame heights, y down. */
export function motionPathOffset(path: EffectMotionPath, c: number): [number, number] {
  const a = TAU * c;
  switch (path) {
    case 'orbit':
      return [Math.cos(a), Math.sin(a)];
    case 'sway':
      return [Math.sin(a), 0];
    case 'bob':
      return [0, Math.sin(a)];
    case 'figure8':
      return [Math.sin(a), Math.sin(2 * a) * 0.5];
    case 'drift':
      // A smooth wandering loop: whole harmonics only, so it closes after one cycle.
      return [
        (Math.sin(a) * 0.6 + Math.sin(2 * a + 1.3) * 0.3 + Math.sin(3 * a + 0.4) * 0.1) * 1.15,
        (Math.cos(a + 0.7) * 0.5 + Math.sin(2 * a + 2.1) * 0.35 + Math.cos(3 * a + 1.9) * 0.15) *
          1.15,
      ];
  }
}

export interface EffectPlacement {
  /** Frame coordinates (0,0 top-left). */
  center: [number, number];
  /** Frame heights per second, y down (for effects that react to movement). */
  velocity: [number, number];
}

/**
 * Where a centred effect sits at time `t`, as exports see it: `center` (already evaluated
 * by the timeline when keyframed), plus the auto path. Pointer and drag modes are live
 * interactions: hosts override them with their own spring (see @galbe/engine).
 */
export function effectPlacement(
  spec: Pick<EffectSpec, 'center' | 'motion'>,
  t: number,
  context: { aspect: number; animation?: { duration: number; loop: boolean } },
): EffectPlacement {
  const [cx, cy] = spec.center ?? DEFAULT_EFFECT_CENTER;
  const motion = resolveEffectMotion(spec);
  if (motion.mode !== 'auto' || !(motion.radius > 0) || !(motion.speed > 0))
    return { center: [cx, cy], velocity: [0, 0] };
  const rate = loopRate(motion.speed, context.animation);
  const aspect = context.aspect > 0 ? context.aspect : 1;
  const at = (time: number) => {
    const [ox, oy] = motionPathOffset(motion.path, time * rate);
    return [cx + (ox * motion.radius) / aspect, cy + oy * motion.radius] as const;
  };
  const [x, y] = at(t);
  const h = 1e-3;
  const [x2, y2] = at(t + h);
  return { center: [x, y], velocity: [((x2 - x) * aspect) / h, (y2 - y) / h] };
}

/** Whether an effect changes over time on its own (animated params or an auto path). */
export function effectIsAnimated(spec: EffectSpec): boolean {
  if (!spec.enabled) return false;
  const definition = getEffectDefinition(spec.type);
  if (!definition) return false;
  if (definition.animated && Number(resolveEffectParams(spec).speed) > 0) return true;
  const motion = resolveEffectMotion(spec);
  return !!definition.centered && motion.mode === 'auto' && motion.radius > 0 && motion.speed > 0;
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
