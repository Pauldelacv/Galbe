import { builtinFilePath } from '@galbe/assets';
import { type AssetBytes, type AssetUri, parseAssetUri } from '@galbe/core';
import { AssetNotFoundError, type AssetSource } from '@galbe/engine';

export interface MemoryAssetSource extends AssetSource {
  dispose(): void;
}

/**
 * Assets of an unpacked `.galbe`: project assets come from memory (object URLs created on
 * first use), builtins from `builtinBaseUrl` — unless the embed export inlined them.
 */
export function createMemoryAssetSource(
  assets: ReadonlyMap<string, AssetBytes>,
  builtinBaseUrl: string,
): MemoryAssetSource {
  const urls = new Map<string, string>();
  const resolveUrl = async (uri: AssetUri): Promise<string> => {
    const parsed = parseAssetUri(uri);
    if (!parsed) throw new AssetNotFoundError(uri);
    if (parsed.scheme === 'builtin') {
      const file = builtinFilePath(parsed.id);
      if (!file) throw new AssetNotFoundError(uri);
      return new URL(file, builtinBaseUrl).href;
    }
    let url = urls.get(parsed.id);
    if (!url) {
      const asset = assets.get(parsed.id);
      if (!asset) throw new AssetNotFoundError(uri);
      url = URL.createObjectURL(
        new Blob([asset.bytes as Uint8Array<ArrayBuffer>], { type: asset.mime }),
      );
      urls.set(parsed.id, url);
    }
    return url;
  };
  return {
    resolveUrl,
    async fetchBytes(uri) {
      const parsed = parseAssetUri(uri);
      const local = parsed?.scheme === 'asset' ? assets.get(parsed.id) : undefined;
      if (local)
        return local.bytes.buffer.slice(
          local.bytes.byteOffset,
          local.bytes.byteOffset + local.bytes.byteLength,
        ) as ArrayBuffer;
      const response = await fetch(await resolveUrl(uri));
      if (!response.ok) throw new AssetNotFoundError(uri);
      return response.arrayBuffer();
    },
    dispose() {
      for (const url of urls.values()) URL.revokeObjectURL(url);
      urls.clear();
    },
  };
}

export type SceneSource = string | URL | ArrayBuffer | Uint8Array | Blob;

/** Reads a `.galbe` from a URL (data: URLs included), a Blob or bytes. */
export async function readSceneBytes(
  source: SceneSource,
  { signal, base }: { signal?: AbortSignal; base?: string } = {},
): Promise<Uint8Array> {
  if (source instanceof Uint8Array) return source;
  if (source instanceof ArrayBuffer) return new Uint8Array(source);
  if (typeof Blob !== 'undefined' && source instanceof Blob)
    return new Uint8Array(await source.arrayBuffer());
  const url = new URL(String(source), base);
  const response = await fetch(url, signal ? { signal } : {});
  if (!response.ok) throw new Error(`Could not load ${url.href} (${response.status}).`);
  return new Uint8Array(await response.arrayBuffer());
}
