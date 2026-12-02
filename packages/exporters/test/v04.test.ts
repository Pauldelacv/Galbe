import {
  createMotion,
  createPrimitiveNode,
  createStarterDocument,
  type GalbeDocument,
  setKeyframe,
  type TextNode,
} from '@galbe/core';
import { SceneController } from '@galbe/engine';
import { unzipSync } from 'fflate';
import {
  BoxGeometry,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  MeshMatcapMaterial,
  MeshPhysicalMaterial,
  Quaternion,
  Scene,
  Vector3,
} from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  bakeScene,
  encode3D,
  exportCamera,
  meshBounds,
  placeForExport,
  sampleNodeAnimation,
} from '../src/index.ts';
import { diskAssetSource } from './diskAssets.ts';

// GLTFExporter reads its blobs with FileReader, which Node does not have.
beforeAll(() => {
  if (typeof globalThis.FileReader !== 'undefined') return;
  class NodeFileReader {
    result: ArrayBuffer | string | null = null;
    onloadend: (() => void) | null = null;
    readAsArrayBuffer(blob: Blob) {
      void blob.arrayBuffer().then((buffer) => {
        this.result = buffer;
        this.onloadend?.();
      });
    }
    readAsDataURL(blob: Blob) {
      void blob.arrayBuffer().then((buffer) => {
        this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString('base64')}`;
        this.onloadend?.();
      });
    }
  }
  (globalThis as Record<string, unknown>).FileReader = NodeFileReader;
});

function sampleContent() {
  const content = new Group();
  const node = new Group();
  node.userData.nodeId = 'a';
  node.position.set(1, 2, 3);
  const geometry = new BoxGeometry(2, 1, 1).toNonIndexed();
  geometry.setAttribute(
    'part',
    new Float32BufferAttribute(new Float32Array(geometry.getAttribute('position').count), 1),
  );
  const glass = new MeshPhysicalMaterial({ transmission: 1, roughness: 0.1 });
  glass.userData.holographic = true;
  const mesh = new Mesh(geometry, glass);
  mesh.userData.nodeId = 'a';
  node.add(mesh);
  const moved = new Mesh(new BoxGeometry(), new MeshMatcapMaterial({ color: 0xff0000 }));
  moved.userData.nodeId = 'a';
  moved.matrixAutoUpdate = false;
  moved.matrix.compose(new Vector3(0, 1, 0), new Quaternion(), new Vector3(2, 2, 2));
  node.add(moved);
  const hidden = new Mesh(new BoxGeometry(), glass);
  hidden.visible = false;
  node.add(hidden);
  content.add(node);
  return { content, node, mesh, moved, glass };
}

describe('baking content for 3D export', () => {
  it('copies visible meshes with standard attributes, leaving the source untouched', () => {
    const { content, node, mesh, glass } = sampleContent();
    const baked = bakeScene(content, { format: 'glb' });
    const meshes: Mesh[] = [];
    baked.root.traverse((object) => {
      if (object instanceof Mesh) meshes.push(object);
    });
    expect(meshes).toHaveLength(2);
    const [first, second] = meshes as [Mesh, Mesh];
    expect(first.geometry.getAttribute('part')).toBeUndefined();
    expect(first.geometry.getAttribute('normal')).toBeDefined();
    expect(first.material).not.toBe(glass);
    expect((first.material as MeshPhysicalMaterial).transmission).toBe(1);
    // Holographic becomes iridescence.
    expect((first.material as MeshPhysicalMaterial).iridescence).toBe(1);
    // Matcap becomes a plain PBR material.
    expect((second.material as MeshPhysicalMaterial).isMeshStandardMaterial).toBe(true);
    expect(baked.warnings.some((warning) => warning.includes('Matcap'))).toBe(true);
    // Matrix-driven parts are written back as TRS.
    expect(second.matrixAutoUpdate).toBe(true);
    expect(second.position.y).toBeCloseTo(1);
    expect(second.scale.x).toBeCloseTo(2);
    // The node map points at the node's own object, and the source is unchanged.
    expect(baked.nodes.get('a')?.position.toArray()).toEqual([1, 2, 3]);
    expect(baked.nodes.get('a')).not.toBe(node);
    expect(mesh.geometry.getAttribute('part')).toBeDefined();
    expect(node.children).toHaveLength(3);
  });

  it('turns glass into translucency for USDZ', () => {
    const { content } = sampleContent();
    const baked = bakeScene(content, { format: 'usdz' });
    let glass: MeshPhysicalMaterial | undefined;
    baked.root.traverse((object) => {
      if (object instanceof Mesh && object.material instanceof MeshPhysicalMaterial)
        glass = object.material;
    });
    expect(glass!.transmission).toBe(0);
    expect(glass!.opacity).toBeCloseTo(0.3);
    expect(glass!.transparent).toBe(true);
  });

  it('places content at a real size on the ground', () => {
    const { content } = sampleContent();
    const baked = bakeScene(content, { format: 'usdz' });
    const placed = placeForExport(baked.root, { fitSize: 0.3, ground: true });
    const bounds = meshBounds(placed.scene);
    const size = bounds.getSize(new Vector3());
    expect(Math.max(size.x, size.y, size.z)).toBeCloseTo(0.3);
    expect(bounds.min.y).toBeCloseTo(0);
    expect((bounds.min.x + bounds.max.x) / 2).toBeCloseTo(0);
    expect(placed.size[0]).toBeCloseTo(size.x);
    // Without options nothing moves.
    const kept = placeForExport(bakeScene(content, { format: 'glb' }).root);
    expect(kept.scale).toBe(1);
    expect(meshBounds(kept.scene).min.y).toBeCloseTo(meshBounds(content).min.y);
  });
});

function animatedDoc(): GalbeDocument {
  const draft = createStarterDocument();
  {
    draft.environment.hdri = null;
    const text = draft.nodes[0] as TextNode;
    const ball = createPrimitiveNode({ materialId: text.materialId, kind: 'sphere' });
    draft.nodes.push(ball);
    draft.animation.motions.push(createMotion('spin', { nodeId: text.id }));
    draft.animation.motions.push(createMotion('reveal', { nodeId: text.id }));
    setKeyframe(draft.animation, `nodes.${ball.id}.transform.position.1`, 0, 0, 'linear');
    setKeyframe(draft.animation, `nodes.${ball.id}.transform.position.1`, 4, 2, 'linear');
    setKeyframe(draft.animation, `materials.${text.materialId}.roughness`, 0, 0.1, 'linear');
    setKeyframe(draft.animation, `materials.${text.materialId}.roughness`, 4, 0.9, 'linear');
  }
  return draft;
}

describe('timeline → 3D animation', () => {
  it('samples layer transforms and lists what cannot be exported', () => {
    const doc = animatedDoc();
    const [text, ball] = doc.nodes as [
      GalbeDocument['nodes'][number],
      GalbeDocument['nodes'][number],
    ];
    const objects = new Map([
      [text.id, new Group()],
      [ball.id, new Group()],
    ]);
    const { clip, skipped } = sampleNodeAnimation(doc, objects, { fps: 10 });
    expect(clip).not.toBeNull();
    expect(clip!.duration).toBeCloseTo(4);
    const names = clip!.tracks.map((track) => track.name);
    expect(names).toContain(`${objects.get(text.id)!.uuid}.quaternion`);
    expect(names).toContain(`${objects.get(ball.id)!.uuid}.position`);
    expect(names).not.toContain(`${objects.get(text.id)!.uuid}.position`);
    expect(skipped).toEqual(
      expect.arrayContaining(['Per-letter motion (wave, reveal)', 'Material animation']),
    );
    const position = clip!.tracks.find((track) => track.name.endsWith('.position'))!;
    // Linear keys survive optimisation as their two ends.
    expect(position.times[0]).toBe(0);
    expect(position.values[position.values.length - 2]).toBeCloseTo(2);
    // Quaternions stay in one hemisphere (no flip at half a turn).
    const rotation = clip!.tracks.find((track) => track.name.endsWith('.quaternion'))!;
    for (let i = 4; i < rotation.values.length; i += 4) {
      let dot = 0;
      for (let c = 0; c < 4; c++) dot += rotation.values[i + c]! * rotation.values[i - 4 + c]!;
      expect(dot).toBeGreaterThan(0);
    }
  });

  it('returns no clip for a still document', () => {
    const doc = createStarterDocument();
    expect(sampleNodeAnimation(doc, new Map([[doc.nodes[0]!.id, new Group()]])).clip).toBeNull();
  });
});

function glbJson(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe('glTF');
  const length = view.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length)));
}

describe('GLB and USDZ files', () => {
  it('writes the engine content of a document as an animated GLB', async () => {
    const doc = animatedDoc();
    const controller = new SceneController({ assets: diskAssetSource });
    controller.attach(new Scene());
    controller.sync(doc);
    await controller.whenReady();
    controller.sync(doc);
    const baked = bakeScene(controller.content, { format: 'glb' });
    expect(baked.nodes.size).toBe(2);
    const { clip } = sampleNodeAnimation(doc, baked.nodes, { fps: 10 });
    baked.root.add(exportCamera({ ...doc.camera, aspect: doc.frame.width / doc.frame.height }));
    const placed = placeForExport(baked.root);
    const blob = await encode3D(placed.scene, { format: 'glb', animations: [clip!] });
    expect(blob.type).toBe('model/gltf-binary');
    const json = glbJson(new Uint8Array(await blob.arrayBuffer()));
    expect(json.asset.version).toBe('2.0');
    expect(json.animations).toHaveLength(1);
    expect(json.cameras).toHaveLength(1);
    expect(json.meshes.length).toBe(2);
    expect(json.materials[0].pbrMetallicRoughness.metallicFactor).toBe(1);
    // Animated nodes are stored as TRS (glTF requirement).
    for (const node of json.nodes) expect(node.matrix).toBeUndefined();
    const attributes = json.meshes.flatMap((mesh: { primitives: { attributes: object }[] }) =>
      mesh.primitives.flatMap((primitive) => Object.keys(primitive.attributes)),
    );
    expect(attributes).toContain('POSITION');
    expect(attributes.some((name: string) => name.startsWith('_'))).toBe(false);
    controller.dispose();
  });

  it('writes a USDZ archive with the model first', async () => {
    const { content } = sampleContent();
    const placed = placeForExport(bakeScene(content, { format: 'usdz' }).root, {
      fitSize: 0.3,
      ground: true,
    });
    const blob = await encode3D(placed.scene, { format: 'usdz' });
    expect(blob.type).toBe('model/vnd.usdz+zip');
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    const names = Object.keys(files);
    expect(names[0]).toBe('model.usda');
    const usda = new TextDecoder().decode(files['model.usda']);
    expect(usda).toContain('upAxis = "Y"');
    expect(usda).toContain('preliminary:anchoring:type = "plane"');
    expect(names.some((name) => name.startsWith('geometries/'))).toBe(true);
    // Matrices carry the placement scale.
    expect(new Matrix4().copy(placed.scene.children[0]!.matrix).getMaxScaleOnAxis()).toBeCloseTo(
      placed.scale,
    );
  });
});
