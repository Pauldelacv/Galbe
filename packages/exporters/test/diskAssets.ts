import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { builtinFilePath } from '@galbe/assets';
import { type AssetUri, parseAssetUri } from '@galbe/core';
import type { AssetSource } from '@galbe/engine';

const filesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../assets/files');

function resolvePath(uri: AssetUri): string {
  const parsed = parseAssetUri(uri);
  const file = parsed?.scheme === 'builtin' ? builtinFilePath(parsed.id) : undefined;
  if (!file) throw new Error(`not on disk: ${uri}`);
  return path.join(filesDir, file);
}

/** Builtin assets read from `packages/assets/files` (tests only). */
export const diskAssetSource: AssetSource = {
  async resolveUrl(uri) {
    return `file://${resolvePath(uri)}`;
  },
  async fetchBytes(uri) {
    const buffer = fs.readFileSync(resolvePath(uri));
    return buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength,
    ) as ArrayBuffer;
  },
};
