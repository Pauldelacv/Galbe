/**
 * Writes every template as `templates/<id>.galbe` and the gallery index
 * (`templates/index.json`). Run with `pnpm --filter @galbe/templates generate`, then
 * `pnpm --filter @galbe/templates previews` to render the gallery images.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTemplate, packTemplate, type TemplateIndex, templateEntry } from './catalog.ts';
import { TEMPLATES } from './definitions.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const index: TemplateIndex = { version: 1, templates: [] };
for (const definition of TEMPLATES) {
  const doc = buildTemplate(definition);
  fs.writeFileSync(path.join(root, `${definition.id}.galbe`), await packTemplate(doc));
  index.templates.push(templateEntry(definition, doc));
  console.log(`✓ ${definition.id}`);
}
fs.writeFileSync(path.join(root, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
console.log(`${index.templates.length} templates written.`);
