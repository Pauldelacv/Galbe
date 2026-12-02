/**
 * Bundle entry: importing this module defines `<galbe-scene>`.
 *
 * ```html
 * <script type="module" src="galbe-player.js"></script>
 * <galbe-scene src="scene.galbe" interaction="orbit" autoplay></galbe-scene>
 * ```
 */
import { defineGalbeScene } from './GalbeSceneElement.ts';

export * from './index.ts';

defineGalbeScene();
