import { hashBytes, parseAssetUri } from './assets.ts';
import type { AssetBytes } from './galbe-file.ts';
import { loadDocument } from './migrations.ts';
import type { AssetUri } from './schema/common.ts';
import type { AssetEntry, AssetKind, GalbeDocument } from './schema/document.ts';

/** Replaces every asset URI found in a JSON-like value (returns a new value). */
export function mapAssetUris<T>(value: T, map: (uri: AssetUri) => AssetUri): T {
  const walk = (current: unknown): unknown => {
    if (typeof current === 'string') {
      return parseAssetUri(current) ? map(current) : current;
    }
    if (Array.isArray(current)) return current.map(walk);
    if (current !== null && typeof current === 'object')
      return Object.fromEntries(Object.entries(current).map(([key, item]) => [key, walk(item)]));
    return current;
  };
  return walk(value) as T;
}

/** Builtin URIs referenced by a value (fonts, HDRIs, matcaps). */
export function collectBuiltinUris(value: unknown): AssetUri[] {
  const uris = new Set<AssetUri>();
  mapAssetUris(value, (uri) => {
    if (parseAssetUri(uri)?.scheme === 'builtin') uris.add(uri);
    return uri;
  });
  return [...uris];
}

export interface BuiltinFile {
  bytes: Uint8Array;
  name: string;
  mime: string;
  kind: AssetKind;
}

export interface SelfContained {
  document: GalbeDocument;
  /** Bytes of the builtins that became project assets. */
  assets: Map<string, AssetBytes>;
}

/**
 * Turns every builtin reference into a project asset carried by the file, so the scene
 * renders anywhere (an embed on another site) without Galbe's builtin files. Only the
 * bundled 1K HDRIs exist as files, so the environment resolution falls back to `1k`.
 */
export async function inlineBuiltins(
  doc: GalbeDocument,
  load: (uri: AssetUri) => Promise<BuiltinFile>,
): Promise<SelfContained> {
  const builtins = collectBuiltinUris(doc);
  const replacements = new Map<AssetUri, AssetUri>();
  const entries: Record<string, AssetEntry> = {};
  const assets = new Map<string, AssetBytes>();
  for (const uri of builtins) {
    const file = await load(uri);
    const id = await hashBytes(file.bytes);
    replacements.set(uri, `asset:${id}`);
    assets.set(id, { bytes: file.bytes, mime: file.mime });
    entries[id] = {
      id,
      kind: file.kind,
      name: file.name,
      mime: file.mime,
      size: file.bytes.byteLength,
      // The builtin id without its scheme, so the provenance is not read as a reference.
      meta: { source: 'builtin', builtin: uri.slice('builtin:'.length) },
    };
  }
  const mapped = mapAssetUris(doc, (uri) => replacements.get(uri) ?? uri);
  const document = loadDocument({
    ...mapped,
    environment: { ...mapped.environment, resolution: '1k' },
    assets: { ...doc.assets, ...entries },
  });
  return { document, assets };
}
