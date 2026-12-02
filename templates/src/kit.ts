import { closestFace, getBuiltinFontFamily } from '@galbe/assets';
import {
  createEffect,
  createMatcapMaterial,
  createMaterial,
  type EffectSpec,
  type FontRef,
  type GalbeDocument,
} from '@galbe/core';

/** Every template is dated the same, so regenerating it gives identical bytes. */
export const TEMPLATE_DATE = '2026-12-01T00:00:00.000Z';

/** A builtin font face (closest weight / style available). */
export function font(family: string, weight = 400, style: 'normal' | 'italic' = 'normal'): FontRef {
  const builtin = getBuiltinFontFamily(family);
  if (!builtin) throw new Error(`No builtin font "${family}"`);
  const face = closestFace(builtin, weight, style);
  return {
    family: builtin.family,
    weight: face.weight,
    style: face.style,
    files: face.files.map((file) => `builtin:${file}`),
  };
}

export const material = createMaterial;
export const matcap = (preset: string, color = '#ffffff') =>
  createMatcapMaterial({ matcap: `builtin:matcaps/${preset}`, color, name: preset });

export const effect = (type: string, params: EffectSpec['params'] = {}): EffectSpec =>
  createEffect(type, params);

export const hdri = (id: string) => `builtin:hdri/${id}`;

/** Materials record from a list (keys are ids). */
export const library = (...materials: { id: string }[]) =>
  Object.fromEntries(materials.map((spec) => [spec.id, spec])) as GalbeDocument['materials'];

/** Mulberry32: a tiny seeded generator. */
function generator(seed: string): () => number {
  let state = 0;
  for (const char of seed) state = (Math.imul(state, 31) + char.charCodeAt(0)) | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

/**
 * Runs a builder with seeded "random" bytes, so the ids it creates (layers, materials,
 * keyframes…) are the same every time the template is generated.
 */
export function deterministic<T>(seed: string, build: () => T): T {
  const crypto = globalThis.crypto;
  const original = crypto.getRandomValues;
  const own = Object.hasOwn(crypto, 'getRandomValues');
  const next = generator(seed);
  const seeded = <A extends ArrayBufferView | null>(array: A): A => {
    if (array) {
      const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
      for (let i = 0; i < bytes.length; i++) bytes[i] = next() & 255;
    }
    return array;
  };
  Object.defineProperty(crypto, 'getRandomValues', { value: seeded, configurable: true });
  try {
    return build();
  } finally {
    if (own)
      Object.defineProperty(crypto, 'getRandomValues', { value: original, configurable: true });
    else delete (crypto as { getRandomValues?: unknown }).getRandomValues;
  }
}
