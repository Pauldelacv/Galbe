import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';

const IGNORED = /GPU stall|THREE\.Clock|Download the React DevTools|GL Driver Message/;
const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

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

/** Reads one pixel of the viewport after rendering a frame (through the effect stack). */
function viewportPixel(page: Page, x: number, y: number): Promise<number[]> {
  return page.evaluate(
    ([px, py]) => {
      const { viewport } = (globalThis as unknown as { __galbe: Galbe }).__galbe;
      const gl = viewport.gl.getContext();
      if (viewport.post?.active) viewport.post.render(viewport.scene, viewport.camera);
      else viewport.gl.render(viewport.scene, viewport.camera);
      const out = new Uint8Array(4);
      gl.readPixels(px!, py!, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
      return [...out];
    },
    [x, y],
  );
}

/** Width and height from a PNG's header. */
function pngSize(bytes: Buffer): [number, number] {
  expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

const MOTION = {
  center: [0.5, 0.5],
  mode: 'fixed',
  path: 'orbit',
  radius: 0.15,
  cycles: 1,
  spring: { mass: 1, smooth: 0.35, bounce: 0.3 },
};

/** Replaces the document's effects (raw specs; params fall back to their defaults). */
function setEffects(page: Page, effects: object[]) {
  return page.evaluate(
    (list) =>
      (globalThis as unknown as { __galbe: Galbe }).__galbe.documentStore
        .getState()
        .update((draft: Galbe) => {
          draft.effects = list;
        }),
    effects,
  );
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

test('the effect browser previews on hover and adds in one undo step', async ({ page }) => {
  const errors = collectErrors(page);
  await page.getByRole('radio', { name: /^Effects/ }).click();
  // With no effect yet, the browser is open.
  await expect(page.getByTestId('effect-browser')).toBeVisible();
  await page.getByTestId('add-effect-kaleidoscope').hover();
  await expect
    .poll(() => studio(page, (g) => g.previewStore.getState().doc?.effects.length ?? 0))
    .toBe(1);
  // The document and its history are untouched by the preview.
  expect(await studio(page, (g) => g.documentStore.getState().doc.effects.length)).toBe(0);
  expect(await studio(page, (g) => g.documentStore.getState().past.length)).toBe(0);
  await page.mouse.move(2, 2);
  await expect.poll(() => studio(page, (g) => g.previewStore.getState().doc)).toBeNull();

  await page.getByPlaceholder('Search effects').fill('glass');
  await expect(page.getByTestId('add-effect-kaleidoscope')).toBeHidden();
  await page.getByTestId('add-effect-glassLens').click();
  await expect(page.getByTestId('effect-glassLens')).toBeVisible();
  expect(await studio(page, (g) => g.documentStore.getState().past.length)).toBe(1);
  // A centred effect gets a centre and a motion section.
  await expect(page.getByTestId('effect-motion')).toBeVisible();
  await expect(page.getByTestId('effect-center-handle')).toBeVisible();
  expect(errors).toEqual([]);
});

test('every v0.5 effect renders', async ({ page }) => {
  const errors = collectErrors(page);
  const types = [
    'liquid',
    'ripple',
    'waves',
    'melt',
    'stretch',
    'lens',
    'kaleidoscope',
    'mirror',
    'pixelSort',
    'risograph',
    'watercolour',
    'oilPaint',
    'toon',
    'crt',
    'mosaic',
    'trail',
    'gradientMap',
    'tiltShift',
    'gridRepeat',
    'glassLens',
  ];
  for (const type of types) {
    await setEffects(page, [{ id: `fx-${type}`, type, enabled: true, params: {} }]);
    const pixel = await viewportPixel(page, 40, 40);
    expect(pixel[3], type).toBe(255);
  }
  // All of them at once, in one stack.
  await setEffects(
    page,
    types.map((type) => ({ id: `all-${type}`, type, enabled: true, params: {} })),
  );
  expect((await viewportPixel(page, 40, 40))[3]).toBe(255);
  expect(errors).toEqual([]);
});

test('moves an effect centre on the frame and drives it with the pointer', async ({ page }) => {
  const errors = collectErrors(page);
  await setEffects(page, [
    { id: 'lens', type: 'glassLens', enabled: true, params: {}, motion: MOTION },
  ]);
  await page.getByRole('radio', { name: /^Effects/ }).click();
  await page.getByTestId('effect-glassLens').getByRole('button', { name: 'Glass lens' }).click();
  const handle = page.getByTestId('effect-center-handle');
  const frame = (await page.getByTestId('viewport-canvas').boundingBox())!;
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + frame.width * 0.2, box.y + box.height / 2, {
    steps: 5,
  });
  await page.mouse.up();
  const centre = await studio(page, (g) => g.documentStore.getState().doc.effects[0].motion.center);
  expect(centre[0]).toBeCloseTo(0.7, 1);
  expect(centre[1]).toBeCloseTo(0.5, 1);
  // One undo step for the whole drag.
  await page.keyboard.press('Control+z');
  expect(
    await studio(page, (g) => g.documentStore.getState().doc.effects[0].motion.center[0]),
  ).toBe(0.5);

  // Pointer mode in Interact: the centre follows the cursor with its spring.
  await page.getByTestId('effect-motion').getByRole('radio', { name: 'Pointer' }).click();
  await page.getByTestId('interact-toggle').click();
  const layer = (await page.getByTestId('interact-layer').boundingBox())!;
  await page.mouse.move(layer.x + layer.width * 0.25, layer.y + layer.height * 0.75, { steps: 4 });
  await expect
    .poll(() => studio(page, (g) => g.effectRuntime.centers.get('lens')?.[0] ?? 0.5))
    .toBeLessThan(0.27);
  const live = await studio(page, (g) => g.effectRuntime.centers.get('lens'));
  expect(live[1]).toBeCloseTo(0.75, 1);
  // The document keeps the rest position (exports show the effect there).
  expect(
    await studio(page, (g) => g.documentStore.getState().doc.effects[0].motion.center),
  ).toEqual([0.5, 0.5]);
  await page.keyboard.press('i');
  await expect(page.getByTestId('interact-layer')).toBeHidden();
  expect(errors).toEqual([]);
});

test('frame-wide effects and trails export in one piece', async ({ page }) => {
  const errors = collectErrors(page);
  await setEffects(page, [
    { id: 'k', type: 'kaleidoscope', enabled: true, params: {}, motion: MOTION },
    { id: 't', type: 'trail', enabled: true, params: { persistence: 0.7 }, motion: MOTION },
  ]);
  await page.getByTestId('export-button').click();
  await page.getByRole('radio', { name: '2×' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 60_000 }),
    page.getByTestId('export-confirm').click(),
  ]);
  expect(pngSize(readFileSync((await download.path())!))).toEqual([2160, 2160]);
  expect(errors).toEqual([]);
});

test('starts a project from an image and exports it at the image’s size', async ({ page }) => {
  const errors = collectErrors(page);
  await page.getByTestId('projects-button').click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByTestId('new-media-project').click(),
  ]);
  await chooser.setFiles(path.join(fixtures, 'photo.png'));
  await expect.poll(() => studio(page, (g) => g.documentStore.getState().doc.name)).toBe('photo');
  const doc = await studio(page, (g) => g.documentStore.getState().doc);
  expect(doc.frame).toEqual({ preset: 'custom', width: 640, height: 400 });
  expect(doc.nodes).toEqual([]);
  expect(doc.background.type).toBe('image');
  await sceneReady(page);
  // The Effects tab opens on the browser.
  await page.getByTestId('add-effect-pixelSort').click();
  await expect(page.getByTestId('effect-pixelSort')).toBeVisible();

  await page.getByTestId('export-button').click();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 60_000 }),
    page.getByTestId('export-confirm').click(),
  ]);
  expect(pngSize(readFileSync((await download.path())!))).toEqual([640, 400]);
  expect(errors).toEqual([]);
});

test('copies the frame to the clipboard as a PNG', async ({ page, context }) => {
  const errors = collectErrors(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByTestId('copy-frame').click();
  await expect(page.getByText('Frame copied as PNG.')).toBeVisible();
  const size = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const blob = await item!.getType('image/png');
    const bytes = new DataView(await blob.arrayBuffer());
    return [bytes.getUint32(16), bytes.getUint32(20)];
  });
  expect(size).toEqual([1080, 1080]);
  expect(errors).toEqual([]);
});

test('embeds move pointer effects with the cursor', async ({ page, context }) => {
  const errors = collectErrors(page);
  await setEffects(page, [
    {
      id: 'lens',
      type: 'glassLens',
      enabled: true,
      params: {},
      motion: { ...MOTION, mode: 'pointer', spring: { mass: 1, smooth: 0, bounce: 0 } },
    },
  ]);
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
  const box = (await embed.locator('galbe-scene').boundingBox())!;
  const side = Math.min(box.width, box.height);
  const left = box.x + (box.width - side) / 2;
  const top = box.y + (box.height - side) / 2;
  await embed.mouse.move(left + side * 0.8, top + side * 0.3, { steps: 4 });
  const centre = () =>
    embed.evaluate(() => {
      const element = document.querySelector('galbe-scene') as HTMLElement & {
        player: { centers: Map<string, [number, number]> };
      };
      return element.player.centers.get('lens') ?? [0.5, 0.5];
    });
  await expect.poll(async () => (await centre())[0]).toBeGreaterThan(0.75);
  expect((await centre())[1]).toBeCloseTo(0.3, 1);
  expect(embedErrors).toEqual([]);
  expect(errors).toEqual([]);
});
