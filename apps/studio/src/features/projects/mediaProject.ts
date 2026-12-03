import { createMediaDocument, projectAssetUri } from '@galbe/core';
import { pickFiles } from '../../lib/files.ts';
import { putAsset } from '../../persistence/assetStore.ts';
import { openDocument } from '../../persistence/session.ts';
import { notify } from '../../state/toastStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import { IMAGE_ACCEPT, VIDEO_ACCEPT } from '../cover/media.ts';

const VIDEO_NAME = /\.(mp4|webm|mov|m4v)$/i;

interface MediaInfo {
  width: number;
  height: number;
  duration?: number;
}

async function probeImage(file: Blob): Promise<MediaInfo> {
  const bitmap = await createImageBitmap(file);
  try {
    return { width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
}

function probeVideo(file: Blob): Promise<MediaInfo> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  return new Promise<MediaInfo>((resolve, reject) => {
    video.onloadedmetadata = () =>
      resolve({ width: video.videoWidth, height: video.videoHeight, duration: video.duration });
    video.onerror = () => reject(new Error('This video cannot be read by the browser.'));
    video.src = url;
  }).finally(() => {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  });
}

/**
 * Starts a project from an image or a video alone (v0.5): no 3D, the frame at the
 * source's size and, for a video, the timeline at its length. The Effects tab opens on
 * the effect browser.
 */
export async function newMediaProject(file: File): Promise<void> {
  const kind = file.type.startsWith('video/') || VIDEO_NAME.test(file.name) ? 'video' : 'image';
  const info = kind === 'video' ? await probeVideo(file) : await probeImage(file);
  if (!info.width || !info.height) throw new Error('This file has no picture.');
  const entry = await putAsset(await file.arrayBuffer(), {
    name: file.name,
    kind,
    ...(file.type ? { mime: file.type } : {}),
    meta: { source: 'upload' },
  });
  const doc = createMediaDocument({
    kind,
    uri: projectAssetUri(entry.id),
    width: info.width,
    height: info.height,
    ...(info.duration !== undefined ? { duration: info.duration } : {}),
    name: file.name.replace(/\.[^.]+$/, '') || undefined,
  });
  doc.assets[entry.id] = entry;
  await openDocument(doc, { save: true });
  useUiStore.setState({ inspectorTab: 'effects', expandedEffect: null });
}

/** Asks for an image or a video and starts a project from it. */
export async function pickMediaProject(): Promise<boolean> {
  const [file] = await pickFiles(`${IMAGE_ACCEPT},${VIDEO_ACCEPT}`);
  if (!file) return false;
  try {
    await newMediaProject(file);
    return true;
  } catch (error) {
    notify(error instanceof Error ? error.message : 'Could not open this file.', 'error');
    return false;
  }
}
