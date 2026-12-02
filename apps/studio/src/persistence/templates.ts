import { createId, type GalbeDocument, unpackGalbe } from '@galbe/core';
import { storeUnpackedAssets } from './galbeFiles.ts';
import { openDocument } from './session.ts';

/** Where the bundled templates are served (copied from `templates/` by the build). */
export const TEMPLATES_BASE = new URL('templates/', document.baseURI).href;

export interface TemplateEntry {
  id: string;
  name: string;
  category: string;
  description: string;
  format: GalbeDocument['frame']['preset'];
  width: number;
  height: number;
  animated: boolean;
  file: string;
  preview: string;
  previewTime: number;
}

let index: Promise<TemplateEntry[]> | null = null;

/** The template gallery (`templates/index.json`), fetched once. */
export function loadTemplateIndex(): Promise<TemplateEntry[]> {
  index ??= fetch(new URL('index.json', TEMPLATES_BASE)).then(async (response) => {
    if (!response.ok) throw new Error('Templates are not available in this build.');
    const json = (await response.json()) as { version: number; templates: TemplateEntry[] };
    return json.templates;
  });
  index.catch(() => {
    index = null;
  });
  return index;
}

export const templateUrl = (path: string): string => new URL(path, TEMPLATES_BASE).href;

/**
 * A new project from a template: a fresh id and dates, so the template itself is never
 * edited and the same template can be started any number of times.
 */
export async function createFromTemplate(entry: TemplateEntry): Promise<GalbeDocument> {
  const response = await fetch(templateUrl(entry.file));
  if (!response.ok) throw new Error(`The template "${entry.name}" could not be downloaded.`);
  const { document, assets } = await unpackGalbe(new Uint8Array(await response.arrayBuffer()));
  await storeUnpackedAssets(document, assets);
  const now = new Date().toISOString();
  const doc: GalbeDocument = {
    ...document,
    id: createId(),
    name: entry.name,
    createdAt: now,
    updatedAt: now,
  };
  await openDocument(doc, { save: true });
  return doc;
}
