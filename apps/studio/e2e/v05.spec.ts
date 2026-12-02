import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { expect, type Page, test } from '@playwright/test';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const IGNORED = /GPU stall|THREE\.Clock|Download the React DevTools|GL Driver Message/;

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !IGNORED.test(message.text())) errors.push(message.text());
  });
  return errors;
}

async function sceneReady(page: Page) {
  await expect(page.locator('[data-testid=viewport][data-ready]')).toBeVisible({ timeout: 30_000 });
}

// biome-ignore lint/suspicious/noExplicitAny: the debug handle is untyped on purpose
type Galbe = any;

function studio<T>(page: Page, fn: (galbe: Galbe) => T | Promise<T>): Promise<T> {
  return page.evaluate(`(${fn.toString()})(globalThis.__galbe)`) as Promise<T>;
}

/** Waits for two animation frames, so the viewport shows the latest state. */
const settle = (page: Page) =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );

const snapshot = async (page: Page) => {
  await settle(page);
  return page.getByTestId('viewport-canvas').screenshot();
};

/**
 * A snapshot once the image stops changing. Shaders are recompiled once first (an effect on
 * and off): the very first frames after a load can shade bevels slightly differently until
 * then (a pre-existing start-up race, see the ROADMAP's known issues).
 */
async function stableSnapshot(page: Page): Promise<Buffer> {
  await studio(page, (g) => g.controller.whenReady());
  await studio(page, async (g) => {
    const store = g.documentStore.getState();
    const before = store.doc.effects;
    store.update(
      (draft: Galbe) => {
        draft.effects = [...draft.effects, g.core.createEffect('vignette')];
      },
      { history: false },
    );
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    g.documentStore.getState().update(
      (draft: Galbe) => {
        draft.effects = before;
      },
      { history: false },
    );
  });
  let previous = await snapshot(page);
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(250);
    const next = await snapshot(page);
    if (next.equals(previous)) return next;
    previous = next;
  }
  return previous;
}

/** A small RGB PNG with a diagonal gradient (no image library needed). */
function gradientPng(width: number, height: number): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    for (let x = 0; x < width; x++) {
      raw[row + 1 + x * 3] = Math.round((x / width) * 255);
      raw[row + 2 + x * 3] = Math.round((y / height) * 255);
      raw[row + 3 + x * 3] = 160;
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (bytes: Buffer) => {
    let c = 0xffffffff;
    for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    localStorage.clear();
    await new Promise<void>((resolve) => {
      const request = indexedDB.deleteDatabase('galbe');
      request.onsuccess = request.onerror = request.onblocked = () => resolve();
    });
  });
  await page.reload();
  await sceneReady(page);
});

test('all 32 effects render, and the new ones change the image', async ({ page }) => {
  const errors = collectErrors(page);
  const types = await studio(page, (g) => g.core.effectTypes as string[]);
  expect(types).toHaveLength(32);
  const baseline = await stableSnapshot(page);
  // Effects that may leave a still frame of the starter scene untouched at their defaults.
  const subtle = new Set(['trail', 'colorAdjust', 'dof', 'bloom', 'sharpen', 'vignette']);
  const unchanged: string[] = [];
  for (const type of types) {
    await page.evaluate((effectType) => {
      const g = (globalThis as Galbe).__galbe;
      g.documentStore.getState().update((draft: Galbe) => {
        draft.effects = [g.core.createEffect(effectType)];
      });
    }, type);
    const shot = await snapshot(page);
    if (!subtle.has(type) && shot.equals(baseline)) unchanged.push(type);
  }
  expect(unchanged).toEqual([]);
  expect(errors).toEqual([]);
});

test('hovering an effect previews it; clicking adds it as one history step', async ({ page }) => {
  const errors = collectErrors(page);
  await page.getByRole('radio', { name: /^Effects/ }).click();
  const baseline = await stableSnapshot(page);
  const history = await studio(page, (g) => g.documentStore.getState().past.length);

  await page.getByTestId('add-effect').click();
  await page.getByTestId('add-effect-kaleidoscope').hover();
  await expect
    .poll(() => studio(page, (g) => g.documentStore.getState().preview?.effects.length ?? 0))
    .toBe(1);
  expect(await studio(page, (g) => g.documentStore.getState().doc.effects.length)).toBe(0);
  expect((await snapshot(page)).equals(baseline)).toBe(false);

  // Leaving the item restores the document.
  await page.getByTestId('add-effect-search').hover();
  await expect.poll(() => studio(page, (g) => g.documentStore.getState().preview)).toBeNull();
  expect((await snapshot(page)).equals(baseline)).toBe(true);

  // Search, then click: one history step.
  await page.getByTestId('add-effect-search').fill('mosaic');
  await expect(page.getByTestId('add-effect-kaleidoscope')).toHaveCount(0);
  await page.getByTestId('add-effect-mosaic').click();
  expect(await studio(page, (g) => g.documentStore.getState().doc.effects[0].type)).toBe('mosaic');
  expect(await studio(page, (g) => g.documentStore.getState().past.length)).toBe(history + 1);
  await expect(page.getByTestId('effect-mosaic')).toBeVisible();

  // LUT looks preview on hover too.
  await page.getByTestId('add-effect').click();
  await page.getByTestId('add-effect-lut').click();
  const look = page.locator('[data-testid^="look-builtin:luts/"]').nth(1);
  await look.hover();
  await expect
    .poll(() => studio(page, (g) => g.documentStore.getState().preview !== null))
    .toBe(true);
  await look.click();
  expect(await studio(page, (g) => g.documentStore.getState().past.length)).toBe(history + 3);
  expect(errors).toEqual([]);
});

test('hovering a motion preset plays it; material presets preview too', async ({ page }) => {
  const errors = collectErrors(page);
  await page.getByTestId('layers').locator('li').first().click();
  await page.getByTestId('add-motion').click();
  await page.getByTestId('add-motion-spin').hover();
  await expect
    .poll(() =>
      studio(page, (g) => {
        const state = g.documentStore.getState();
        return [state.preview?.animation.motions.length ?? 0, state.previewAnimate];
      }),
    )
    .toEqual([1, true]);
  expect(await studio(page, (g) => g.documentStore.getState().doc.animation.motions.length)).toBe(
    0,
  );
  // The preview plays from the playhead without moving it.
  await expect
    .poll(() => studio(page, (g) => g.evaluatedStore.getState().time))
    .toBeGreaterThan(0.1);
  expect(await studio(page, (g) => g.playbackStore.getState().time)).toBe(0);
  await page.getByTestId('add-motion-spin').click();
  expect(await studio(page, (g) => g.documentStore.getState().doc.animation.motions.length)).toBe(
    1,
  );

  const material = () =>
    studio(page, (g) => {
      const { doc } = g.documentStore.getState();
      return doc.materials[doc.nodes[0].materialId].preset as string;
    });
  const before = await material();
  await page.getByTestId('material-gold').hover();
  await expect
    .poll(() =>
      studio(page, (g) => {
        const { preview } = g.documentStore.getState();
        return preview ? preview.materials[preview.nodes[0].materialId].preset : null;
      }),
    )
    .toBe('gold');
  expect(await material()).toBe(before);
  await page.mouse.move(5, 5);
  await expect.poll(() => studio(page, (g) => g.documentStore.getState().preview)).toBeNull();
  expect(errors).toEqual([]);
});

test('effect centre: dragged on the canvas, keyed, and played with in Interact mode', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.getByRole('radio', { name: /^Effects/ }).click();
  await page.getByTestId('add-effect').click();
  await page.getByTestId('add-effect-glassLens').click();
  const effect = () => studio(page, (g) => g.documentStore.getState().doc.effects[0]);
  expect((await effect()).center).toEqual([0.5, 0.5]);

  const handle = page.getByTestId('effect-center-handle');
  const box = (await handle.boundingBox())!;
  const frame = (await page.getByTestId('viewport-canvas').boundingBox())!;
  const history = await studio(page, (g) => g.documentStore.getState().past.length);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(frame.x + frame.width * 0.25, frame.y + frame.height * 0.75, { steps: 6 });
  await page.mouse.up();
  const [cx, cy] = (await effect()).center;
  expect(cx).toBeCloseTo(0.25, 1);
  expect(cy).toBeCloseTo(0.75, 1);
  expect(await studio(page, (g) => g.documentStore.getState().past.length)).toBe(history + 1);

  // Pointer mode, then Interact: the lens follows the pointer through its spring.
  await page.getByRole('radio', { name: 'Pointer' }).click();
  await page.keyboard.press('i');
  await expect(page.getByTestId('interact-surface')).toBeVisible();
  const placed = () =>
    studio(page, (g) => {
      const { doc } = g.documentStore.getState();
      return g.viewport.post.placements?.get(doc.effects[0].id)?.center ?? null;
    });
  await page.mouse.move(frame.x + frame.width * 0.8, frame.y + frame.height * 0.2, { steps: 4 });
  await expect
    .poll(async () => (await placed())?.[0] ?? 0, { timeout: 5000 })
    .toBeGreaterThan(0.75);
  const editsBefore = await studio(page, (g) => g.documentStore.getState().past.length);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('interact-surface')).toHaveCount(0);
  // Interacting is not an edit: the document keeps its centre.
  expect((await effect()).center).toEqual([cx, cy]);
  expect(await studio(page, (g) => g.documentStore.getState().past.length)).toBe(editsBefore);
  expect(errors).toEqual([]);
});

test('copies the frame to the clipboard as a PNG', async ({ page, context }) => {
  const errors = collectErrors(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByTestId('copy-frame').click();
  await expect(page.getByText(/Frame copied as PNG/)).toBeVisible();
  const copied = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const blob = await item!.getType('image/png');
    const bitmap = await createImageBitmap(blob);
    return { types: item!.types, width: bitmap.width, height: bitmap.height };
  });
  expect(copied.types).toContain('image/png');
  expect([copied.width, copied.height]).toEqual([1080, 1080]);
  expect(errors).toEqual([]);
});

test('a project from an image: its size, effects, and an export at that size', async ({ page }) => {
  const errors = collectErrors(page);
  await studio(page, (g) => g.uiStore.getState().openDialog('projects'));
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByTestId('new-from-media').click(),
  ]);
  await chooser.setFiles({
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: gradientPng(320, 200),
  });
  await expect.poll(() => studio(page, (g) => g.documentStore.getState().doc.name)).toBe('photo');
  const doc = await studio(page, (g) => g.documentStore.getState().doc);
  expect(doc.frame).toEqual({ preset: 'custom', width: 320, height: 200 });
  expect(doc.nodes).toEqual([]);
  expect(doc.background.type).toBe('image');
  await sceneReady(page);
  await expect(page.getByTestId('add-effect')).toBeVisible();
  await page.getByTestId('add-effect').click();
  await page.getByTestId('add-effect-risograph').click();

  await page.getByTestId('export-button').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-confirm').click(),
  ]);
  expect(download.suggestedFilename()).toBe('photo-320x200.png');
  const bytes = readFileSync((await download.path())!);
  expect(bytes.readUInt32BE(16)).toBe(320);
  expect(bytes.readUInt32BE(20)).toBe(200);
  expect(errors).toEqual([]);
});

test('a project from a video takes its size and length', async ({ page }) => {
  const errors = collectErrors(page);
  await studio(page, (g) => g.uiStore.getState().openDialog('projects'));
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByTestId('new-from-media').click(),
  ]);
  await chooser.setFiles(path.join(fixtures, 'clip.webm'));
  await expect.poll(() => studio(page, (g) => g.documentStore.getState().doc.name)).toBe('clip');
  const doc = await studio(page, (g) => g.documentStore.getState().doc);
  expect(doc.frame).toMatchObject({ width: 96, height: 96 });
  expect(doc.animation.duration).toBeCloseTo(1, 1);
  expect(doc.background.type).toBe('video');
  await expect
    .poll(() => studio(page, (g) => g.controller.background.uniforms.uBgHasMap.value as boolean))
    .toBe(true);
  expect(errors).toEqual([]);
});

test('the embed player plays pointer and drag effects with springs', async ({ page, context }) => {
  const errors = collectErrors(page);
  await studio(page, (g) =>
    g.documentStore.getState().update((draft: Galbe) => {
      const lens = g.core.createEffect('glassLens');
      lens.motion = { ...lens.motion, mode: 'pointer', bounce: 0 };
      const ripple = g.core.createEffect('ripple');
      ripple.motion = { ...ripple.motion, mode: 'drag', bounce: 0 };
      draft.effects = [lens, ripple];
    }),
  );
  await page.getByTestId('export-button').click();
  await page
    .getByRole('radiogroup', { name: 'Export kind' })
    .getByRole('radio', { name: 'Embed' })
    .click();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 60_000 }),
    page.getByTestId('export-confirm').click(),
  ]);
  const html = readFileSync((await download.path())!, 'utf8');
  const embed = await context.newPage();
  const embedErrors = collectErrors(embed);
  await embed.route('https://embed.test/', (route) =>
    route.fulfill({ contentType: 'text/html', body: html }),
  );
  await embed.goto('https://embed.test/');
  await embed.evaluate(async () => {
    await (document.querySelector('galbe-scene') as HTMLElement & { ready: Promise<unknown> })
      .ready;
  });
  const placements = () =>
    embed.evaluate(() => {
      const player = (document.querySelector('galbe-scene') as Galbe).player;
      const [lens, ripple] = player.document.effects;
      const get = (id: string) => player.effects.placements.get(id)?.center ?? null;
      return { lens: get(lens.id), ripple: get(ripple.id), yaw: player.targetYaw as number };
    });
  const box = (await embed.locator('galbe-scene').boundingBox())!;
  const at = (x: number, y: number) => [box.x + box.width * x, box.y + box.height * y] as const;

  // Hover: the lens follows, the dragged ripple stays.
  await embed.mouse.move(...at(0.5, 0.5));
  await embed.mouse.move(...at(0.85, 0.5), { steps: 4 });
  await expect.poll(async () => (await placements()).lens?.[0] ?? 0).toBeGreaterThan(0.7);
  expect((await placements()).ripple?.[0]).toBeCloseTo(0.5, 2);

  // Press and drag: the ripple follows, and the press does not orbit the camera.
  await embed.mouse.down();
  await embed.mouse.move(...at(0.2, 0.5), { steps: 6 });
  await expect.poll(async () => (await placements()).ripple?.[0] ?? 1).toBeLessThan(0.35);
  await embed.mouse.up();
  expect((await placements()).yaw).toBe(0);
  // The hidden error layer used to cover the canvas (and swallow orbit drags).
  expect(
    await embed.evaluate(() => {
      const root = (document.querySelector('galbe-scene') as HTMLElement).shadowRoot!;
      return getComputedStyle(root.querySelector('.error')!).display;
    }),
  ).toBe('none');
  expect(embedErrors).toEqual([]);
  expect(errors).toEqual([]);
});
