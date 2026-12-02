import * as clipperModule from 'clipper-lib';
import { type Shape, ShapeUtils, Vector2 } from 'three';

const ClipperLib = ((clipperModule as unknown as { default?: typeof clipperModule }).default ??
  clipperModule) as typeof clipperModule;

/**
 * Bevels grow inwards (`bevelOffset = -bevelSize`): three's `ExtrudeGeometry` moves every
 * contour point along its miter and triangulates the moved ("contracted") contour for the
 * front and back faces. Where a feature is thinner than twice the bevel — hairline serifs,
 * thin strokes — the contracted contour crosses itself and the triangulation breaks: the
 * face loses triangles and gains others outside the glyph. `bevelLids` detects it and
 * rebuilds those faces from the region the contracted contour really covers; the bevel
 * itself keeps its full size.
 */

interface Rings {
  rings: Vector2[][];
  /** Miter vectors (as in `ExtrudeGeometry`), one per ring point. */
  moves: Vector2[][];
}

/** Same contour preparation as `ExtrudeGeometry` (orientation, duplicate points). */
function prepare(shape: Shape, curveSegments: number): Rings {
  const points = shape.extractPoints(curveSegments);
  let contour = points.shape;
  const holes = points.holes;
  if (!ShapeUtils.isClockWise(contour)) {
    contour = contour.reverse();
    for (let h = 0; h < holes.length; h++)
      if (ShapeUtils.isClockWise(holes[h]!)) holes[h] = holes[h]!.reverse();
  }
  const rings = [contour, ...holes].map(mergeOverlappingPoints).filter((ring) => ring.length >= 3);
  return { rings, moves: rings.map(ringMoves) };
}

function mergeOverlappingPoints(points: Vector2[]): Vector2[] {
  const out = [...points];
  const THRESHOLD_SQ = 1e-20;
  let previous = out[0]!;
  for (let i = 1; i <= out.length; i++) {
    const index = i % out.length;
    const current = out[index]!;
    const scale = Math.max(
      Math.abs(current.x),
      Math.abs(current.y),
      Math.abs(previous.x),
      Math.abs(previous.y),
    );
    if (current.distanceToSquared(previous) <= THRESHOLD_SQ * scale * scale) {
      out.splice(index, 1);
      i--;
      continue;
    }
    previous = current;
  }
  return out;
}

function ringMoves(ring: Vector2[]): Vector2[] {
  const n = ring.length;
  return ring.map((point, i) => bevelVector(point, ring[(i + n - 1) % n]!, ring[(i + 1) % n]!));
}

/** three's `getBevelVec`: where a point goes when both adjacent edges move by 1. */
function bevelVector(point: Vector2, previous: Vector2, next: Vector2): Vector2 {
  const prevX = point.x - previous.x;
  const prevY = point.y - previous.y;
  const nextX = next.x - point.x;
  const nextY = next.y - point.y;
  const prevLengthSq = prevX * prevX + prevY * prevY;
  const cross = prevX * nextY - prevY * nextX;
  let x: number;
  let y: number;
  let shrink: number;
  if (Math.abs(cross) > Number.EPSILON) {
    const prevLength = Math.sqrt(prevLengthSq);
    const nextLength = Math.sqrt(nextX * nextX + nextY * nextY);
    const prevShiftX = previous.x - prevY / prevLength;
    const prevShiftY = previous.y + prevX / prevLength;
    const nextShiftX = next.x - nextY / nextLength;
    const nextShiftY = next.y + nextX / nextLength;
    const factor = ((nextShiftX - prevShiftX) * nextY - (nextShiftY - prevShiftY) * nextX) / cross;
    x = prevShiftX + prevX * factor - point.x;
    y = prevShiftY + prevY * factor - point.y;
    const lengthSq = x * x + y * y;
    if (lengthSq <= 2) return new Vector2(x, y);
    shrink = Math.sqrt(lengthSq / 2);
  } else {
    let same = false;
    if (prevX > Number.EPSILON) same = nextX > Number.EPSILON;
    else if (prevX < -Number.EPSILON) same = nextX < -Number.EPSILON;
    else same = Math.sign(prevY) === Math.sign(nextY);
    if (same) {
      x = -prevY;
      y = prevX;
      shrink = Math.sqrt(prevLengthSq);
    } else {
      x = prevX;
      y = prevY;
      shrink = Math.sqrt(prevLengthSq / 2);
    }
  }
  return new Vector2(x / shrink, y / shrink);
}

/** Same-ring segments this close (in index) may cross: earcut handles it. */
const LOCAL_GAP = 3;

const signedArea = (ring: readonly Vector2[]): number => ShapeUtils.area(ring);

const orientation = (a: Vector2, b: Vector2, c: Vector2): number =>
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

function segmentsCross(a: Vector2, b: Vector2, c: Vector2, d: Vector2, epsilon: number): boolean {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  if (
    ((o1 > epsilon && o2 < -epsilon) || (o1 < -epsilon && o2 > epsilon)) &&
    ((o3 > epsilon && o4 < -epsilon) || (o3 < -epsilon && o4 > epsilon))
  )
    return true;
  // Touching or overlapping (collinear) segments also confuse the triangulation.
  const onSegment = (p: Vector2, q: Vector2, r: Vector2, o: number) =>
    Math.abs(o) <= epsilon &&
    Math.min(p.x, q.x) - 1e-12 <= r.x &&
    r.x <= Math.max(p.x, q.x) + 1e-12 &&
    Math.min(p.y, q.y) - 1e-12 <= r.y &&
    r.y <= Math.max(p.y, q.y) + 1e-12;
  return (
    onSegment(a, b, c, o1) ||
    onSegment(a, b, d, o2) ||
    onSegment(c, d, a, o3) ||
    onSegment(c, d, b, o4)
  );
}

/** Whether moved rings keep their orientation and do not cross (beyond local folds). */
function stillSimple(original: Vector2[][], moved: Vector2[][]): boolean {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let r = 0; r < moved.length; r++) {
    const ring = moved[r]!;
    const source = original[r]!;
    if (Math.sign(signedArea(ring)) !== Math.sign(signedArea(source))) return false;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i]!;
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  const extent = Math.max(maxX - minX, maxY - minY, 1e-9);
  const epsilon = extent * extent * 1e-12;

  // Uniform grid over the segments, so the crossing test is not quadratic.
  const total = moved.reduce((sum, ring) => sum + ring.length, 0);
  const cells = Math.max(1, Math.min(64, Math.ceil(Math.sqrt(total))));
  const cellSize = extent / cells + 1e-12;
  const grid = new Map<number, number[]>();
  const segments: { ring: number; index: number }[] = [];
  for (let r = 0; r < moved.length; r++) {
    const ring = moved[r]!;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const id = segments.push({ ring: r, index: i }) - 1;
      const x0 = Math.floor((Math.min(a.x, b.x) - minX) / cellSize);
      const x1 = Math.floor((Math.max(a.x, b.x) - minX) / cellSize);
      const y0 = Math.floor((Math.min(a.y, b.y) - minY) / cellSize);
      const y1 = Math.floor((Math.max(a.y, b.y) - minY) / cellSize);
      for (let x = x0; x <= x1; x++)
        for (let y = y0; y <= y1; y++) {
          const key = x * 4096 + y;
          const cell = grid.get(key);
          if (cell) cell.push(id);
          else grid.set(key, [id]);
        }
    }
  }
  const tested = new Set<number>();
  for (const cell of grid.values()) {
    for (let m = 0; m < cell.length; m++) {
      for (let n = m + 1; n < cell.length; n++) {
        const first = segments[cell[m]!]!;
        const second = segments[cell[n]!]!;
        if (first.ring === second.ring) {
          // Crossings between near neighbours (a corner whose short edges fold) are fixed
          // by the triangulation itself (earcut cures local intersections).
          const length = moved[first.ring]!.length;
          const gap = Math.abs(first.index - second.index);
          if (Math.min(gap, length - gap) <= LOCAL_GAP) continue;
        }
        const pair = cell[m]! * total + cell[n]!;
        if (tested.has(pair)) continue;
        tested.add(pair);
        const ringA = moved[first.ring]!;
        const ringB = moved[second.ring]!;
        if (
          segmentsCross(
            ringA[first.index]!,
            ringA[(first.index + 1) % ringA.length]!,
            ringB[second.index]!,
            ringB[(second.index + 1) % ringB.length]!,
            epsilon,
          )
        )
          return false;
      }
    }
  }
  return true;
}

function contract({ rings, moves }: Rings, size: number): Vector2[][] {
  return rings.map((ring, r) =>
    ring.map((point, i) => point.clone().addScaledVector(moves[r]![i]!, -size)),
  );
}

/** A face to triangulate: an outer contour and its holes. */
export interface LidPolygon {
  contour: Vector2[];
  holes: Vector2[][];
}

/**
 * The faces of a shape extruded with an inward bevel of `size`, or null when three's own
 * triangulation is sound (the contracted contour does not cross itself). When it is not,
 * the faces are the region the contracted contour covers with positive winding: parts
 * that folded over (features thinner than the bevel) are left out.
 */
export function bevelLids(shape: Shape, curveSegments: number, size: number): LidPolygon[] | null {
  if (size <= 0) return null;
  const prepared = prepare(shape, curveSegments);
  if (!prepared.rings.length) return null;
  const moved = contract(prepared, size);
  // Outlines that already touch themselves (degenerate input) are left to three.
  if (stillSimple(prepared.rings, moved) || !stillSimple(prepared.rings, prepared.rings))
    return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const ring of prepared.rings)
    for (const point of ring) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  const scale = 1e7 / Math.max(maxX - minX, maxY - minY, 1e-9);
  // three winds the outer contour clockwise: flip so that inside means positive winding.
  const flip = signedArea(prepared.rings[0]!) < 0;
  const paths = moved.map((ring) => {
    const path = ring.map((point) => ({
      X: Math.round(point.x * scale),
      Y: Math.round(point.y * scale),
    }));
    return flip ? path.reverse() : path;
  });
  const clipper = new ClipperLib.Clipper();
  clipper.AddPaths(paths, ClipperLib.PolyType.ptSubject, true);
  const tree = new ClipperLib.PolyTree();
  clipper.Execute(
    ClipperLib.ClipType.ctUnion,
    tree,
    ClipperLib.PolyFillType.pftPositive,
    ClipperLib.PolyFillType.pftPositive,
  );
  const toVectors = (contour: { X: number; Y: number }[]) =>
    contour.map((p) => new Vector2(p.X / scale, p.Y / scale));
  const polygons: LidPolygon[] = [];
  const visit = (node: ReturnType<typeof tree.Childs>[number]) => {
    const polygon: LidPolygon = { contour: toVectors(node.Contour()), holes: [] };
    for (const hole of node.Childs()) {
      polygon.holes.push(toVectors(hole.Contour()));
      for (const island of hole.Childs()) visit(island);
    }
    polygons.push(polygon);
  };
  for (const node of tree.Childs()) visit(node);
  return polygons;
}

/** Triangles (x, y triplets, counter-clockwise) covering lid polygons. */
export function triangulateLids(polygons: readonly LidPolygon[]): Vector2[][] {
  const triangles: Vector2[][] = [];
  for (const { contour, holes } of polygons) {
    if (contour.length < 3) continue;
    const points = [contour, ...holes].flat();
    for (const [a, b, c] of ShapeUtils.triangulateShape(contour, holes)) {
      const triangle = [points[a!]!, points[b!]!, points[c!]!];
      if (signedArea(triangle) < 0) triangle.reverse();
      triangles.push(triangle);
    }
  }
  return triangles;
}
