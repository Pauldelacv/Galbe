import { scaledSize } from '@galbe/exporters';
import { refreshViewport } from '../../engine/frame.ts';
import { requestRender } from '../../engine/studioEngine.ts';
import { useDocumentStore } from '../../state/documentStore.ts';
import { usePlaybackStore } from '../../state/playbackStore.ts';
import { notify } from '../../state/toastStore.ts';
import { encode } from './exportImage.ts';
import { renderFrame } from './frameRenderer.ts';

/** Clipboard images stay reasonable: apps paste huge PNGs slowly, if at all. */
const MAX_CLIPBOARD_SIDE = 4096;

export const canCopyImages = (): boolean =>
  typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function';

/**
 * Copies the frame at the playhead to the clipboard as a PNG, at the frame's size (as an
 * export would render it: effects, overlays, transparency).
 */
export async function copyFrameToClipboard(): Promise<boolean> {
  if (!canCopyImages()) {
    notify('This browser cannot copy images. Export a PNG instead.', 'error');
    return false;
  }
  const doc = useDocumentStore.getState().doc;
  const playback = usePlaybackStore.getState();
  if (playback.playing) playback.pause();
  const size = scaledSize(doc.frame, 1, MAX_CLIPBOARD_SIDE);
  // The item takes a promise, so the write starts within the user's gesture (Safari).
  const png = (async () => {
    const canvas = await renderFrame(doc, usePlaybackStore.getState().time, {
      width: size.width,
      height: size.height,
      transparent: doc.background.type === 'transparent',
      fill: null,
    });
    return encode(canvas, 'image/png');
  })();
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    notify(`Frame copied as PNG (${size.width} × ${size.height})`, 'success');
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    notify(`Could not copy the frame${message ? `: ${message}` : '.'}`, 'error');
    return false;
  } finally {
    await png.catch(() => {});
    refreshViewport();
    requestRender();
  }
}
