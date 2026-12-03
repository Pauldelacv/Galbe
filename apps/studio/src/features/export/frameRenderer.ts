import { type GalbeDocument, MAX_EXPORT_SIDE } from '@galbe/core';
import { applyCameraSpec } from '@galbe/engine';
import {
  type ComposeCanvas,
  type ComposeContext,
  composeImage,
  createThreeTileRenderer,
  drawOverlays,
  gpuTileLimit,
  type OverlayContext,
} from '@galbe/exporters';
import type { PerspectiveCamera } from 'three';
import { drawWithEffects, hideEditorHelpers } from '../../engine/cleanRender.ts';
import { showFrame } from '../../engine/frame.ts';
import { controller, viewport } from '../../engine/studioEngine.ts';
import { overlayFontFamily, overlayFontsReady } from '../cover/overlayFonts.ts';

export interface FrameRenderOptions {
  width: number;
  height: number;
  /** No background at all (alpha), whatever the document's background is. */
  transparent: boolean;
  /** Opaque fill under the render (JPEG). */
  fill?: string | null;
  canvas?: ComposeCanvas;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
  /**
   * Trails (frame feedback): `settle` (default) replays the frames before `time` so a
   * still shows the trail it has during playback; `step` continues from the previous
   * call, one frame later (video frames in order).
   */
  feedback?: 'settle' | 'step';
}

/** The viewport handles, or an error when the viewport is not mounted. */
export function viewportHandles() {
  const { gl, scene, camera } = viewport;
  if (!gl || !scene || !camera) throw new Error('The viewport is not ready yet.');
  return { gl, scene, camera: camera as PerspectiveCamera };
}

/**
 * Renders one frame of the document at `time`: scene (tiled beyond GPU limits), effects and
 * overlays, composed into a canvas. Helpers are hidden during the render. Everything is a
 * function of (document, time), so video frames are exact and reproducible.
 */
export async function renderFrame(
  doc: GalbeDocument,
  time: number,
  options: FrameRenderOptions,
): Promise<ComposeCanvas> {
  const { gl, scene, camera } = viewportHandles();
  const post = viewport.post;
  let evaluated = showFrame(doc, time);
  await controller.whenReady();
  // Loads can change the scene (fonts, textures): show the frame again once settled.
  evaluated = showFrame(doc, time);
  await overlayFontsReady(evaluated.doc.overlays.filter((o) => o.visible).map((o) => o.font));
  applyCameraSpec(camera, evaluated.doc.camera);
  controller.prepareFrame(gl);

  const background = scene.background;
  const layerVisible = controller.background.mesh.visible;
  const restoreHelpers = hideEditorHelpers(scene);
  // Effects that read the whole frame (lens, kaleidoscope, trails…) render in one tile.
  const global = !!post?.active && post.global;
  const feedback = !!post?.active && post.hasFeedback;
  const fps = doc.animation.fps;
  const support = post?.active ? post.support : 0;
  /** Replays the frames before `time` so the trail matches playback (images, video start). */
  const settle: NonNullable<Parameters<typeof createThreeTileRenderer>[0]['draw']> = (
    renderer,
    drawScene,
    drawCamera,
    view,
  ) => {
    if (!post) return;
    post.resetFeedback();
    const { duration, loop } = doc.animation;
    const frames = Math.min(Math.ceil(post.feedbackSettle * fps), 600);
    for (let k = frames; k >= 1; k--) {
      let t = time - k / fps;
      if (t < 0) {
        if (!loop) continue;
        t = ((t % duration) + duration) % duration;
      }
      const shown = showFrame(doc, t);
      applyCameraSpec(camera, shown.doc.camera);
      controller.prepareFrame(renderer);
      drawWithEffects(renderer, drawScene, drawCamera, view);
      post.stepFeedback(1 / fps);
    }
    evaluated = showFrame(doc, time);
    applyCameraSpec(camera, evaluated.doc.camera);
    controller.prepareFrame(renderer);
  };
  try {
    const { canvas } = await composeImage({
      width: options.width,
      height: options.height,
      fill: options.fill ?? null,
      maxTileSize: gpuTileLimit(gl.getContext(), global ? MAX_EXPORT_SIDE : undefined),
      // Screen-space effects read neighbouring pixels: pad tiles by their reach.
      padding: global ? 0 : Math.max(48, Math.ceil(support * (options.width / doc.frame.width))),
      ...(options.canvas ? { canvas: options.canvas } : {}),
      renderTile: createThreeTileRenderer({
        renderer: gl,
        scene,
        camera,
        beforeRender: () => {
          if (options.transparent) {
            scene.background = null;
            controller.background.mesh.visible = false;
          }
        },
        draw: (renderer, drawScene, drawCamera, view) => {
          if (feedback) {
            if (options.feedback === 'step') post!.stepFeedback(1 / fps);
            else settle(renderer, drawScene, drawCamera, view);
          }
          drawWithEffects(renderer, drawScene, drawCamera, view);
        },
      }),
      afterCompose: (context: ComposeContext, size) =>
        drawOverlays(
          context as unknown as OverlayContext,
          evaluated.doc.overlays,
          size,
          overlayFontFamily,
        ),
      ...(options.onProgress ? { onProgress: options.onProgress } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });
    return canvas;
  } finally {
    restoreHelpers();
    scene.background = background;
    controller.background.mesh.visible = layerVisible;
  }
}
