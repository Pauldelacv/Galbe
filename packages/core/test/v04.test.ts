import { describe, expect, it } from 'vitest';
import {
  collectBuiltinUris,
  collectProjectAssetIds,
  createOverlay,
  createStarterDocument,
  inlineBuiltins,
  mapAssetUris,
  packGalbe,
  unpackGalbe,
} from '../src/index.ts';

describe('self-contained documents (embeds)', () => {
  it('lists and maps builtin URIs anywhere in a document', () => {
    const doc = createStarterDocument();
    doc.overlays.push(createOverlay());
    const uris = collectBuiltinUris(doc);
    expect(uris).toContain('builtin:hdri/studio-small-09');
    expect(uris).toContain('builtin:fonts/inter/latin-900-normal');
    expect(new Set(uris).size).toBe(uris.length);
    const mapped = mapAssetUris(doc, (uri) =>
      uri.startsWith('builtin:hdri') ? `asset:${'0'.repeat(32)}` : uri,
    );
    expect(mapped.environment.hdri).toBe(`asset:${'0'.repeat(32)}`);
    expect(doc.environment.hdri).toBe('builtin:hdri/studio-small-09');
    expect(mapped.nodes[0]).not.toBe(doc.nodes[0]);
  });

  it('inlines builtins as project assets and packs them in the file', async () => {
    const doc = createStarterDocument();
    doc.environment.resolution = '4k';
    const loaded: string[] = [];
    const { document, assets } = await inlineBuiltins(doc, async (uri) => {
      loaded.push(uri);
      return {
        bytes: new TextEncoder().encode(uri),
        name: uri.split('/').pop()!,
        mime: uri.includes('hdri') ? 'image/vnd.radiance' : 'font/ttf',
        kind: uri.includes('hdri') ? 'hdri' : 'font',
      };
    });
    expect(collectBuiltinUris(document)).toEqual([]);
    expect(document.environment.resolution).toBe('1k');
    expect(assets.size).toBe(loaded.length);
    expect([...collectProjectAssetIds(document)].sort()).toEqual([...assets.keys()].sort());
    const hdri = document.environment.hdri!.slice('asset:'.length);
    expect(document.assets[hdri]?.kind).toBe('hdri');
    expect(document.assets[hdri]?.meta.builtin).toBe('hdri/studio-small-09');
    const bytes = await packGalbe({ document, getAsset: (id) => assets.get(id)?.bytes });
    const unpacked = await unpackGalbe(bytes);
    expect(unpacked.assets.size).toBe(assets.size);
    expect(unpacked.warnings).toEqual([]);
  });
});
