import { type GalbeDocument, isAnimated, packGalbe } from '@galbe/core';
import type { TemplateCategory, TemplateDefinition } from './definitions.ts';
import { deterministic } from './kit.ts';

/** One entry of `templates/index.json` (what the studio's gallery reads). */
export interface TemplateEntry {
  id: string;
  name: string;
  category: TemplateCategory;
  description: string;
  format: GalbeDocument['frame']['preset'];
  width: number;
  height: number;
  animated: boolean;
  /** The `.galbe` file, relative to the index. */
  file: string;
  /** Gallery image, relative to the index. */
  preview: string;
  /** Timeline time the preview shows. */
  previewTime: number;
}

export interface TemplateIndex {
  version: 1;
  templates: TemplateEntry[];
}

/** Builds a template's document; ids are seeded by the template id (reproducible). */
export const buildTemplate = (definition: TemplateDefinition): GalbeDocument =>
  deterministic(`galbe-template:${definition.id}`, () => definition.build());

export function templateEntry(definition: TemplateDefinition, doc: GalbeDocument): TemplateEntry {
  return {
    id: definition.id,
    name: definition.name,
    category: definition.category,
    description: definition.description,
    format: doc.frame.preset,
    width: doc.frame.width,
    height: doc.frame.height,
    animated: isAnimated(doc),
    file: `${definition.id}.galbe`,
    preview: `previews/${definition.id}.jpg`,
    previewTime: definition.previewTime ?? 0,
  };
}

/** Templates only use builtin assets, so the archive holds the scene alone. */
export const packTemplate = (doc: GalbeDocument): Promise<Uint8Array> =>
  packGalbe({ document: doc, getAsset: () => undefined });
