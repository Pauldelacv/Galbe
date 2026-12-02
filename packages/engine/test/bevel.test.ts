import { BevelSchema, DeformSchema } from '@galbe/core';
import * as clipperModule from 'clipper-lib';
import { Shape, Vector2 } from 'three';
import { describe, expect, it } from 'vitest';
import { bevelLids } from '../src/geometry/bevelLids.ts';
import { buildTextSoup } from '../src/text/buildTextGeometry.ts';
import { extrudeGlyph } from '../src/text/glyphGeometry.ts';
import { glyphShapes } from '../src/text/outline.ts';
import { loadFace } from './helpers.ts';

const ClipperLib = ((clipperModule as unknown as { default?: typeof clipperModule }).default ??
  clipperModule) as typeof clipperModule;

/** Front-face triangles (normal +z): count, wrongly wound ones and covered area. */
function frontFace(position: Float32Array, normal: Float32Array) {
  let count = 0;
  let flipped = 0;
  let area = 0;
  for (let t = 0; t < position.length / 9; t++) {
    if (normal[t * 9 + 2]! < 0.999) continue;
    const [ax, ay, , bx, by, , cx, cy] = position.subarray(t * 9, t * 9 + 9);
    const signed = ((bx! - ax!) * (cy! - ay!) - (cx! - ax!) * (by! - ay!)) / 2;
    count++;
    area += signed;
    if (signed < -1e-12) flipped++;
  }
  return { count, flipped, area };
}

/** Area of the outline shrunk by `inset` (Clipper, mitred corners): the true face. */
function insetArea(shapes: Shape[], inset: number, curveSegments: number): number {
  const scale = 1e6;
  const paths = shapes.flatMap((shape) => {
    const { shape: contour, holes } = shape.extractPoints(curveSegments);
    return [contour, ...holes].map((ring) =>
      ring.map((p) => ({ X: Math.round(p.x * scale), Y: Math.round(p.y * scale) })),
    );
  });
  const offset = new ClipperLib.ClipperOffset(2, 0.25);
  offset.AddPaths(paths, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
  const out: { X: number; Y: number }[][] = [];
  offset.Execute(out, -inset * scale);
  return out.reduce((sum, path) => sum + ClipperLib.Clipper.Area(path), 0) / scale / scale;
}

const extrude = {
  size: 1,
  depth: 0.3,
  curveSegments: 12,
  bevel: { enabled: true, size: 0.02, thickness: 0.03, segments: 5 },
  creaseAngle: 0.6,
};

describe('bevels on thin features', () => {
  it('keeps the faces of hairline serifs whole (DM Serif Display H)', async () => {
    const face = await loadFace('dm-serif-display', 400);
    const font = face.fonts[0]!;
    const glyph = font.charToGlyph('H');
    const shapes = glyphShapes(glyph.path.commands, 1 / font.unitsPerEm, 12);
    // The contracted contour folds at the serif tips: the faces are rebuilt.
    expect(shapes.some((shape) => bevelLids(shape, 12, 0.02) !== null)).toBe(true);
    const soup = extrudeGlyph(font, glyph, extrude)!;
    const front = frontFace(soup.position, soup.normal);
    expect(front.flipped).toBe(0);
    // Before the fix the face covered 0.159 em² instead of 0.139: missing triangles in a
    // stem and extra ones spanning the counter.
    expect(front.area).toBeCloseTo(insetArea(shapes, 0.02, 12), 3);
  });

  it('leaves sound shapes to three (same faces as before)', () => {
    const square = new Shape([
      new Vector2(0, 0),
      new Vector2(1, 0),
      new Vector2(1, 1),
      new Vector2(0, 1),
    ]);
    expect(bevelLids(square, 8, 0.05)).toBeNull();
    expect(bevelLids(square, 8, 0)).toBeNull();
  });

  it('builds every glyph of a high-contrast serif with whole faces', async () => {
    const face = await loadFace('playfair-display', 900, 'italic');
    const { soup } = buildTextSoup(face, {
      text: 'Golden hour',
      size: 1,
      depth: 0.28,
      curveSegments: 12,
      bevel: BevelSchema.parse({ size: 0.02, thickness: 0.03, segments: 5 }),
      letterSpacing: 0,
      lineHeight: 1,
      align: 'center',
      deform: DeformSchema.parse({}),
    });
    expect(frontFace(soup.position, soup.normal).flipped).toBe(0);
    for (const value of soup.position) expect(Number.isFinite(value)).toBe(true);
  });
});
