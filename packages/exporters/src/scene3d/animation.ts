import { evaluateScene, type GalbeDocument, isAnimated } from '@galbe/core';
import {
  AnimationClip,
  Euler,
  type KeyframeTrack,
  type Object3D,
  Quaternion,
  QuaternionKeyframeTrack,
  VectorKeyframeTrack,
} from 'three';

const DEG = Math.PI / 180;
const EPSILON = 1e-6;

export interface NodeAnimationOptions {
  /** Samples per second (defaults to the document's fps, at most 60). */
  fps?: number;
  name?: string;
}

export interface NodeAnimation {
  clip: AnimationClip | null;
  /** Animated things a 3D file cannot carry (per-letter motion, materials, camera…). */
  skipped: string[];
}

/**
 * Samples the timeline's effect on layer transforms (keyframes and spin / float / swing
 * motions, groups included) into a three.js clip whose tracks target the baked objects by
 * uuid. glTF and USDZ both store transform animation; everything else that moves (letters,
 * materials, lights, camera, effects, backgrounds) is listed in `skipped`.
 */
export function sampleNodeAnimation(
  doc: GalbeDocument,
  objects: ReadonlyMap<string, Object3D>,
  { fps, name = 'Timeline' }: NodeAnimationOptions = {},
): NodeAnimation {
  const skipped = new Set<string>();
  if (!isAnimated(doc)) return { clip: null, skipped: [] };
  const rate = Math.max(1, Math.min(60, Math.round(fps ?? doc.animation.fps)));
  const duration = doc.animation.duration;
  const frames = Math.max(1, Math.round(duration * rate));

  for (const track of doc.animation.tracks) {
    if (!track.enabled || track.keyframes.length < 2) continue;
    if (!/^nodes\.[^.]+\.transform\./.test(track.path)) skipped.add(skippedLabel(track.path));
  }
  for (const motion of doc.animation.motions) {
    if (!motion.enabled) continue;
    if (motion.type === 'wave' || motion.type === 'reveal') {
      const node = doc.nodes.find((candidate) => candidate.id === motion.nodeId);
      if (node?.type === 'text' || node?.type === 'shape')
        skipped.add('Per-letter motion (wave, reveal)');
    } else if (motion.type === 'materialTransition') skipped.add('Material transitions');
    else if (!('nodeId' in motion)) skipped.add('Camera moves');
  }
  if (doc.background.type === 'video') skipped.add('Video backgrounds');

  const ids = [...objects.keys()];
  const positions = new Map<string, number[]>(ids.map((id) => [id, []]));
  const rotations = new Map<string, number[]>(ids.map((id) => [id, []]));
  const scales = new Map<string, number[]>(ids.map((id) => [id, []]));
  const times: number[] = [];
  const euler = new Euler();
  const quaternion = new Quaternion();
  const previous = new Map<string, Quaternion>();

  for (let frame = 0; frame <= frames; frame++) {
    const time = Math.min(duration, frame / rate);
    times.push(time);
    const { doc: shown } = evaluateScene(doc, time);
    const byId = new Map(shown.nodes.map((node) => [node.id, node]));
    for (const id of ids) {
      const transform = byId.get(id)?.transform;
      if (!transform) continue;
      positions.get(id)!.push(...transform.position);
      scales.get(id)!.push(...transform.scale);
      euler.set(
        transform.rotation[0] * DEG,
        transform.rotation[1] * DEG,
        transform.rotation[2] * DEG,
        'XYZ',
      );
      quaternion.setFromEuler(euler);
      // Keep successive quaternions in the same hemisphere so interpolation never flips.
      const last = previous.get(id);
      if (last && last.dot(quaternion) < 0)
        quaternion.set(-quaternion.x, -quaternion.y, -quaternion.z, -quaternion.w);
      previous.set(id, quaternion.clone());
      rotations.get(id)!.push(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
    }
  }

  const tracks: KeyframeTrack[] = [];
  for (const [id, object] of objects) {
    const position = positions.get(id)!;
    const rotation = rotations.get(id)!;
    const scale = scales.get(id)!;
    if (position.length !== times.length * 3) continue;
    if (varies(position, 3))
      tracks.push(new VectorKeyframeTrack(`${object.uuid}.position`, times, position));
    if (varies(rotation, 4))
      tracks.push(new QuaternionKeyframeTrack(`${object.uuid}.quaternion`, times, rotation));
    if (varies(scale, 3))
      tracks.push(new VectorKeyframeTrack(`${object.uuid}.scale`, times, scale));
  }
  const clip = tracks.length ? new AnimationClip(name, duration, tracks).optimize() : null;
  return { clip, skipped: [...skipped] };
}

function varies(values: readonly number[], stride: number): boolean {
  for (let i = stride; i < values.length; i++)
    if (Math.abs(values[i]! - values[i % stride]!) > EPSILON) return true;
  return false;
}

function skippedLabel(path: string): string {
  const root = path.split('.')[0];
  switch (root) {
    case 'materials':
      return 'Material animation';
    case 'camera':
      return 'Camera animation';
    case 'lights':
    case 'environment':
      return 'Lighting animation';
    case 'effects':
      return 'Effect animation';
    case 'overlays':
      return 'Overlay animation';
    case 'background':
      return 'Background animation';
    default:
      return 'Shape animation (geometry parameters)';
  }
}
