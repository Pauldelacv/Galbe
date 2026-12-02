import {
  createDocument,
  createGroupNode,
  createMotion,
  createOverlay,
  createPrimitiveNode,
  createShapeNode,
  createTextNode,
  type FramePresetId,
  type GalbeDocument,
  type GalbeDocumentInput,
  getFramePreset,
  setKeyframe,
} from '@galbe/core';
import { effect, font, hdri, library, material, TEMPLATE_DATE } from './kit.ts';

export const TEMPLATE_CATEGORIES = [
  'type',
  'logo',
  'social',
  'objects',
  'motion',
  'print',
] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

export interface TemplateDefinition {
  /** Stable kebab-case id (file name). Never reused. */
  id: string;
  name: string;
  category: TemplateCategory;
  description: string;
  /** Timeline time shown in the gallery preview. */
  previewTime?: number;
  build: () => GalbeDocument;
}

function frame(preset: Exclude<FramePresetId, 'custom'>) {
  const definition = getFramePreset(preset)!;
  return { preset, width: definition.width, height: definition.height };
}

function scene(input: Partial<GalbeDocumentInput> & { name: string }): GalbeDocument {
  return createDocument({ createdAt: TEMPLATE_DATE, updatedAt: TEMPLATE_DATE, ...input });
}

/** A four-pointed sparkle drawn for Galbe (100 × 100 units). */
const SPARKLE =
  'M50 0C52.5 28 72 47.5 100 50C72 52.5 52.5 72 50 100C47.5 72 28 52.5 0 50C28 47.5 47.5 28 50 0Z';

export const TEMPLATES: readonly TemplateDefinition[] = [
  {
    id: 'chrome-mark',
    name: 'Chrome mark',
    category: 'logo',
    description:
      'A mirror-chrome emblem on a reflective floor. Paste your SVG logo to swap the mark.',
    build() {
      const chrome = material('chrome');
      const mark = createShapeNode({
        name: 'Mark (paste your SVG)',
        viewBox: [0, 0, 100, 100],
        paths: [{ id: 'sparkle', name: 'Sparkle', d: SPARKLE }],
        size: 2,
        depth: 0.34,
        curveSegments: 16,
        bevel: { enabled: true, size: 0.05, thickness: 0.08, segments: 6 },
        materialId: chrome.id,
        transform: { position: [0, 0.2, 0], rotation: [0, -16, 0] },
      });
      const ring = createPrimitiveNode({
        name: 'Ring',
        kind: 'torus',
        params: { radius: 1.55, tube: 0.05, detail: 4 },
        materialId: chrome.id,
        transform: { position: [0, 0.2, -0.2] },
      });
      return scene({
        name: 'Chrome mark',
        frame: frame('1:1'),
        background: {
          type: 'gradient',
          kind: 'radial',
          stops: [
            { color: '#3a3a44', position: 0 },
            { color: '#09090b', position: 1 },
          ],
          center: [0.5, 0.4],
          radius: 0.95,
        },
        camera: { fov: 27, position: [0, 0.75, 9.6], target: [0, 0.05, 0] },
        environment: { hdri: hdri('studio-small-09'), intensity: 1.1, rotation: 120 },
        ground: {
          contactShadow: { opacity: 0.6, blur: 2.5 },
          reflection: { enabled: true, strength: 0.4, blur: 0.3, fade: 1.6 },
        },
        materials: library(chrome),
        nodes: [mark, ring],
        animation: {
          duration: 4,
          motions: [createMotion('swing', { nodeId: mark.id, axis: 'y', angle: 22 })],
        },
      });
    },
  },
  {
    id: 'glass-type',
    name: 'Glass type',
    category: 'type',
    description: 'Clear glass lettering refracting a vivid mesh gradient.',
    previewTime: 1,
    build() {
      const glass = material('glass', {
        thickness: 2.2,
        ior: 1.85,
        dispersion: 5,
        roughness: 0.08,
        attenuationColor: '#fff4fb',
        attenuationDistance: 3,
      });
      const word = createTextNode({
        name: 'glass',
        text: 'glass',
        font: font('Bricolage Grotesque', 800),
        size: 1.3,
        depth: 0.6,
        curveSegments: 12,
        bevel: { enabled: true, size: 0.04, thickness: 0.06, segments: 6 },
        materialId: glass.id,
        transform: { rotation: [0, -12, 0] },
      });
      return scene({
        name: 'Glass type',
        frame: frame('4:5'),
        background: {
          type: 'gradient',
          kind: 'mesh',
          points: [
            { color: '#ff5a36', position: [0.12, 0.14] },
            { color: '#ffc93c', position: [0.88, 0.18] },
            { color: '#7b4dff', position: [0.16, 0.86] },
            { color: '#00c2d1', position: [0.86, 0.84] },
            { color: '#ff7ac8', position: [0.5, 0.5] },
          ],
          softness: 1.3,
          noise: 0.03,
        },
        camera: { fov: 27, position: [0, 1.6, 10.8], target: [0, 0, 0] },
        environment: { hdri: hdri('studio-small-09'), intensity: 1.2, rotation: 120 },
        ground: { contactShadow: { opacity: 0.35, blur: 3 } },
        materials: library(glass),
        nodes: [word],
        animation: {
          duration: 4,
          motions: [createMotion('float', { nodeId: word.id, amplitude: 0.12, tilt: 6 })],
        },
      });
    },
  },
  {
    id: 'story-drop',
    name: 'Story drop',
    category: 'social',
    description: 'A 9:16 key visual with pearlescent type, captions and room for app UI.',
    previewTime: 1,
    build() {
      const pearl = material('pearl');
      const title = createTextNode({
        name: 'NEW DROP',
        text: 'NEW\nDROP',
        font: font('Anton'),
        size: 1.45,
        depth: 0.4,
        lineHeight: 0.95,
        bevel: { enabled: true, size: 0.025, thickness: 0.04, segments: 5 },
        materialId: pearl.id,
      });
      return scene({
        name: 'Story drop',
        frame: frame('9:16'),
        background: {
          type: 'gradient',
          kind: 'radial',
          stops: [
            { color: '#7a4dff', position: 0 },
            { color: '#2a1257', position: 0.55 },
            { color: '#0d0719', position: 1 },
          ],
          center: [0.5, 0.42],
          radius: 1.1,
        },
        camera: { fov: 27, position: [0, 0.2, 15.5], target: [0, -0.55, 0] },
        environment: { hdri: hdri('neon-photostudio'), intensity: 1.1, rotation: 20 },
        ground: { contactShadow: { opacity: 0.5, blur: 3 } },
        materials: library(pearl),
        nodes: [title],
        overlays: [
          createOverlay({
            name: 'Season',
            text: 'Spring / Summer 27',
            font: font('Inter', 700),
            size: 0.019,
            letterSpacing: 0.3,
            uppercase: true,
            color: '#e9e2ff',
            position: [0.5, 0.15],
          }),
          createOverlay({
            name: 'Call to action',
            text: 'Available Friday',
            font: font('Instrument Serif', 400, 'italic'),
            size: 0.048,
            color: '#ffffff',
            position: [0.5, 0.72],
          }),
          createOverlay({
            name: 'Handle',
            text: '@yourbrand',
            font: font('Inter', 400),
            size: 0.018,
            color: '#d9d1ff',
            opacity: 0.8,
            position: [0.5, 0.765],
          }),
        ],
        animation: {
          duration: 4,
          motions: [createMotion('float', { nodeId: title.id, amplitude: 0.1, tilt: 5 })],
        },
      });
    },
  },
  {
    id: 'sticker',
    name: '3D sticker',
    category: 'social',
    description:
      'Bubbly glossy type and confetti on a transparent background, ready to drop anywhere.',
    build() {
      const yellow = material('glossy-plastic', { color: '#ffc21a', name: 'Yellow plastic' });
      const pink = material('glossy-plastic', { color: '#ff4fa3', name: 'Pink plastic' });
      const blue = material('glossy-plastic', { color: '#3d7bff', name: 'Blue plastic' });
      const mint = material('glossy-plastic', { color: '#2fd6a7', name: 'Mint plastic' });
      const word = createTextNode({
        name: 'WOW',
        text: 'WOW',
        font: font('Lilita One'),
        size: 1.35,
        depth: 0.55,
        curveSegments: 12,
        bevel: { enabled: true, size: 0.06, thickness: 0.1, segments: 8 },
        materialId: yellow.id,
        transform: { rotation: [0, 0, 6] },
      });
      const dot = (name: string, id: string, radius: number, position: [number, number, number]) =>
        createPrimitiveNode({
          name,
          kind: 'sphere',
          params: { radius, detail: 3 },
          materialId: id,
          transform: { position },
        });
      const dots = [
        dot('Pink dot', pink.id, 0.2, [-1.5, 0.9, 0.2]),
        dot('Blue dot', blue.id, 0.14, [1.6, -0.75, 0.3]),
        dot('Mint dot', mint.id, 0.11, [1.35, 1.0, -0.1]),
      ];
      return scene({
        name: '3D sticker',
        frame: frame('1:1'),
        background: { type: 'transparent' },
        camera: { fov: 27, position: [0, 0.3, 9], target: [0, 0.05, 0] },
        environment: { hdri: hdri('studio-small-09'), intensity: 1.1, rotation: 120 },
        ground: { contactShadow: { enabled: false } },
        materials: library(yellow, pink, blue, mint),
        nodes: [word, ...dots],
        animation: {
          duration: 3,
          motions: [
            createMotion('swing', { nodeId: word.id, axis: 'z', angle: 5 }),
            ...dots.map((node, index) =>
              createMotion('float', { nodeId: node.id, amplitude: 0.12 + index * 0.03, tilt: 0 }),
            ),
          ],
        },
      });
    },
  },
  {
    id: 'neon-sign',
    name: 'Neon sign',
    category: 'type',
    description: 'Glowing script on a wet floor, with a flicker keyed on the timeline.',
    previewTime: 0.5,
    build() {
      const pink = material('neon', {
        color: '#ff2e9a',
        emissive: '#ff2e9a',
        emissiveIntensity: 2.6,
      });
      const cyan = material('neon', {
        color: '#2be4ff',
        emissive: '#2be4ff',
        emissiveIntensity: 2.2,
        name: 'Neon cyan',
      });
      const script = createTextNode({
        name: 'open late',
        text: 'open late',
        font: font('Pacifico'),
        size: 1,
        depth: 0.1,
        curveSegments: 12,
        bevel: { enabled: true, size: 0.03, thickness: 0.03, segments: 4 },
        materialId: pink.id,
        transform: { position: [0, -0.1, 0] },
      });
      const hours = createTextNode({
        name: '24 / 7',
        text: '24 / 7',
        font: font('Unbounded', 700),
        size: 0.34,
        depth: 0.08,
        letterSpacing: 0.18,
        bevel: { enabled: true, size: 0.015, thickness: 0.02, segments: 3 },
        materialId: cyan.id,
        transform: { position: [0, 1.0, 0] },
      });
      const doc = scene({
        name: 'Neon sign',
        frame: frame('16:9'),
        background: { type: 'color', color: '#07050c' },
        camera: { fov: 27, position: [0, 0.9, 8.6], target: [0, -0.15, 0] },
        environment: { hdri: hdri('neon-photostudio'), intensity: 0.25, rotation: 0 },
        ground: {
          contactShadow: { enabled: false },
          offset: 0.2,
          scale: 5,
          reflection: { enabled: true, strength: 0.35, blur: 0.12, fade: 2, color: '#07050c' },
        },
        materials: library(pink, cyan),
        nodes: [script, hours],
        effects: [
          effect('bloom', { intensity: 1.1, threshold: 0.75, radius: 0.6 }),
          effect('grain', { amount: 0.05 }),
        ],
        animation: { duration: 4 },
      });
      // A short flicker, held between keys like a failing tube.
      const path = `materials.${pink.id}.emissiveIntensity`;
      for (const [time, value] of [
        [0, 2.6],
        [2.2, 2.6],
        [2.26, 0.5],
        [2.32, 2.6],
        [2.4, 0.8],
        [2.46, 2.6],
      ] as const)
        setKeyframe(doc.animation, path, time, value, 'hold');
      return doc;
    },
  },
  {
    id: 'golden-hour',
    name: 'Golden hour',
    category: 'type',
    description: 'Italic serif in polished gold, lit and framed by a sunset sky.',
    build() {
      const gold = material('gold');
      const title = createTextNode({
        name: 'Golden hour',
        text: 'Golden\nhour',
        font: font('Playfair Display', 900, 'italic'),
        size: 1.05,
        depth: 0.28,
        lineHeight: 0.95,
        curveSegments: 12,
        bevel: { enabled: true, size: 0.02, thickness: 0.03, segments: 5 },
        materialId: gold.id,
      });
      return scene({
        name: 'Golden hour',
        frame: frame('4:5'),
        background: {
          type: 'gradient',
          kind: 'radial',
          stops: [
            { color: '#f0a050', position: 0 },
            { color: '#9a3a12', position: 0.55 },
            { color: '#2a0d05', position: 1 },
          ],
          center: [0.5, 0.36],
          radius: 1.05,
        },
        camera: { fov: 27, position: [0, 0.35, 10.4], target: [0, 0.1, 0] },
        environment: { hdri: hdri('venice-sunset'), intensity: 1.25, rotation: 200 },
        ground: { contactShadow: { opacity: 0.45, blur: 3 } },
        materials: library(gold),
        nodes: [title],
        effects: [
          effect('lut', { lut: 'builtin:luts/warm', intensity: 0.45 }),
          effect('vignette', { darkness: 0.45, offset: 0.5 }),
          effect('grain', { amount: 0.045 }),
        ],
        overlays: [
          createOverlay({
            name: 'Caption',
            text: 'Nº 07 — the autumn edit',
            font: font('Instrument Serif', 400, 'italic'),
            size: 0.042,
            color: '#ffe9cc',
            position: [0.5, 0.86],
            shadow: 0.4,
          }),
        ],
      });
    },
  },
  {
    id: 'holo-badge',
    name: 'Holo badge',
    category: 'logo',
    description: 'A spinning holographic coin with chrome numerals — a badge, a price, a stamp.',
    previewTime: 0.45,
    build() {
      const holo = material('holographic', { roughness: 0.28, color: '#e8ebf2' });
      const chrome = material('chrome');
      const blue = material('satin-paint', { color: '#2236ff', name: 'Blue paint' });
      const badge = createGroupNode({ name: 'Badge' });
      const coin = createPrimitiveNode({
        name: 'Coin',
        kind: 'cylinder',
        params: { radius: 1.35, height: 0.16, detail: 4 },
        materialId: holo.id,
        parentId: badge.id,
        transform: { rotation: [90, 0, 0] },
      });
      const rim = createPrimitiveNode({
        name: 'Rim',
        kind: 'torus',
        params: { radius: 1.35, tube: 0.085, detail: 4 },
        materialId: chrome.id,
        parentId: badge.id,
      });
      const label = createTextNode({
        name: '100%',
        text: '100%',
        font: font('Unbounded', 900),
        size: 0.55,
        depth: 0.08,
        letterSpacing: -0.02,
        bevel: { enabled: true, size: 0.012, thickness: 0.02, segments: 4 },
        materialId: blue.id,
        parentId: badge.id,
        transform: { position: [0, 0, 0.12] },
      });
      return scene({
        name: 'Holo badge',
        frame: frame('1:1'),
        background: {
          type: 'gradient',
          kind: 'linear',
          angle: 180,
          stops: [
            { color: '#eae6ff', position: 0 },
            { color: '#c6d4ff', position: 1 },
          ],
        },
        camera: { fov: 27, position: [0, 0.6, 9.4], target: [0, 0.05, 0] },
        environment: { hdri: hdri('studio-small-09'), intensity: 1.3, rotation: 120 },
        ground: { contactShadow: { opacity: 0.4, blur: 3.5 } },
        materials: library(holo, chrome, blue),
        nodes: [badge, coin, rim, label],
        animation: {
          duration: 5,
          motions: [createMotion('spin', { nodeId: badge.id, axis: 'y', easing: 'easeInOut' })],
        },
      });
    },
  },
  {
    id: 'soft-shapes',
    name: 'Soft shapes',
    category: 'objects',
    description: 'A pastel still life of clay primitives with soft contact shadows.',
    previewTime: 1,
    build() {
      const clay = (name: string, color: string) => material('clay', { name, color });
      const peach = clay('Peach clay', '#f3a98c');
      const lilac = clay('Lilac clay', '#b7a5ff');
      const mint = clay('Mint clay', '#8fe0c4');
      const butter = clay('Butter clay', '#ffd774');
      const sky = clay('Sky clay', '#86adff');
      const block = createPrimitiveNode({
        name: 'Block',
        kind: 'roundedBox',
        params: { size: [1.6, 0.9, 1.6], cornerRadius: 0.2, detail: 3 },
        materialId: peach.id,
        transform: { position: [-0.45, -0.55, 0], rotation: [0, 22, 0] },
      });
      const ball = createPrimitiveNode({
        name: 'Ball',
        kind: 'sphere',
        params: { radius: 0.55, detail: 4 },
        materialId: lilac.id,
        transform: { position: [-0.45, 0.45, 0.05] },
      });
      const ring = createPrimitiveNode({
        name: 'Ring',
        kind: 'torus',
        params: { radius: 0.55, tube: 0.2, detail: 4 },
        materialId: mint.id,
        transform: { position: [1.3, -0.25, 0.55], rotation: [0, -35, 0] },
      });
      const cone = createPrimitiveNode({
        name: 'Cone',
        kind: 'cone',
        params: { radius: 0.42, height: 1.1, detail: 4 },
        materialId: butter.id,
        transform: { position: [-1.75, -0.45, -0.85] },
      });
      const pill = createPrimitiveNode({
        name: 'Pill',
        kind: 'capsule',
        params: { radius: 0.22, height: 0.9, detail: 4 },
        materialId: sky.id,
        transform: { position: [-0.95, -0.78, 1.45], rotation: [0, 60, 90] },
      });
      return scene({
        name: 'Soft shapes',
        frame: frame('4:5'),
        background: { type: 'color', color: '#f1e8dd' },
        camera: { fov: 27, position: [3.1, 3.6, 11.4], target: [-0.05, -0.35, 0] },
        environment: { hdri: hdri('brown-photostudio-02'), intensity: 1.15, rotation: 30 },
        ground: {
          offset: 0,
          scale: 3,
          contactShadow: { opacity: 0.6, blur: 3, far: 1.6, color: '#5a3a2c' },
        },
        materials: library(peach, lilac, mint, butter, sky),
        nodes: [block, ball, ring, cone, pill],
        animation: {
          duration: 4,
          motions: [
            createMotion('float', { nodeId: ball.id, amplitude: 0.14, tilt: 0 }),
            createMotion('swing', { nodeId: ring.id, axis: 'y', angle: 18 }),
          ],
        },
      });
    },
  },
  {
    id: 'liquid-chrome',
    name: 'Liquid chrome',
    category: 'motion',
    description: 'Wavy chrome type with a wave rolling through the letters, under neon light.',
    previewTime: 1.2,
    build() {
      const chrome = material('chrome');
      const word = createTextNode({
        name: 'liquid',
        text: 'liquid',
        font: font('Syne', 800),
        size: 1.35,
        depth: 0.42,
        curveSegments: 12,
        bevel: { enabled: true, size: 0.04, thickness: 0.05, segments: 6 },
        deform: { wave: { enabled: true, amplitude: 0.16, frequency: 1, axis: 'z' } },
        materialId: chrome.id,
      });
      return scene({
        name: 'Liquid chrome',
        frame: frame('16:9'),
        background: {
          type: 'gradient',
          kind: 'linear',
          angle: 160,
          stops: [
            { color: '#160c2e', position: 0 },
            { color: '#05050a', position: 1 },
          ],
        },
        camera: { fov: 27, position: [0, 0.6, 8], target: [0, 0, 0] },
        environment: { hdri: hdri('neon-photostudio'), intensity: 1.3, rotation: 200 },
        ground: { contactShadow: { opacity: 0.5, blur: 3 } },
        materials: library(chrome),
        nodes: [word],
        effects: [effect('chromaticAberration', { amount: 3 }), effect('grain', { amount: 0.05 })],
        animation: {
          duration: 4,
          motions: [
            createMotion('wave', { nodeId: word.id, amplitude: 0.22, wavelength: 4, rotate: 10 }),
          ],
        },
      });
    },
  },
  {
    id: 'type-poster',
    name: 'Type poster',
    category: 'print',
    description: 'An A4 exhibition poster: twisted red type on paper, with editorial captions.',
    build() {
      const red = material('satin-paint', { color: '#e8381c', metalness: 0.1, name: 'Red paint' });
      const title = createTextNode({
        name: 'FORM PLAY',
        text: 'FORM\nPLAY',
        font: font('Unbounded', 900),
        size: 1,
        depth: 0.55,
        lineHeight: 0.92,
        bevel: { enabled: true, size: 0.025, thickness: 0.04, segments: 5 },
        deform: { twist: { enabled: true, angle: 28 } },
        materialId: red.id,
        transform: { rotation: [0, -14, 0] },
      });
      const ink = '#161412';
      return scene({
        name: 'Type poster',
        frame: frame('a4'),
        background: { type: 'color', color: '#f2ede3' },
        camera: { fov: 27, position: [0, 0.3, 12.4], target: [0, 0.05, 0] },
        environment: { hdri: hdri('studio-small-09'), intensity: 1, rotation: 150 },
        ground: { contactShadow: { opacity: 0.45, blur: 3.5, far: 1.5 } },
        materials: library(red),
        nodes: [title],
        effects: [effect('grain', { amount: 0.06, size: 2 })],
        overlays: [
          createOverlay({
            name: 'Event',
            text: 'Design Week 27',
            font: font('Inter', 900),
            size: 0.03,
            letterSpacing: -0.02,
            align: 'left',
            color: ink,
            position: [0.07, 0.07],
          }),
          createOverlay({
            name: 'Dates',
            text: '12.03 — 30.04',
            font: font('Inter', 700),
            size: 0.017,
            align: 'right',
            color: ink,
            position: [0.93, 0.07],
          }),
          createOverlay({
            name: 'Tagline',
            text: 'An exhibition about\nshapes that play.',
            font: font('Instrument Serif', 400),
            size: 0.034,
            lineHeight: 1.05,
            align: 'left',
            color: ink,
            position: [0.07, 0.885],
          }),
          createOverlay({
            name: 'Details',
            text: 'Hall 4\nFree entry',
            font: font('Inter', 700),
            size: 0.015,
            lineHeight: 1.4,
            align: 'right',
            color: ink,
            position: [0.93, 0.9],
          }),
        ],
      });
    },
  },
  {
    id: 'title-reveal',
    name: 'Title reveal',
    category: 'motion',
    description: 'Letters rise in one by one, hold, then leave, while the camera glides in.',
    previewTime: 2.5,
    build() {
      const ceramic = material('ceramic', { color: '#f6f1e9' });
      const title = createTextNode({
        name: 'Hello there',
        text: 'Hello there',
        font: font('DM Serif Display'),
        size: 1,
        depth: 0.3,
        curveSegments: 12,
        bevel: { enabled: true, size: 0.02, thickness: 0.03, segments: 5 },
        materialId: ceramic.id,
      });
      return scene({
        name: 'Title reveal',
        frame: frame('16:9'),
        background: { type: 'color', color: '#0d0d10' },
        camera: { fov: 27, position: [0, 0.45, 8.4], target: [0, 0, 0] },
        environment: { hdri: hdri('studio-small-03'), intensity: 1, rotation: 20 },
        ground: { contactShadow: { opacity: 0.55, blur: 2.5 } },
        materials: library(ceramic),
        nodes: [title],
        effects: [effect('vignette', { darkness: 0.5 }), effect('grain', { amount: 0.04 })],
        animation: {
          duration: 5,
          motions: [
            createMotion('reveal', {
              nodeId: title.id,
              style: 'rise',
              mode: 'inOut',
              stagger: 0.55,
              distance: 0.5,
            }),
            createMotion('dolly', { distance: 1.2, pingPong: false, easing: 'easeOut' }),
          ],
        },
      });
    },
  },
  {
    id: 'glass-orb',
    name: 'Glass orb',
    category: 'objects',
    description: 'An organic glass blob on a ceramic pedestal — a product-shot setup.',
    previewTime: 1,
    build() {
      const glass = material('glass', {
        thickness: 1.6,
        dispersion: 4,
        attenuationColor: '#b9d2ff',
        attenuationDistance: 2.5,
      });
      const ceramic = material('ceramic', { color: '#f7f4ef' });
      const orb = createPrimitiveNode({
        name: 'Orb',
        kind: 'blob',
        params: {
          radius: 0.85,
          detail: 4,
          noise: { amplitude: 0.16, frequency: 0.8, octaves: 1, seed: 7 },
        },
        materialId: glass.id,
        transform: { position: [0, 0.15, 0] },
      });
      const pedestal = createPrimitiveNode({
        name: 'Pedestal',
        kind: 'cylinder',
        params: { radius: 1.05, height: 0.55, detail: 4 },
        materialId: ceramic.id,
        transform: { position: [0, -1.15, 0] },
      });
      return scene({
        name: 'Glass orb',
        frame: frame('1:1'),
        background: {
          type: 'gradient',
          kind: 'radial',
          stops: [
            { color: '#fbf7ff', position: 0 },
            { color: '#c3d3ff', position: 1 },
          ],
          center: [0.5, 0.38],
          radius: 0.9,
        },
        camera: { fov: 27, position: [0, 1.1, 8.2], target: [0, -0.35, 0] },
        environment: { hdri: hdri('studio-small-03'), intensity: 1.15, rotation: 40 },
        ground: { offset: 0, contactShadow: { opacity: 0.5, blur: 3.5 } },
        materials: library(glass, ceramic),
        nodes: [orb, pedestal],
        animation: {
          duration: 6,
          motions: [createMotion('spin', { nodeId: orb.id, axis: 'y' })],
        },
      });
    },
  },
];
