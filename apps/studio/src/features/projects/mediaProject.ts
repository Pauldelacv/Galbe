import { createMediaDocument, projectAssetUri } from '@galbe/core';
import { pickFiles } from '../../lib/files.ts';
import { putAsset } from '../../persistence/assetStore.ts';
import { openDocument } from '../../persistence/session.ts';
import { notify } from '../../state/toastStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import { IMAGE_ACCEPT, VIDEO_ACCEPT } from '../cover/media.ts';

const isVideo = (file: File) =>
  file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name);

async function imageSize(file: File): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const size = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return size;
}

/** Size and length of a clip. Recorded WebM files often report no duration until sought. */
async function videoInfo(file: File): Promise<{ width: number; height: number; duration: number }> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error(`${file.name}: this video cannot be read here.`));
      video.src = url;
    });
    if (!Number.isFinite(video.duration)) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 3000);
        video.ondurationchange = () => {
          if (!Number.isFinite(video.duration)) return;
          clearTimeout(timer);
          resolve();
        };
        video.currentTime = 1e7;
      });
    }
    return { width: video.videoWidth, height: video.videoHeight, duration: video.duration };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

/**
 * Starts a project from an image or a video alone: the frame takes its size, the timeline
 * its length, and the Effects tab opens. Exports then come out at the source's size.
 */
export async function newProjectFromMedia(file: File): Promise<void> {
  const kind = isVideo(file) ? 'video' : 'image';
  const info = kind === 'video' ? await videoInfo(file) : await imageSize(file);
  const entry = await putAsset(await file.arrayBuffer(), {
    name: file.name,
    kind,
    ...(file.type ? { mime: file.type } : {}),
    meta: { source: 'upload' },
  });
  const doc = createMediaDocument({
    name: file.name.replace(/\.[^.]+$/, '') || 'Untitled',
    kind,
    uri: projectAssetUri(entry.id),
    ...info,
  });
  doc.assets[entry.id] = entry;
  await openDocument(doc, { save: true });
  useUiStore.setState({ inspectorTab: 'effects', expandedEffect: null });
  notify(
    `${file.name}: ${doc.frame.width} × ${doc.frame.height}${
      kind === 'video' ? `, ${doc.animation.duration.toFixed(1)} s` : ''
    }. Add effects, then export.`,
    'success',
  );
}

export async function pickMediaProject(): Promise<boolean> {
  const [file] = await pickFiles(`${IMAGE_ACCEPT},${VIDEO_ACCEPT}`);
  if (!file) return false;
  try {
    await newProjectFromMedia(file);
    return true;
  } catch (error) {
    notify(error instanceof Error ? error.message : 'Could not open this file.', 'error');
    return false;
  }
}
