import {
  DEFAULT_EFFECT_CENTER,
  defaultEffectParams,
  type EffectSpec,
  EffectSpecSchema,
  getEffectDefinition,
} from './effects.ts';
import { createId } from './ids.ts';
import { DEFAULT_FONT } from './presets/fonts.ts';
import { DEFAULT_MATERIAL_PRESET_ID, getMaterialPreset } from './presets/materials.ts';
import { type Motion, MotionSchema } from './schema/animation.ts';
import {
  ImageBackgroundSchema,
  type Overlay,
  OverlaySchema,
  VideoBackgroundSchema,
} from './schema/cover.ts';
import {
  type GalbeDocument,
  type GalbeDocumentInput,
  GalbeDocumentSchema,
} from './schema/document.ts';
import {
  type MatcapMaterial,
  MatcapMaterialSchema,
  type MaterialSpec,
  type PhysicalMaterial,
  PhysicalMaterialSchema,
} from './schema/material.ts';
import type { FontRef } from './schema/nodes.ts';
import {
  type GroupNode,
  GroupNodeSchema,
  type ModelNode,
  ModelNodeSchema,
  type PrimitiveNode,
  PrimitiveNodeSchema,
  type ShapeNode,
  ShapeNodeSchema,
  type ShapePathSchema,
  type TextNode,
  TextNodeSchema,
} from './schema/nodes.ts';
import { CURRENT_SCHEMA_VERSION } from './version.ts';

export const GENERATOR = 'galbe@0.5.0';

type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

export type ShapePathInput = import('zod').input<typeof ShapePathSchema>;

/** A physical material, from a preset when `presetId` is given. */
export function createMaterial(
  presetId?: string,
  overrides: Partial<PhysicalMaterial> = {},
): PhysicalMaterial {
  const preset = presetId ? getMaterialPreset(presetId) : undefined;
  return PhysicalMaterialSchema.parse({
    ...preset?.spec,
    ...overrides,
    id: overrides.id ?? createId(),
    type: 'physical',
    ...(preset ? { preset: preset.id } : {}),
  });
}

export function createTextNode(
  input: DeepPartial<Omit<TextNode, 'type' | 'materialId'>> & { materialId: string },
): TextNode {
  return TextNodeSchema.parse({
    font: DEFAULT_FONT,
    ...input,
    id: input.id ?? createId(),
    type: 'text',
  });
}

export function createGroupNode(input: DeepPartial<Omit<GroupNode, 'type'>> = {}): GroupNode {
  return GroupNodeSchema.parse({ ...input, id: input.id ?? createId(), type: 'group' });
}

export function createShapeNode(
  input: DeepPartial<Omit<ShapeNode, 'type' | 'materialId' | 'paths' | 'viewBox'>> &
    Pick<ShapeNode, 'materialId' | 'viewBox'> & { paths: ShapePathInput[] },
): ShapeNode {
  return ShapeNodeSchema.parse({ ...input, id: input.id ?? createId(), type: 'shape' });
}

export function createPrimitiveNode(
  input: DeepPartial<Omit<PrimitiveNode, 'type' | 'materialId'>> & { materialId: string },
): PrimitiveNode {
  return PrimitiveNodeSchema.parse({ ...input, id: input.id ?? createId(), type: 'primitive' });
}

export function createModelNode(
  input: DeepPartial<Omit<ModelNode, 'type' | 'materialId' | 'source' | 'format'>> &
    Pick<ModelNode, 'materialId' | 'source' | 'format'>,
): ModelNode {
  return ModelNodeSchema.parse({ ...input, id: input.id ?? createId(), type: 'model' });
}

export function createMatcapMaterial(
  input: Partial<Omit<MatcapMaterial, 'type'>> & Pick<MatcapMaterial, 'matcap'>,
): MatcapMaterial {
  return MatcapMaterialSchema.parse({ ...input, id: input.id ?? createId(), type: 'matcap' });
}

export function createEffect(type: string, params: EffectSpec['params'] = {}): EffectSpec {
  // Centred effects start with an explicit centre and motion, so the first edit of either
  // can be keyed like any other value.
  const centered = getEffectDefinition(type)?.centered;
  return EffectSpecSchema.parse({
    id: createId(),
    type,
    enabled: true,
    params: { ...defaultEffectParams(type), ...params },
    ...(centered ? { center: [...DEFAULT_EFFECT_CENTER], motion: {} } : {}),
  });
}

/** An empty, valid document. */
export function createDocument(input: Partial<GalbeDocumentInput> = {}): GalbeDocument {
  const now = new Date().toISOString();
  return GalbeDocumentSchema.parse({
    generator: GENERATOR,
    createdAt: now,
    updatedAt: now,
    ...input,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    id: input.id ?? createId(),
  });
}

/** The scene a new project starts with: one line of chrome type. */
export function createStarterDocument(name = 'Untitled'): GalbeDocument {
  const material: MaterialSpec = createMaterial(DEFAULT_MATERIAL_PRESET_ID);
  const text = createTextNode({ name: 'Galbe', text: 'Galbe', materialId: material.id });
  return createDocument({
    name,
    // Puts the soft boxes of the default studio HDRI in front of the text, so chrome
    // reads as a bright gradient instead of reflecting the dark back of the studio.
    environment: { hdri: 'builtin:hdri/studio-small-09', intensity: 1, rotation: 120 },
    materials: { [material.id]: material },
    nodes: [text],
  });
}

/** A 2D text overlay (Cover tool). */
export function createOverlay(
  input: Partial<Omit<Overlay, 'font'>> & { font?: FontRef } = {},
): Overlay {
  return OverlaySchema.parse({ font: DEFAULT_FONT, ...input, id: input.id ?? createId() });
}

/** A preset motion with its defaults. */
export function createMotion<T extends Motion['type']>(
  type: T,
  input: Partial<Extract<Motion, { type: T }>> & Record<string, unknown> = {},
): Extract<Motion, { type: T }> {
  return MotionSchema.parse({ ...input, id: input.id ?? createId(), type }) as Extract<
    Motion,
    { type: T }
  >;
}

/** Largest side of a frame (see `FrameSchema`). */
const MAX_FRAME_SIDE = 16384;

/**
 * A project made of one image or video and nothing else (v0.5): the frame takes the
 * source's size (scaled down only past the frame limit), the timeline its length, and the
 * media fills the frame as the background. Effects then apply to it.
 */
export function createMediaDocument(input: {
  name: string;
  kind: 'image' | 'video';
  /** `asset:` URI of the stored file. */
  uri: string;
  width: number;
  height: number;
  /** Clip length in seconds (videos). */
  duration?: number;
}): GalbeDocument {
  const { name, kind, uri } = input;
  const width = Math.max(1, input.width || 1080);
  const height = Math.max(1, input.height || 1080);
  const fit = Math.min(1, MAX_FRAME_SIDE / Math.max(width, height));
  const side = (value: number) => Math.min(MAX_FRAME_SIDE, Math.max(16, Math.round(value * fit)));
  const duration =
    input.duration && Number.isFinite(input.duration)
      ? Math.min(600, Math.max(0.1, Math.round(input.duration * 1000) / 1000))
      : undefined;
  return createDocument({
    name,
    frame: { preset: 'custom', width: side(width), height: side(height) },
    background:
      kind === 'image'
        ? ImageBackgroundSchema.parse({ type: 'image', image: uri })
        : VideoBackgroundSchema.parse({ type: 'video', video: uri }),
    // Nothing to light: skip loading an HDRI.
    environment: { hdri: null },
    ...(kind === 'video' && duration ? { animation: { duration } } : {}),
  });
}
