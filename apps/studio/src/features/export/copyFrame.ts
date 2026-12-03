import { MAX_EXPORT_SIDE } from '@galbe/core';
import { scaledSize } from '@galbe/exporters';
import { refreshViewport } from '../../engine/frame.ts';
import { requestRender, viewport } from '../../engine/studioEngine.ts';
import { useDocumentStore } from '../../state/documentStore.ts';
import { usePlaybackStore } from '../../state/playbackStore.ts';
import { notify } from '../../state/toastStore.ts';
import { encode } from './exportImage.ts';
import { renderFrame } from './frameRenderer.ts';

/** Renders the frame at the playhead at the document's size, as a PNG. */
export async function renderFramePng(): Promise<Blob> {
  const doc = useDocumentStore.getState().doc;
  const size = scaledSize(doc.frame, 1, MAX_EXPORT_SIDE);
  try {
    const canvas = await renderFrame(doc, usePlaybackStore.getState().time, {
      width: size.width,
      height: size.height,
      transparent: doc.background.type === 'transparent',
    });
    return await encode(canvas, 'image/png');
  } finally {
    viewport.post?.resetFeedback();
    refreshViewport();
    requestRender();
  }
}

let copying = false;

/**
 * Copies the frame at the playhead to the clipboard as a PNG (v0.5), at the document's
 * size with effects and overlays — exactly what a PNG export at 1× gives.
 */
export async function copyFrameToClipboard(): Promise<boolean> {
  if (copying) return false;
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    notify('This browser cannot copy images. Use Export → Image instead.', 'error');
    return false;
  }
  copying = true;
  const playback = usePlaybackStore.getState();
  if (playback.playing) playback.pause();
  try {
    // The item takes a promise so the browser keeps the click's permission while rendering.
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': renderFramePng() })]);
    notify('Frame copied as PNG.');
    return true;
  } catch (error) {
    notify(
      error instanceof Error && error.name === 'NotAllowedError'
        ? 'The browser blocked clipboard access. Allow it, or use Export → Image.'
        : `Could not copy the frame: ${error instanceof Error ? error.message : String(error)}`,
      'error',
    );
    return false;
  } finally {
    copying = false;
  }
}
