import type { AnimationClip, Object3D } from 'three';
import { MODEL_MIME, type Model3DFormat } from './bake.ts';

export interface Encode3DOptions {
  format: Model3DFormat;
  animations?: AnimationClip[];
  /** Largest texture side written to the file. */
  maxTextureSize?: number;
}

/**
 * Writes a placed scene as GLB (glTF 2.0 binary, PBR extensions included) or USDZ (USD
 * preview surfaces, ready for AR Quick Look). The exporters are loaded on demand.
 */
export async function encode3D(
  scene: Object3D,
  { format, animations = [], maxTextureSize = format === 'usdz' ? 2048 : 4096 }: Encode3DOptions,
): Promise<Blob> {
  scene.updateMatrixWorld(true);
  if (format === 'glb') {
    const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
    const result = await new GLTFExporter().parseAsync(scene, {
      binary: true,
      onlyVisible: true,
      // Animated nodes must be written as translation / rotation / scale (glTF rule).
      trs: animations.length > 0,
      animations,
      maxTextureSize,
    });
    if (!(result instanceof ArrayBuffer)) throw new Error('The GLB exporter returned JSON.');
    return new Blob([result], { type: MODEL_MIME.glb });
  }
  const { USDZExporter } = await import('three/examples/jsm/exporters/USDZExporter.js');
  const result = await new USDZExporter().parseAsync(scene, {
    quickLookCompatible: true,
    maxTextureSize,
    animations,
    ar: { anchoring: { type: 'plane' }, planeAnchoring: { alignment: 'horizontal' } },
  });
  return new Blob([result], { type: MODEL_MIME.usdz });
}
