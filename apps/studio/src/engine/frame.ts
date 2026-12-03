import type { EffectPlacement, EvaluatedScene, GalbeDocument } from '@galbe/core';
import { applyCameraSpec, applyRenderSettings, prerollSceneTime } from '@galbe/engine';
import type { PerspectiveCamera } from 'three';
import { controller, viewport } from './studioEngine.ts';

/** Live placements of pointer / drag effects (Interact mode); empty for exports. */
let livePlacements: ReadonlyMap<string, EffectPlacement> | undefined;
export const setLivePlacements = (placements: ReadonlyMap<string, EffectPlacement> | undefined) => {
  livePlacements = placements;
};

/**
 * Shows `doc` at timeline time `t` in the viewport renderer: evaluates and syncs the
 * scene, then the render settings and effect stack of that frame. Used by the viewport,
 * and by exports for every frame (deterministic stepping). `effectTime` is the time the
 * effects see (a pre-roll frame before the start of the timeline has a negative one).
 */
export function showFrame(
  doc: GalbeDocument,
  time: number,
  options: { effectTime?: number; live?: boolean } = {},
): EvaluatedScene {
  const evaluated = controller.syncAt(doc, time);
  const shown = evaluated.doc;
  if (viewport.gl) applyRenderSettings(viewport.gl, shown.render);
  const [px, py, pz] = shown.camera.position;
  const [tx, ty, tz] = shown.camera.target;
  const { duration, fps, loop } = shown.animation;
  viewport.post?.sync(shown.effects, {
    frameHeight: shown.frame.height,
    frame: shown.frame,
    render: shown.render,
    time: options.effectTime ?? time,
    ...(options.live && livePlacements ? { placements: livePlacements } : {}),
    context: {
      focusDistance: Math.hypot(px - tx, py - ty, pz - tz),
      lut: (uri) => controller.luts.get(uri),
      animation: { duration, fps, loop },
    },
  });
  return evaluated;
}

/**
 * Renders the frames a temporal effect (trail) needs before `time` — nothing when the
 * history already leads up to it. `draw` renders one frame for the current view (tile).
 * The scene is left at `time` (synced again), so the caller can draw the frame itself.
 */
export function renderPreroll(
  doc: GalbeDocument,
  time: number,
  draw: () => void,
  view?: { fullWidth: number; fullHeight: number; offsetX: number; offsetY: number },
  options: { live?: boolean } = {},
): void {
  const post = viewport.post;
  if (!post?.active) return;
  const times = post.prerollTimes(time, view);
  if (!times.length) return;
  const camera = viewport.camera as PerspectiveCamera | null;
  for (const virtual of times) {
    const evaluated = showFrame(doc, prerollSceneTime(virtual, doc.animation), {
      effectTime: virtual,
      ...options,
    });
    if (camera) applyCameraSpec(camera, evaluated.doc.camera);
    draw();
  }
  const evaluated = showFrame(doc, time, options);
  if (camera) applyCameraSpec(camera, evaluated.doc.camera);
}

let refresh: () => void = () => {};
/** Re-shows the document at the playhead (after an export moved the scene). */
export const refreshViewport = (): void => refresh();
export const setViewportRefresh = (fn: () => void): void => {
  refresh = fn;
};
