import type { GalbeDocument } from '@galbe/core';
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
import { renderPreroll, showFrame } from '../../engine/frame.ts';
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
  const maxTileSize = gpuTileLimit(gl.getContext());
  // Screen-space effects read neighbouring pixels: pad tiles by their reach. Effects that
  // can read anywhere (mirror, kaleidoscope…) need the frame in one tile, which every GPU
  // gives up to its limit (16K on most desktops); beyond it the padding is capped.
  const reach = viewport.post?.active ? viewport.post.support : 0;
  const padding = Math.min(
    Math.max(48, Math.ceil(reach * (options.width / doc.frame.width))),
    Math.floor(maxTileSize / 4),
  );
  const hideBackground = () => {
    if (options.transparent) {
      scene.background = null;
      controller.background.mesh.visible = false;
    }
  };
  try {
    const { canvas } = await composeImage({
      width: options.width,
      height: options.height,
      fill: options.fill ?? null,
      maxTileSize,
      padding,
      ...(options.canvas ? { canvas: options.canvas } : {}),
      renderTile: createThreeTileRenderer({
        renderer: gl,
        scene,
        camera,
        beforeRender: hideBackground,
        draw: (renderer, drawScene, drawCamera, view) => {
          // Temporal effects (trail): render the frames before this one for this tile.
          const postView = {
            fullWidth: view.full.width,
            fullHeight: view.full.height,
            offsetX: view.tile.renderX,
            offsetY: view.tile.renderY,
          };
          renderPreroll(
            doc,
            time,
            () => {
              hideBackground();
              controller.prepareFrame(renderer);
              viewport.post?.render(drawScene, drawCamera, postView);
            },
            postView,
          );
          hideBackground();
          controller.prepareFrame(renderer);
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
