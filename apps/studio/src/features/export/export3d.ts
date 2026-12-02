import { isAnimated } from '@galbe/core';
import {
  bakeScene,
  encode3D,
  exportCamera,
  MODEL_MIME,
  type Model3DFormat,
  placeForExport,
  sampleNodeAnimation,
} from '@galbe/exporters';
import { refreshViewport, showFrame } from '../../engine/frame.ts';
import { controller, requestRender } from '../../engine/studioEngine.ts';
import { downloadBlob, slugify } from '../../lib/files.ts';
import { useDocumentStore } from '../../state/documentStore.ts';
import { usePlaybackStore } from '../../state/playbackStore.ts';

export interface Export3DOptions {
  format: Model3DFormat;
  /** Longest side in metres; null keeps scene units as metres. */
  fitSize: number | null;
  /** Centre the content and stand it on y = 0. */
  ground: boolean;
  /** Layer transforms from the timeline become a glTF / USD animation. */
  animation: boolean;
  /** GLB only: a camera with the document's framing. */
  camera: boolean;
}

export interface Exported3D {
  blob: Blob;
  filename: string;
  warnings: string[];
  /** Size of the content in metres. */
  size: [number, number, number];
}

/**
 * Exports the visible layers as GLB or USDZ. Still: the scene as shown at the playhead
 * (letters included). Animated: the rest pose plus the timeline's layer transforms.
 */
export async function export3D(options: Export3DOptions): Promise<Exported3D> {
  const doc = useDocumentStore.getState().doc;
  const playback = usePlaybackStore.getState();
  if (playback.playing) playback.pause();
  const animate = options.animation && isAnimated(doc);
  const shown = animate
    ? { ...doc, animation: { ...doc.animation, tracks: [], motions: [] } }
    : doc;
  const time = animate ? 0 : usePlaybackStore.getState().time;
  try {
    showFrame(shown, time);
    await controller.whenReady();
    showFrame(shown, time);
    const baked = bakeScene(controller.content, { format: options.format });
    if (!baked.nodes.size) throw new Error('There is nothing visible to export.');
    const warnings = [...baked.warnings];
    const animations = [];
    if (animate) {
      const { clip, skipped } = sampleNodeAnimation(doc, baked.nodes);
      if (clip) animations.push(clip);
      if (skipped.length) warnings.push(`Not animated in 3D files: ${skipped.join(', ')}.`);
    }
    if (options.camera && options.format === 'glb')
      baked.root.add(exportCamera({ ...doc.camera, aspect: doc.frame.width / doc.frame.height }));
    const placed = placeForExport(baked.root, { fitSize: options.fitSize, ground: options.ground });
    const blob = await encode3D(placed.scene, { format: options.format, animations });
    const filename = `${slugify(doc.name)}.${options.format}`;
    downloadBlob(new Blob([blob], { type: MODEL_MIME[options.format] }), filename);
    return { blob, filename, warnings, size: placed.size };
  } finally {
    refreshViewport();
    requestRender();
  }
}
