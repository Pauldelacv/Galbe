import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { builtinFilePath } from '@galbe/assets';
import {
  collectAssetUris,
  collectProjectAssetIds,
  isAnimated,
  parseAssetUri,
  unpackGalbe,
} from '@galbe/core';
import { describe, expect, it } from 'vitest';
import { buildTemplate, packTemplate, type TemplateIndex, templateEntry } from '../src/catalog.ts';
import { TEMPLATE_CATEGORIES, TEMPLATES } from '../src/definitions.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const index = JSON.parse(fs.readFileSync(path.join(root, 'index.json'), 'utf8')) as TemplateIndex;

describe('templates', () => {
  it('ships twelve original templates with unique ids', () => {
    expect(TEMPLATES).toHaveLength(12);
    expect(new Set(TEMPLATES.map((template) => template.id)).size).toBe(12);
    for (const template of TEMPLATES) {
      expect(template.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(TEMPLATE_CATEGORIES).toContain(template.category);
    }
  });

  it('builds the same document every time (seeded ids, fixed dates)', () => {
    for (const template of TEMPLATES)
      expect(JSON.stringify(buildTemplate(template))).toBe(JSON.stringify(buildTemplate(template)));
    // Seeding does not leak: ids are random again afterwards.
    expect(crypto.getRandomValues(new Uint8Array(8))).not.toEqual(
      crypto.getRandomValues(new Uint8Array(8)),
    );
  });

  it('only uses builtin assets that exist', () => {
    for (const template of TEMPLATES) {
      const doc = buildTemplate(template);
      expect(collectProjectAssetIds(doc).size).toBe(0);
      for (const uri of collectAssetUris(doc)) {
        const parsed = parseAssetUri(uri)!;
        // Procedural LUTs are computed by the engine; everything else is a shipped file.
        if (parsed.id.startsWith('luts/')) continue;
        expect(builtinFilePath(parsed.id), `${template.id}: ${uri}`).toBeDefined();
      }
    }
  });

  it('matches the committed .galbe files and gallery index (run `pnpm generate`)', async () => {
    expect(index.templates.map((entry) => entry.id)).toEqual(TEMPLATES.map((t) => t.id));
    for (const template of TEMPLATES) {
      const doc = buildTemplate(template);
      expect(index.templates.find((entry) => entry.id === template.id)).toEqual(
        templateEntry(template, doc),
      );
      const file = new Uint8Array(fs.readFileSync(path.join(root, `${template.id}.galbe`)));
      expect(file, `${template.id}.galbe is stale`).toEqual(await packTemplate(doc));
      const { document, warnings } = await unpackGalbe(file);
      expect(warnings).toEqual([]);
      expect(document.name).toBe(template.name);
    }
  });

  it('has a preview image for every template', () => {
    for (const entry of index.templates) {
      const preview = path.join(root, entry.preview);
      expect(fs.existsSync(preview), entry.preview).toBe(true);
      expect(fs.statSync(preview).size).toBeLessThan(120_000);
    }
  });

  it('covers stills and motion, every category and every frame format', () => {
    const docs = TEMPLATES.map(buildTemplate);
    expect(docs.filter((doc) => isAnimated(doc)).length).toBeGreaterThanOrEqual(6);
    expect(docs.filter((doc) => !isAnimated(doc)).length).toBeGreaterThanOrEqual(2);
    expect(new Set(TEMPLATES.map((t) => t.category))).toEqual(new Set(TEMPLATE_CATEGORIES));
    expect(new Set(docs.map((doc) => doc.frame.preset))).toEqual(
      new Set(['1:1', '4:5', '9:16', '16:9', 'a4']),
    );
  });
});
