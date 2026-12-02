/**
 * Renders the gallery images (`templates/previews/<id>.jpg`) with the embed player, so
 * previews show exactly what the engine draws. Needs the player bundle
 * (`pnpm --filter @galbe/player build`) and Playwright's Chromium.
 *
 *   node scripts/previews.mjs [template-id…]
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const player = path.resolve(root, '../packages/player/dist/galbe-player.js');
const builtin = path.resolve(root, '../packages/assets/files');
const LONG_SIDE = Number(process.env.PREVIEW_LONG_SIDE ?? 640);

if (!fs.existsSync(player)) {
  console.error('Build the player first: pnpm --filter @galbe/player build');
  process.exit(1);
}

const index = JSON.parse(fs.readFileSync(path.join(root, 'index.json'), 'utf8'));
const only = process.argv.slice(2);
const entries = index.templates.filter((entry) => !only.length || only.includes(entry.id));

const server = http.createServer((request, response) => {
  const url = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  let file = null;
  if (url === '/player.js') file = player;
  else if (url.startsWith('/builtin/')) file = path.join(builtin, url.slice('/builtin/'.length));
  else if (url.startsWith('/templates/')) file = path.join(root, url.slice('/templates/'.length));
  if (url === '/') {
    response.setHeader('Content-Type', 'text/html');
    return response.end(
      '<!doctype html><meta charset="utf-8"><style>html,body{margin:0}</style><body></body><script type="module" src="/player.js"></script>',
    );
  }
  if (!file || !fs.existsSync(file)) {
    response.statusCode = 404;
    return response.end();
  }
  response.setHeader(
    'Content-Type',
    file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream',
  );
  fs.createReadStream(file).pipe(response);
});
await new Promise((resolve) => server.listen(0, resolve));
const base = `http://localhost:${server.address().port}`;

const browser = await chromium.launch({
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
    : {}),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
page.on('pageerror', (error) => console.error('page error:', error.message));
await page.goto(base);
fs.mkdirSync(path.join(root, 'previews'), { recursive: true });

for (const entry of entries) {
  const scale = LONG_SIDE / Math.max(entry.width, entry.height);
  const width = Math.round(entry.width * scale);
  const height = Math.round(entry.height * scale);
  await page.setViewportSize({ width, height });
  await page.evaluate(
    async ({ src, time }) => {
      document.body.innerHTML = '';
      document.body.style.background = '#e4e4ea';
      const element = document.createElement('galbe-scene');
      element.setAttribute('src', src);
      element.setAttribute('interaction', 'none');
      element.setAttribute('no-controls', '');
      element.style.width = '100vw';
      document.body.append(element);
      await element.ready;
      element.currentTime = time;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      // Let the poster fade out.
      await new Promise((resolve) => setTimeout(resolve, 600));
    },
    { src: `/templates/${entry.file}`, time: entry.previewTime },
  );
  await page.locator('galbe-scene').screenshot({
    path: path.join(root, entry.preview),
    type: 'jpeg',
    quality: 84,
  });
  console.log(`✓ ${entry.preview} (${width} × ${height})`);
}

await browser.close();
server.close();
