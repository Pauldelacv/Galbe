import type { FontRef } from '@galbe/core';
import type { AssetSource } from '@galbe/engine';

let counter = 0;

/**
 * Registers overlay fonts as CSS font faces (one family per file, listed in fallback
 * order, like the studio), so the 2D overlay canvas draws with the document's fonts.
 */
export class OverlayFonts {
  private readonly families = new Map<string, Promise<string | null>>();
  private readonly ready = new Map<string, string | null>();
  private readonly faces: FontFace[] = [];

  constructor(
    private readonly assets: AssetSource,
    private readonly onLoad: () => void,
  ) {}

  private key(font: FontRef): string {
    return `${font.family}|${font.weight}|${font.style}|${font.files.join(',')}`;
  }

  load(font: FontRef): Promise<string | null> {
    const key = this.key(font);
    let promise = this.families.get(key);
    if (!promise) {
      promise = Promise.all(
        font.files.map(async (uri) => {
          const name = `galbe-player-${++counter}`;
          const face = new FontFace(name, await this.assets.fetchBytes(uri), {
            weight: String(font.weight),
            style: font.style,
          });
          await face.load();
          document.fonts.add(face);
          this.faces.push(face);
          return `"${name}"`;
        }),
      )
        .then((names) => names.join(', '))
        .catch(() => null)
        .then((family) => {
          this.ready.set(key, family);
          this.onLoad();
          return family;
        });
      this.families.set(key, promise);
    }
    return promise;
  }

  /** The CSS family list of a loaded font, or null while it loads. */
  family = (font: FontRef): string | null => {
    const key = this.key(font);
    if (this.ready.has(key)) return this.ready.get(key) ?? null;
    void this.load(font);
    return null;
  };

  dispose(): void {
    for (const face of this.faces) document.fonts.delete(face);
    this.faces.length = 0;
  }
}
