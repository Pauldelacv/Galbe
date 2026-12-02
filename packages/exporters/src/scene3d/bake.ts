import {
  Box3,
  BufferGeometry,
  CanvasTexture,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type Object3D,
  PerspectiveCamera,
  SRGBColorSpace,
  type Texture,
  Vector3,
} from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';

export type Model3DFormat = 'glb' | 'usdz';

export const MODEL_MIME: Record<Model3DFormat, string> = {
  glb: 'model/gltf-binary',
  usdz: 'model/vnd.usdz+zip',
};

/** Vertex attributes 3D formats understand; Galbe's own (glyph index…) are dropped. */
const KEPT_ATTRIBUTES = new Set([
  'position',
  'normal',
  'uv',
  'uv1',
  'color',
  'tangent',
  'skinIndex',
  'skinWeight',
]);

/** Texture slots copied when a non-PBR material is converted. */
const MAP_SLOTS = ['map', 'normalMap', 'emissiveMap', 'alphaMap', 'aoMap'] as const;

export interface BakeOptions {
  format: Model3DFormat;
}

export interface BakedScene {
  /** A detached copy of the content, safe to place, scale and export. */
  root: Group;
  /** Node id → the copy of that node's object (its transform is the node's). */
  nodes: Map<string, Object3D>;
  /** Things that could not be carried over, for the user. */
  warnings: string[];
}

/**
 * Copies the rendered content for a 3D export: hidden objects are dropped, geometries keep
 * only standard attributes (their current, possibly animated, vertex positions), materials
 * are converted to what glTF / USD understand, and transforms driven by matrices (per-path
 * motion) are written back as position / rotation / scale. The source is left untouched.
 */
export function bakeScene(content: Object3D, { format }: BakeOptions): BakedScene {
  content.updateMatrixWorld(true);
  const root = new Group();
  root.name = content.name || 'Galbe';
  const copy = skeletonClone(content);
  const warnings = new Set<string>();
  const materials = new Map<Material, Material>();
  const geometries = new Map<BufferGeometry, BufferGeometry>();
  const nodes = new Map<string, Object3D>();

  const hidden: Object3D[] = [];
  copy.traverse((object) => {
    if (!object.visible) hidden.push(object);
  });
  for (const object of hidden) object.removeFromParent();

  copy.traverse((object) => {
    // Per-path motion sets matrices directly; formats with animation need TRS.
    if (!object.matrixAutoUpdate) {
      object.matrix.decompose(object.position, object.quaternion, object.scale);
      object.matrixAutoUpdate = true;
    }
    const nodeId = object.userData.nodeId;
    if (typeof nodeId === 'string' && object.parent?.userData.nodeId !== nodeId)
      nodes.set(nodeId, object);
    object.userData = typeof nodeId === 'string' ? { nodeId } : {};
    if (!(object instanceof Mesh)) return;
    object.frustumCulled = true;
    const sourceGeometry = object.geometry as BufferGeometry;
    let geometry = geometries.get(sourceGeometry);
    if (!geometry) {
      geometry = cleanGeometry(sourceGeometry);
      geometries.set(sourceGeometry, geometry);
    }
    object.geometry = geometry;
    const convert = (material: Material): Material => {
      let converted = materials.get(material);
      if (!converted) {
        converted = convertMaterial(material, format, warnings);
        materials.set(material, converted);
      }
      return converted;
    };
    object.material = Array.isArray(object.material)
      ? object.material.map(convert)
      : convert(object.material);
  });

  // Empty meshes (text still loading, a fully hidden letter set) are not worth a node.
  const empty: Object3D[] = [];
  copy.traverse((object) => {
    if (object instanceof Mesh && !(object.geometry as BufferGeometry).getAttribute('position'))
      empty.push(object);
  });
  for (const object of empty) object.removeFromParent();

  root.add(copy);
  root.updateMatrixWorld(true);
  return { root, nodes, warnings: [...warnings] };
}

/** A copy of a geometry with only standard attributes; triangle soups get an index. */
export function cleanGeometry(source: BufferGeometry): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.name = source.name;
  for (const [name, attribute] of Object.entries(source.attributes)) {
    if (KEPT_ATTRIBUTES.has(name)) geometry.setAttribute(name, attribute.clone());
  }
  if (source.index) geometry.setIndex(source.index.clone());
  for (const group of source.groups)
    geometry.addGroup(group.start, group.count, group.materialIndex);
  if (!geometry.getAttribute('normal') && geometry.getAttribute('position'))
    geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function convertMaterial(
  material: Material,
  format: Model3DFormat,
  warnings: Set<string>,
): Material {
  if (material instanceof MeshPhysicalMaterial) {
    const copy = material.clone();
    copy.onBeforeCompile = () => {};
    copy.userData = {};
    if (material.userData.holographic) {
      // The holographic layer is a Galbe shader: thin-film iridescence is its closest
      // standard equivalent.
      copy.iridescence = Math.max(copy.iridescence, 1);
      copy.iridescenceIOR = 1.8;
      copy.iridescenceThicknessRange = [100, 800];
      warnings.add('Holographic layers are exported as iridescence.');
    }
    if (format === 'usdz' && copy.transmission > 0) {
      // USD preview surfaces have no refraction: glass becomes see-through instead.
      copy.opacity = Math.min(copy.opacity, 1 - 0.7 * copy.transmission);
      copy.transparent = true;
      copy.transmission = 0;
      if (Number.isFinite(copy.attenuationDistance)) copy.color.multiply(copy.attenuationColor);
      warnings.add('Glass is exported as translucent: USDZ has no refraction.');
    }
    snapshotVideoTextures(copy, warnings);
    return copy;
  }
  if (material instanceof MeshStandardMaterial) {
    const copy = material.clone();
    snapshotVideoTextures(copy, warnings);
    return copy;
  }
  if (material instanceof MeshBasicMaterial && format === 'glb') return material.clone();

  const source = material as Material & {
    color?: { getHex(): number };
    emissive?: { getHex(): number };
    shininess?: number;
    matcap?: Texture | null;
  };
  if ('matcap' in source)
    warnings.add(
      'Matcap materials have no 3D-format equivalent: they are exported as plain colour.',
    );
  const converted = new MeshStandardMaterial({
    name: material.name,
    color: source.color?.getHex() ?? 0xffffff,
    roughness:
      typeof source.shininess === 'number'
        ? Math.sqrt(2 / (source.shininess + 2))
        : 'matcap' in source
          ? 0.4
          : 0.6,
    metalness: 0,
    opacity: material.opacity,
    transparent: material.transparent,
    side: material.side,
  });
  if (source.emissive) converted.emissive.setHex(source.emissive.getHex());
  const maps = material as unknown as Partial<Record<(typeof MAP_SLOTS)[number], Texture | null>>;
  for (const slot of MAP_SLOTS) {
    const texture = maps[slot];
    if (texture) converted[slot] = texture;
  }
  snapshotVideoTextures(converted, warnings);
  return converted;
}

/** Video textures cannot be written to 3D files: keep the current frame as an image. */
function snapshotVideoTextures(material: MeshStandardMaterial, warnings: Set<string>): void {
  for (const slot of MAP_SLOTS) {
    const texture = material[slot];
    const video = texture?.image as HTMLVideoElement | undefined;
    if (!texture || typeof HTMLVideoElement === 'undefined' || !(video instanceof HTMLVideoElement))
      continue;
    warnings.add('Video textures are exported as their current frame.');
    const width = video.videoWidth || 2;
    const height = video.videoHeight || 2;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d')?.drawImage(video, 0, 0, width, height);
    const still = new CanvasTexture(canvas);
    still.colorSpace = texture.colorSpace === SRGBColorSpace ? SRGBColorSpace : texture.colorSpace;
    still.wrapS = texture.wrapS;
    still.wrapT = texture.wrapT;
    still.repeat.copy(texture.repeat);
    still.offset.copy(texture.offset);
    still.center.copy(texture.center);
    still.rotation = texture.rotation;
    still.flipY = texture.flipY;
    material[slot] = still;
  }
}

export interface PlacementOptions {
  /** Longest side of the exported content in metres (1 scene unit = 1 m); null keeps it. */
  fitSize?: number | null;
  /** Centres the content horizontally and puts its lowest point at y = 0 (AR, viewers). */
  ground?: boolean;
}

export interface Placement {
  /** Wrapper to export (the baked root inside it is scaled and moved). */
  scene: Group;
  scale: number;
  /** Size of the placed content in metres. */
  size: [number, number, number];
}

/** Scales and moves baked content for real-world use (AR at a real size, on the floor). */
export function placeForExport(
  baked: Group,
  { fitSize = null, ground = false }: PlacementOptions = {},
): Placement {
  baked.updateMatrixWorld(true);
  const bounds = meshBounds(baked);
  const scene = new Group();
  scene.name = 'Scene';
  const wrapper = new Group();
  wrapper.name = 'Content';
  wrapper.add(baked);
  scene.add(wrapper);
  if (bounds.isEmpty()) return { scene, scale: 1, size: [0, 0, 0] };
  const size = bounds.getSize(new Vector3());
  const longest = Math.max(size.x, size.y, size.z);
  const scale = fitSize && longest > 0 ? fitSize / longest : 1;
  wrapper.scale.setScalar(scale);
  if (ground) {
    const center = bounds.getCenter(new Vector3());
    wrapper.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
  }
  scene.updateMatrixWorld(true);
  return {
    scene,
    scale,
    size: [size.x * scale, size.y * scale, size.z * scale],
  };
}

/** World bounds of the meshes under `root` (cameras and empty groups ignored). */
export function meshBounds(root: Object3D): Box3 {
  const box = new Box3();
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const geometry = object.geometry as BufferGeometry;
    if (!geometry.getAttribute('position')) return;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    box.union(geometry.boundingBox!.clone().applyMatrix4(object.matrixWorld));
  });
  return box;
}

export interface CameraSpec3D {
  fov: number;
  position: readonly [number, number, number];
  target: readonly [number, number, number];
  near: number;
  far: number;
  aspect: number;
}

/** A camera matching the document's framing, placed in the baked content's space. */
export function exportCamera(spec: CameraSpec3D): PerspectiveCamera {
  const camera = new PerspectiveCamera(spec.fov, spec.aspect, spec.near, spec.far);
  camera.name = 'Camera';
  camera.position.set(...spec.position);
  camera.lookAt(...spec.target);
  camera.updateMatrix();
  return camera;
}
