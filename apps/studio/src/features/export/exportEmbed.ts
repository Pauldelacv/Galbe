import { builtinFilePath } from '@galbe/assets';
import {
  type AssetUri,
  fileTypeFromName,
  type GalbeDocument,
  inlineBuiltins,
  packGalbe,
  parseAssetUri,
} from '@galbe/core';
import { strToU8, zipSync } from 'fflate';
import { assetSource } from '../../engine/studioEngine.ts';
import { type EmbedAttributes, embedPage, embedReadme, embedSnippet } from '../../lib/embedHtml.ts';
import { downloadBlob, slugify } from '../../lib/files.ts';
import { getAssetBytes } from '../../persistence/assetStore.ts';
import { renderThumbnail } from '../../persistence/thumbnail.ts';

/** The player bundle the studio ships (see the `galbe-player-bundle` Vite plugin). */
export const PLAYER_URL = new URL('player/galbe-player.js', document.baseURI).href;

let playerSource: Promise<string> | null = null;

export function fetchPlayerSource(): Promise<string> {
  playerSource ??= fetch(PLAYER_URL).then(async (response) => {
    if (!response.ok) throw new Error('The embed player is not available in this build.');
    return response.text();
  });
  playerSource.catch(() => {
    playerSource = null;
  });
  return playerSource;
}

async function loadBuiltin(uri: AssetUri) {
  const id = parseAssetUri(uri)?.id ?? '';
  const file = builtinFilePath(id) ?? id;
  const type = fileTypeFromName(file);
  return {
    bytes: new Uint8Array(await assetSource.fetchBytes(uri)),
    name: file.split('/').pop() ?? file,
    mime: type?.mime ?? 'application/octet-stream',
    kind: type?.kind ?? 'other',
  };
}

/**
 * The document as a self-contained `.galbe` for embeds: builtin fonts, HDRI and matcaps
 * travel inside it, with the thumbnail as the poster shown while it loads.
 */
export async function packEmbedScene(
  doc: GalbeDocument,
  { poster = true }: { poster?: boolean } = {},
): Promise<Uint8Array> {
  const { document, assets } = await inlineBuiltins(doc, loadBuiltin);
  const thumbnail = poster ? await renderThumbnail(720, 'png') : undefined;
  return packGalbe({
    document,
    getAsset: async (id) => assets.get(id)?.bytes ?? (await getAssetBytes(id)),
    ...(thumbnail ? { thumbnail: new Uint8Array(await thumbnail.arrayBuffer()) } : {}),
  });
}

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Page colour around the scene: the document's colour, else a neutral backdrop. */
function pageBackground(doc: GalbeDocument, attributes: EmbedAttributes): string {
  if (attributes.transparent) return '#f2f2f2';
  if (doc.background.type === 'color') return doc.background.color;
  if (doc.background.type === 'gradient')
    return doc.background.kind === 'mesh'
      ? (doc.background.points[0]?.color ?? '#111114')
      : (doc.background.stops.at(-1)?.color ?? '#111114');
  return '#111114';
}

export interface EmbedResult {
  blob: Blob;
  filename: string;
  /** Size of the scene file in bytes. */
  sceneBytes: number;
}

/** One HTML file with the player and the scene inside: opens anywhere, even offline. */
export async function buildStandaloneEmbed(
  doc: GalbeDocument,
  attributes: EmbedAttributes,
): Promise<EmbedResult> {
  const [source, scene] = await Promise.all([
    fetchPlayerSource(),
    packEmbedScene(doc, { poster: !attributes.transparent }),
  ]);
  const html = embedPage({
    title: doc.name,
    attributes,
    aspect: doc.frame.width / doc.frame.height,
    background: pageBackground(doc, attributes),
    player: { source },
    scene: `data:application/vnd.galbe+zip;base64,${base64(scene)}`,
  });
  return {
    blob: new Blob([html], { type: 'text/html' }),
    filename: `${slugify(doc.name)}.html`,
    sceneBytes: scene.byteLength,
  };
}

/** index.html + galbe-player.js + scene.galbe (+ README), to host on any server. */
export async function buildEmbedZip(
  doc: GalbeDocument,
  attributes: EmbedAttributes,
): Promise<EmbedResult> {
  const [source, scene] = await Promise.all([
    fetchPlayerSource(),
    packEmbedScene(doc, { poster: !attributes.transparent }),
  ]);
  const html = embedPage({
    title: doc.name,
    attributes,
    aspect: doc.frame.width / doc.frame.height,
    background: pageBackground(doc, attributes),
    player: { src: 'galbe-player.js' },
    scene: 'scene.galbe',
  });
  const zip = zipSync(
    {
      'index.html': strToU8(html),
      'galbe-player.js': strToU8(source),
      'scene.galbe': [scene, { level: 0 }],
      'README.txt': strToU8(embedReadme(doc.name, attributes)),
    },
    { level: 6 },
  );
  return {
    blob: new Blob([zip as Uint8Array<ArrayBuffer>], { type: 'application/zip' }),
    filename: `${slugify(doc.name)}-embed.zip`,
    sceneBytes: scene.byteLength,
  };
}

export async function exportEmbed(
  doc: GalbeDocument,
  attributes: EmbedAttributes,
  mode: 'html' | 'zip',
): Promise<EmbedResult> {
  const result =
    mode === 'html'
      ? await buildStandaloneEmbed(doc, attributes)
      : await buildEmbedZip(doc, attributes);
  downloadBlob(result.blob, result.filename);
  return result;
}

/** Opens the single-file embed in a new tab. */
export async function previewEmbed(doc: GalbeDocument, attributes: EmbedAttributes): Promise<void> {
  const tab = window.open('', '_blank');
  const { blob } = await buildStandaloneEmbed(doc, attributes);
  const url = URL.createObjectURL(blob);
  if (tab) tab.location.href = url;
  else window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export { embedSnippet };
