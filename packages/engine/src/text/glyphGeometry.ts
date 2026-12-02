import type { Font, Glyph } from 'opentype.js';
import { BufferGeometry, ExtrudeGeometry, Float32BufferAttribute, type Shape } from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bevelLids, triangulateLids } from '../geometry/bevelLids.ts';
import type { TriangleSoup } from '../geometry/soup.ts';
import { glyphShapes } from './outline.ts';

export interface ExtrudeParams {
  size: number;
  depth: number;
  curveSegments: number;
  bevel: { enabled: boolean; size: number; thickness: number; segments: number };
  /** Max angle (radians) between faces that are shaded smoothly on the sides. */
  creaseAngle: number;
}

export const extrudeKey = (p: ExtrudeParams): string =>
  [
    p.size,
    p.depth,
    p.curveSegments,
    p.bevel.enabled,
    p.bevel.size,
    p.bevel.thickness,
    p.bevel.segments,
    p.creaseAngle,
  ].join(',');

/**
 * Extrudes one glyph into a triangle soup in glyph-local coordinates (origin on the
 * baseline), centred in Z. Faces (lids) keep exact flat normals; the sides and bevel get
 * creased normals so curves and bevels look smooth while corners stay crisp.
 */
export function extrudeGlyph(font: Font, glyph: Glyph, params: ExtrudeParams): TriangleSoup | null {
  const shapes = glyphShapes(
    glyph.path.commands,
    params.size / font.unitsPerEm,
    params.curveSegments,
  );
  return extrudeShapes(shapes, params);
}

/**
 * Extrudes flat shapes (with holes) into a soup centred in Z. Shared by text and vector
 * shapes. `params.size` is unused here (shapes are already scaled).
 */
export function extrudeShapes(shapes: Shape[], params: ExtrudeParams): TriangleSoup | null {
  if (!shapes.length) return null;

  const bevel = params.bevel.enabled && (params.bevel.size > 0 || params.bevel.thickness > 0);
  const geometry = new ExtrudeGeometry(shapes, {
    depth: Math.max(params.depth, 1e-4),
    curveSegments: params.curveSegments,
    bevelEnabled: bevel,
    bevelSize: params.bevel.size,
    bevelThickness: params.bevel.thickness,
    // Keep the silhouette faithful to the typeface: the bevel grows inwards.
    bevelOffset: -params.bevel.size,
    bevelSegments: params.bevel.segments,
  });
  // Faces whose contracted contour folds (features thinner than the bevel) are rebuilt.
  const repaired =
    bevel && params.bevel.size > 0
      ? shapes.map((shape) => bevelLids(shape, params.curveSegments, params.bevel.size))
      : [];

  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  const zShift = -Math.max(params.depth, 1e-4) / 2;
  const out = { position: [] as number[], normal: [] as number[], uv: [] as number[] };
  const sides: number[] = [];
  // ExtrudeGeometry adds, per shape, a group of faces (material 0) then one of sides (1).
  let shapeIndex = -1;
  for (const group of geometry.groups) {
    if (group.materialIndex !== 0) {
      for (let i = group.start; i < group.start + group.count; i++) sides.push(i);
      continue;
    }
    shapeIndex++;
    const polygons = repaired[shapeIndex];
    if (!polygons) {
      for (let i = group.start; i < group.start + group.count; i++) {
        out.position.push(position.getX(i), position.getY(i), position.getZ(i) + zShift);
        out.normal.push(normal.getX(i), normal.getY(i), normal.getZ(i));
        out.uv.push(uv.getX(i), uv.getY(i));
      }
      continue;
    }
    let back = Infinity;
    let front = -Infinity;
    for (let i = group.start; i < group.start + group.count; i++) {
      back = Math.min(back, position.getZ(i));
      front = Math.max(front, position.getZ(i));
    }
    if (!Number.isFinite(back)) continue;
    for (const triangle of triangulateLids(polygons)) {
      for (const point of triangle) {
        out.position.push(point.x, point.y, front + zShift);
        out.normal.push(0, 0, 1);
        out.uv.push(point.x, point.y);
      }
      for (const point of [...triangle].reverse()) {
        out.position.push(point.x, point.y, back + zShift);
        out.normal.push(0, 0, -1);
        out.uv.push(point.x, point.y);
      }
    }
  }

  if (sides.length) {
    const sideGeometry = new BufferGeometry();
    const sidePositions = new Float32Array(sides.length * 3);
    const sideUvs = new Float32Array(sides.length * 2);
    sides.forEach((i, k) => {
      sidePositions.set([position.getX(i), position.getY(i), position.getZ(i)], k * 3);
      sideUvs.set([uv.getX(i), uv.getY(i)], k * 2);
    });
    sideGeometry.setAttribute('position', new Float32BufferAttribute(sidePositions, 3));
    sideGeometry.setAttribute('uv', new Float32BufferAttribute(sideUvs, 2));
    const creased = toCreasedNormals(sideGeometry, params.creaseAngle);
    const cp = creased.getAttribute('position');
    const cn = creased.getAttribute('normal');
    const cu = creased.getAttribute('uv');
    for (let k = 0; k < cp.count; k++) {
      out.position.push(cp.getX(k), cp.getY(k), cp.getZ(k) + zShift);
      out.normal.push(cn.getX(k), cn.getY(k), cn.getZ(k));
      out.uv.push(cu.getX(k), cu.getY(k));
    }
    creased.dispose();
    sideGeometry.dispose();
  }
  geometry.dispose();
  return {
    position: new Float32Array(out.position),
    normal: new Float32Array(out.normal),
    uv: new Float32Array(out.uv),
    part: new Float32Array(out.position.length / 3),
  };
}

/** Small LRU cache: extruding glyphs is the expensive step, and letters repeat. */
export class GlyphCache {
  private readonly entries = new Map<string, TriangleSoup | null>();
  constructor(private readonly capacity = 4096) {}

  get(key: string, build: () => TriangleSoup | null): TriangleSoup | null {
    if (this.entries.has(key)) {
      const value = this.entries.get(key)!;
      this.entries.delete(key);
      this.entries.set(key, value);
      return value;
    }
    const value = build();
    this.entries.set(key, value);
    if (this.entries.size > this.capacity) this.entries.delete(this.entries.keys().next().value!);
    return value;
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}
