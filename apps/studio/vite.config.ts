import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { build, defineConfig, type Plugin } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const builtinDir = path.resolve(here, '../../packages/assets/files');
const templatesDir = path.resolve(here, '../../templates');
const playerConfig = path.resolve(here, '../../packages/player/vite.config.ts');

const CONTENT_TYPES: Record<string, string> = {
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.hdr': 'image/vnd.radiance',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
  '.galbe': 'application/vnd.galbe+zip',
  '.txt': 'text/plain; charset=utf-8',
};

/** Serves the files of `dir` under `<base><prefix>` in dev (no directory listings). */
function serveDirectory(server: import('vite').ViteDevServer, prefix: string, dir: string): void {
  server.middlewares.use((req, res, next) => {
    const start = `${server.config.base}${prefix}`;
    if (!req.url?.startsWith(start)) return next();
    const relative = decodeURIComponent(req.url.slice(start.length).split('?')[0] ?? '');
    const file = path.resolve(dir, relative);
    if (!file.startsWith(dir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.statusCode = 404;
      return res.end();
    }
    res.setHeader('Content-Type', CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    fs.createReadStream(file).pipe(res);
  });
}

/**
 * Serves `@galbe/assets/files` under `<base>builtin/` in dev and copies it into the build,
 * so builtin asset URIs resolve the same way everywhere.
 */
function builtinAssets(): Plugin {
  let outDir = 'dist';
  return {
    name: 'galbe-builtin-assets',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      serveDirectory(server, 'builtin/', builtinDir);
      serveDirectory(server, 'templates/', templatesDir);
    },
    closeBundle() {
      fs.cpSync(builtinDir, path.join(outDir, 'builtin'), { recursive: true });
      // Templates: the gallery index, the .galbe files and previews (not the sources).
      if (fs.existsSync(templatesDir)) {
        const target = path.join(outDir, 'templates');
        fs.mkdirSync(path.join(target, 'previews'), { recursive: true });
        for (const file of fs.readdirSync(templatesDir))
          if (file === 'index.json' || file.endsWith('.galbe'))
            fs.copyFileSync(path.join(templatesDir, file), path.join(target, file));
        const previews = path.join(templatesDir, 'previews');
        if (fs.existsSync(previews))
          for (const file of fs.readdirSync(previews))
            if (/\.(jpe?g|png|webp)$/.test(file))
              fs.copyFileSync(path.join(previews, file), path.join(target, 'previews', file));
      }
    },
  };
}

/** Builds `@galbe/player` into one ES module (see packages/player/vite.config.ts). */
async function bundlePlayer(): Promise<string> {
  const result = await build({
    configFile: playerConfig,
    logLevel: 'warn',
    build: { write: false },
  });
  for (const output of Array.isArray(result) ? result : [result]) {
    if (!('output' in output)) continue;
    for (const chunk of output.output) if (chunk.type === 'chunk') return chunk.code;
  }
  throw new Error('The player bundle is empty.');
}

/**
 * Ships the embed player with the studio at `<base>player/galbe-player.js`: the Embed
 * export copies it next to the scene (or inlines it in a single HTML file). Built on
 * demand in dev (rebuilt after package changes), written into the build output.
 */
function playerBundle(): Plugin {
  let outDir = 'dist';
  let cached: Promise<string> | null = null;
  return {
    name: 'galbe-player-bundle',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.watcher.on('change', (file) => {
        if (file.includes(`${path.sep}packages${path.sep}`)) cached = null;
      });
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith(`${server.config.base}player/galbe-player.js`)) return next();
        try {
          cached ??= bundlePlayer();
          const code = await cached;
          res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          res.end(code);
        } catch (error) {
          cached = null;
          next(error);
        }
      });
    },
    async closeBundle() {
      const code = await bundlePlayer();
      fs.mkdirSync(path.join(outDir, 'player'), { recursive: true });
      fs.writeFileSync(path.join(outDir, 'player', 'galbe-player.js'), code);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), builtinAssets(), playerBundle()],
  build: {
    target: 'es2023',
    chunkSizeWarningLimit: 2500,
  },
  server: { port: 5173 },
  preview: { port: 4173 },
});
