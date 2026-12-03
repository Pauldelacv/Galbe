import {
  defaultEffectParams,
  type EffectSpec,
  EffectSpecSchema,
  getEffectDefinition,
} from './effects.ts';
import { createId } from './ids.ts';
import { DEFAULT_FONT } from './presets/fonts.ts';
import { FRAME_PRESETS, MAX_EXPORT_SIDE } from './presets/frames.ts';
import { DEFAULT_MATERIAL_PRESET_ID, getMaterialPreset } from './presets/materials.ts';
import { type Motion, MotionSchema } from './schema/animation.ts';
import type { AssetUri } from './schema/common.ts';
import { type Overlay, OverlaySchema } from './schema/cover.ts';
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

/** An effect with its default params (and a centre, for effects that have one). */
export function createEffect(
  type: string,
  params: EffectSpec['params'] = {},
  motion?: import('zod').input<typeof EffectSpecSchema>['motion'],
): EffectSpec {
  return EffectSpecSchema.parse({
    id: createId(),
    type,
    enabled: true,
    params: { ...defaultEffectParams(type), ...params },
    ...(motion || getEffectDefinition(type)?.center ? { motion: motion ?? {} } : {}),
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

/** An image or a video a project is started from (v0.5). */
export interface MediaProjectSource {
  kind: 'image' | 'video';
  uri: AssetUri;
  /** Pixel size of the image or video. */
  width: number;
  height: number;
  /** Seconds (videos). */
  duration?: number;
  name?: string;
}

/**
 * A project made of one image or video and nothing else: the frame takes the source's size
 * (long side capped to the largest export) and, for a video, the timeline its duration, so
 * effects apply to the media and exports come out at the source's size and length.
 */
export function createMediaDocument(source: MediaProjectSource): GalbeDocument {
  const fit = Math.min(1, MAX_EXPORT_SIDE / Math.max(source.width, source.height, 1));
  const width = Math.max(16, Math.round(source.width * fit));
  const height = Math.max(16, Math.round(source.height * fit));
  const preset =
    FRAME_PRESETS.find((p) => p.width === width && p.height === height)?.id ?? 'custom';
  const media =
    source.kind === 'image'
      ? { type: 'image' as const, image: source.uri, fit: 'cover' as const }
      : { type: 'video' as const, video: source.uri, fit: 'cover' as const, loop: true };
  const duration =
    source.kind === 'video' && source.duration && Number.isFinite(source.duration)
      ? Math.min(600, Math.max(0.1, Math.round(source.duration * 1000) / 1000))
      : undefined;
  return createDocument({
    name: source.name ?? (source.kind === 'image' ? 'Image' : 'Video'),
    frame: { preset, width, height },
    background: media,
    ground: { contactShadow: { enabled: false } },
    ...(duration ? { animation: { duration, fps: 30, loop: true } } : {}),
  });
}
