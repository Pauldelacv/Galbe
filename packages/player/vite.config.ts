import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const workspace = path.resolve(here, '../..');
const { version } = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8')) as {
  version: string;
};

/** Third-party code inlined in the bundle, with the file holding its licence. */
const BUNDLED: { name: string; licence: string; file?: string; notice?: string }[] = [
  { name: 'three', licence: 'MIT', file: 'LICENSE' },
  { name: 'postprocessing', licence: 'Zlib', file: 'LICENSE.md' },
  { name: 'opentype.js', licence: 'MIT', file: 'LICENSE' },
  { name: 'zod', licence: 'MIT', file: 'LICENSE' },
  { name: 'fflate', licence: 'MIT', file: 'LICENSE' },
  {
    name: 'clipper-lib',
    licence: 'BSL-1.0',
    notice:
      'Copyright Angus Johnson 2010-2017. Boost Software License 1.0 (http://www.boost.org/LICENSE_1_0.txt).\n' +
      'Includes the Basic JavaScript BN library, Copyright (c) 2005 Tom Wu, All Rights Reserved\n' +
      '(http://www-cs-students.stanford.edu/~tjw/jsbn/LICENSE).',
  },
];

/** The installed copy of a package (pnpm's virtual store). */
function packageDir(name: string): string {
  const store = path.join(workspace, 'node_modules/.pnpm');
  const prefix = `${name.replace('/', '+')}@`;
  const entry = fs.readdirSync(store).find((candidate) => candidate.startsWith(prefix));
  if (!entry) throw new Error(`Cannot find ${name} to read its licence.`);
  return path.join(store, entry, 'node_modules', name);
}

/** Licence notices kept at the top of the bundle (it redistributes these libraries). */
function licenceBanner(): string {
  const sections = BUNDLED.map(({ name, licence, file, notice }) => {
    const text = file ? fs.readFileSync(path.join(packageDir(name), file), 'utf8').trim() : notice!;
    return `${name} (${licence})\n\n${text}`;
  });
  const body = [
    `Galbe player ${version} — MIT licence — https://github.com/Pauldelacv/Galbe`,
    'This file includes the following third-party software:',
    ...sections,
  ]
    .join('\n\n')
    .replace(/\*\//g, '* /');
  return `/*!\n${body
    .split('\n')
    .map((line) => ` * ${line}`.trimEnd())
    .join('\n')}\n */`;
}

/** Adds the licence notices after minification (which drops comments). */
function licences(): Plugin {
  const banner = licenceBanner();
  return {
    name: 'galbe-player-licences',
    generateBundle(_options, bundle) {
      for (const chunk of Object.values(bundle))
        if (chunk.type === 'chunk') chunk.code = `${banner}\n${chunk.code}`;
    },
  };
}

/**
 * One self-contained ES module (`dist/galbe-player.js`): importing it defines
 * `<galbe-scene>`. Lazy imports (model loaders) are inlined so the file works on its own —
 * copied next to a page, inlined in a single HTML file or served from a CDN.
 */
export default defineConfig({
  plugins: [licences()],
  build: {
    target: 'es2022',
    outDir: path.resolve(here, 'dist'),
    emptyOutDir: true,
    sourcemap: false,
    minify: true,
    chunkSizeWarningLimit: 4000,
    lib: {
      entry: path.resolve(here, 'src/element.ts'),
      formats: ['es'],
      fileName: () => 'galbe-player.js',
    },
    rolldownOptions: {
      // A single file: lazy imports (model loaders) are inlined. Fully minified (Vite keeps
      // whitespace in ES libraries by default, for downstream tree-shaking).
      output: { codeSplitting: false, minify: true },
    },
  },
});
