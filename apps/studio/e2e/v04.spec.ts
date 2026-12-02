import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { unzipSync } from 'fflate';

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

async function openExport(page: Page, kind: 'Image' | 'Video' | '3D' | 'Embed') {
  await page.getByTestId('export-button').click();
  await page
    .getByRole('radiogroup', { name: 'Export kind' })
    .getByRole('radio', { name: kind })
    .click();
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

function glbJson(bytes: Buffer) {
  expect(bytes.subarray(0, 4).toString('latin1')).toBe('glTF');
  const length = bytes.readUInt32LE(12);
  return JSON.parse(bytes.subarray(20, 20 + length).toString('utf8'));
}

test('exports the scene as GLB (animated) and USDZ (AR)', async ({ page }) => {
  const errors = collectErrors(page);
  // Spin the text so the GLB carries an animation.
  await page.getByTestId('layers').locator('li').first().click();
  await page.getByTestId('add-motion').click();
  await page.getByTestId('add-motion-spin').click();

  await openExport(page, '3D');
  await page.getByRole('checkbox', { name: 'Include framing' }).check({ force: true });
  const [glb] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-confirm').click(),
  ]);
  expect(glb.suggestedFilename()).toBe('untitled.glb');
  const json = glbJson(readFileSync((await glb.path())!));
  expect(json.meshes.length).toBeGreaterThan(0);
  expect(json.animations).toHaveLength(1);
  expect(json.cameras).toHaveLength(1);
  expect(json.materials[0].pbrMetallicRoughness.metallicFactor).toBe(1);

  await openExport(page, '3D');
  await page
    .getByRole('radiogroup', { name: '3D format' })
    .getByRole('radio', { name: 'USDZ' })
    .click();
  const [usdz] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-confirm').click(),
  ]);
  expect(usdz.suggestedFilename()).toBe('untitled.usdz');
  const files = unzipSync(new Uint8Array(readFileSync((await usdz.path())!)));
  expect(Object.keys(files)[0]).toBe('model.usda');
  const usda = new TextDecoder().decode(files['model.usda']);
  expect(usda).toContain('metersPerUnit = 1');
  // The viewport shows the document again (the export synced the rest pose).
  await sceneReady(page);
  expect(errors).toEqual([]);
});

test('exports a self-contained HTML embed that renders on its own', async ({ page, context }) => {
  const errors = collectErrors(page);
  await openExport(page, 'Embed');
  await page
    .getByRole('radiogroup', { name: 'Interaction' })
    .getByRole('radio', { name: 'Follow' })
    .click();
  await expect(page.getByTestId('embed-snippet')).toContainText('interaction="mouse"');
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 60_000 }),
    page.getByTestId('export-confirm').click(),
  ]);
  expect(download.suggestedFilename()).toBe('untitled.html');
  const html = readFileSync((await download.path())!, 'utf8');
  expect(html).toContain('<galbe-scene src="data:application/vnd.galbe+zip;base64,');
  // No request to the studio: builtins were inlined. Serve the page from a blank origin.
  const embed = await context.newPage();
  const embedErrors = collectErrors(embed);
  const requests: string[] = [];
  embed.on('request', (request) => {
    if (!request.url().startsWith('data:') && !request.url().startsWith('blob:'))
      requests.push(request.url());
  });
  await embed.route('https://embed.test/', (route) =>
    route.fulfill({ contentType: 'text/html', body: html }),
  );
  await embed.goto('https://embed.test/');
  const name = await embed.evaluate(async () => {
    const element = document.querySelector('galbe-scene') as HTMLElement & {
      ready: Promise<{ name: string }>;
    };
    return (await element.ready).name;
  });
  expect(name).toBe('Untitled');
  // Something was drawn: the canvas is not uniform.
  const distinct = await embed.evaluate(async () => {
    const element = document.querySelector('galbe-scene') as HTMLElement & {
      player: { render(): void; canvas: HTMLCanvasElement };
    };
    const canvas = element.player.canvas;
    // Read the WebGL canvas in the same task as a render (its buffer is not preserved).
    element.player.render();
    const copy = document.createElement('canvas');
    copy.width = 64;
    copy.height = 64;
    const context = copy.getContext('2d')!;
    context.drawImage(canvas, 0, 0, 64, 64);
    const data = context.getImageData(0, 0, 64, 64).data;
    const colours = new Set<number>();
    for (let i = 0; i < data.length; i += 4)
      colours.add((data[i]! >> 4) * 256 + (data[i + 1]! >> 4) * 16 + (data[i + 2]! >> 4));
    return colours.size;
  });
  expect(distinct).toBeGreaterThan(20);
  expect(requests).toEqual(['https://embed.test/']);
  expect(embedErrors).toEqual([]);
  expect(errors).toEqual([]);
});

test('exports the embed as files to host', async ({ page }) => {
  await openExport(page, 'Embed');
  await page
    .getByRole('radiogroup', { name: 'Embed output' })
    .getByRole('radio', { name: 'Files (.zip)' })
    .click();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 60_000 }),
    page.getByTestId('export-confirm').click(),
  ]);
  expect(download.suggestedFilename()).toBe('untitled-embed.zip');
  const files = unzipSync(new Uint8Array(readFileSync((await download.path())!)));
  expect(Object.keys(files).sort()).toEqual([
    'README.txt',
    'galbe-player.js',
    'index.html',
    'scene.galbe',
  ]);
  const scene = unzipSync(files['scene.galbe']!);
  const doc = JSON.parse(new TextDecoder().decode(scene['scene.json']));
  expect(JSON.stringify(doc)).not.toContain('"builtin:');
  expect(Object.keys(scene).some((name) => name.startsWith('assets/'))).toBe(true);
  expect(scene['thumbnail.png']).toBeDefined();
});

test('starts a new project from a template', async ({ page }) => {
  const errors = collectErrors(page);
  const before = await studio(page, (g) => g.documentStore.getState().doc.id as string);
  await page.getByTestId('templates-button').click();
  const cards = page.getByTestId('templates').getByRole('button');
  await expect(cards).toHaveCount(12);
  // Previews load.
  await expect
    .poll(() =>
      page
        .getByTestId('template-holo-badge')
        .locator('img')
        .evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
    )
    .toBe(true);
  await page
    .getByRole('radiogroup', { name: 'Template category' })
    .getByRole('radio', { name: 'Motion' })
    .click();
  await expect(cards).toHaveCount(2);
  await page.getByTestId('template-title-reveal').click();
  await expect(page.getByRole('dialog', { name: 'Templates' })).toHaveCount(0);
  await sceneReady(page);
  const doc = await studio(page, (g) => {
    const { doc } = g.documentStore.getState();
    return {
      id: doc.id,
      name: doc.name,
      preset: doc.frame.preset,
      motions: doc.animation.motions.length,
    };
  });
  expect(doc.id).not.toBe(before);
  expect(doc).toMatchObject({ name: 'Title reveal', preset: '16:9', motions: 2 });
  // The template's text is built and visible in the engine.
  const triangles = await studio(page, (g) => {
    let count = 0;
    g.controller.content.traverse(
      (object: {
        isMesh?: boolean;
        geometry?: { attributes: { position?: { count: number } } };
      }) => {
        if (object.isMesh) count += object.geometry?.attributes.position?.count ?? 0;
      },
    );
    return count;
  });
  expect(triangles).toBeGreaterThan(1000);
  // It was saved as a project of its own.
  await page.getByTestId('projects-button').click();
  await expect(page.getByRole('dialog', { name: 'Projects' })).toContainText('Title reveal');
  expect(errors).toEqual([]);
});
