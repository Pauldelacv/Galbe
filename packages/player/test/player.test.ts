import { createStarterDocument, packGalbe } from '@galbe/core';
import { describe, expect, it } from 'vitest';
import {
  advanceTime,
  createMemoryAssetSource,
  damp,
  fitFov,
  frameRect,
  orbitPosition,
  parseInteraction,
  pointerOffset,
  readSceneBytes,
  scrollProgress,
} from '../src/index.ts';

describe('framing', () => {
  it('keeps the vertical angle when the view is wider than the frame', () => {
    expect(fitFov(27, 1, 16 / 9)).toBe(27);
    expect(fitFov(27, 1, 1)).toBe(27);
  });

  it('widens the angle so a narrower view shows the whole frame width', () => {
    const fov = fitFov(30, 16 / 9, 9 / 16);
    const halfWidth = (f: number, aspect: number) => Math.tan((f * Math.PI) / 360) * aspect;
    expect(halfWidth(fov, 9 / 16)).toBeCloseTo(halfWidth(30, 16 / 9));
  });

  it('locates the frame inside the view', () => {
    expect(frameRect({ width: 200, height: 100 }, 1)).toEqual({
      x: 50,
      y: 0,
      width: 100,
      height: 100,
    });
    expect(frameRect({ width: 100, height: 200 }, 1)).toEqual({
      x: 0,
      y: 50,
      width: 100,
      height: 100,
    });
  });
});

describe('interaction', () => {
  it('parses the interaction attribute with orbit as default', () => {
    expect(parseInteraction('scroll')).toBe('scroll');
    expect(parseInteraction('nope')).toBe('orbit');
    expect(parseInteraction(null)).toBe('orbit');
  });

  it('measures scroll progress through the viewport', () => {
    expect(scrollProgress({ top: 800, height: 400 }, 800)).toBe(0);
    expect(scrollProgress({ top: -400, height: 400 }, 800)).toBe(1);
    expect(scrollProgress({ top: 200, height: 400 }, 800)).toBeCloseTo(0.5);
    expect(scrollProgress({ top: 2000, height: 400 }, 800)).toBe(0);
  });

  it('normalises the pointer around the element centre', () => {
    const rect = { left: 0, top: 0, width: 100, height: 100 };
    expect(pointerOffset({ x: 50, y: 50 }, rect, { width: 200, height: 200 })).toEqual([0, 0]);
    expect(pointerOffset({ x: 150, y: -50 }, rect, { width: 200, height: 200 })).toEqual([1, -1]);
    expect(pointerOffset({ x: 1000, y: 50 }, rect, { width: 200, height: 200 })[0]).toBe(1);
  });

  it('orbits around the target at a constant distance', () => {
    const position = [0, 0, 5] as const;
    const target = [0, 0, 0] as const;
    const turned = orbitPosition(position, target, Math.PI / 2, 0);
    expect(turned[0]).toBeCloseTo(5);
    expect(turned[2]).toBeCloseTo(0);
    const raised = orbitPosition(position, target, 0, 0.5);
    expect(Math.hypot(...raised)).toBeCloseTo(5);
    expect(raised[1]).toBeGreaterThan(0);
    // Never flips over the pole.
    const top = orbitPosition(position, target, 0, 10);
    expect(top[2]).toBeGreaterThan(0);
    expect(orbitPosition(position, target, 0, 0)).toEqual([0, 0, 5]);
  });

  it('smooths independently of the frame rate', () => {
    const once = damp(0, 1, 5, 0.1);
    const twice = damp(damp(0, 1, 5, 0.05), 1, 5, 0.05);
    expect(once).toBeCloseTo(twice);
    expect(damp(0, 1, 5, 100)).toBeCloseTo(1);
  });

  it('loops or stops playback at the end', () => {
    expect(advanceTime(3.9, 0.2, 4, true).time).toBeCloseTo(0.1);
    expect(advanceTime(3.9, 0.2, 4, false)).toEqual({ time: 4, ended: true });
    expect(advanceTime(1, 0.5, 4, false)).toEqual({ time: 1.5, ended: false });
  });
});

describe('scene files', () => {
  it('reads a .galbe from bytes, blobs and data URLs', async () => {
    const bytes = await packGalbe({ document: createStarterDocument(), getAsset: () => undefined });
    expect(await readSceneBytes(bytes)).toBe(bytes);
    expect(await readSceneBytes(new Blob([bytes as Uint8Array<ArrayBuffer>]))).toEqual(bytes);
    const dataUrl = `data:application/vnd.galbe+zip;base64,${Buffer.from(bytes).toString('base64')}`;
    expect(await readSceneBytes(dataUrl)).toEqual(bytes);
  });

  it('serves unpacked assets from memory and builtins from a base URL', async () => {
    const id = 'a'.repeat(32);
    const source = createMemoryAssetSource(
      new Map([[id, { bytes: new Uint8Array([1, 2, 3]), mime: 'font/ttf' }]]),
      'https://example.test/galbe/builtin/',
    );
    expect(new Uint8Array(await source.fetchBytes(`asset:${id}`))).toEqual(
      new Uint8Array([1, 2, 3]),
    );
    expect(await source.resolveUrl('builtin:hdri/studio-small-09')).toBe(
      'https://example.test/galbe/builtin/hdri/studio-small-09.hdr',
    );
    expect((await source.resolveUrl(`asset:${id}`)).startsWith('blob:')).toBe(true);
    await expect(source.resolveUrl(`asset:${'b'.repeat(32)}`)).rejects.toThrow('not found');
    source.dispose();
  });
});

describe('element module', () => {
  it('loads without a DOM (server rendering, Node)', async () => {
    const module = await import('../src/element.ts');
    expect(typeof module.GalbeSceneElement).toBe('function');
    expect(() => module.defineGalbeScene()).not.toThrow();
  });
});
