// Packs the game's code for the website: node tools/bundle.mjs <folder with src/>   (pipeline/site.py runs it on its copy)
// The browser had to fetch some 60 small files in four rounds, each round finding out what the next one needs. Now it is one file, and
// one more for each part that loads on demand. The code in git stays as it is, and a source map beside every file shows it on the site.
import { existsSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { build } from 'esbuild';
import { SETTINGS } from './ts.mjs';

const root = process.argv[2],
  src = join(root, 'src'),
  out = join(root, 'packed');
const entries = ['main.ts', 'worker.ts'].map((n) => join(src, n)).filter(existsSync);
// esbuild does not look inside the address of the worker. Packed, that file is called worker.js. Without this the game still runs, but does
// all the work itself and stutters.
const shapes = join(src, 'shapes.ts'),
  code = readFileSync(shapes, 'utf8');
if (code.split('./worker.ts').length !== 2)
  throw Error('shapes.ts no longer names ./worker.ts once: update tools/bundle.mjs');
writeFileSync(shapes, code.replace('./worker.ts', './worker.js'));
// The library stays a file of its own: it hardly ever changes, so people keep it from one version to the next.
const library = {
  name: 'library',
  setup(b) {
    b.onResolve({ filter: /\/vendor\// }, (a) => ({ path: '../vendor/' + basename(a.path), external: true }));
  },
};
const { metafile } = await build({
  entryPoints: entries,
  outdir: out,
  bundle: true,
  splitting: true,
  format: 'esm',
  target: 'es2022',
  tsconfigRaw: SETTINGS,
  minify: true,
  sourcemap: true,
  metafile: true,
  plugins: [library],
  entryNames: '[name]',
  chunkNames: '[name]-[hash]',
  logLevel: 'warning',
  banner: { js: '// Readable code: https://github.com/cityhop-org/cityhop/tree/main/web/src' },
});
rmSync(src, { recursive: true });
renameSync(out, src);
// What main.js needs at once, one per line, for the page to ask for together with it.
const made = Object.entries(metafile.outputs),
  need = new Set(),
  walk = (name) => {
    for (const i of made.find(([n]) => basename(n) === name)[1].imports)
      if (i.kind === 'import-statement' && !i.external && !need.has(basename(i.path))) {
        need.add(basename(i.path));
        walk(basename(i.path));
      }
  };
walk('main.js');
console.log([...need].join('\n'));
console.error(`${readdirSync(src).filter((n) => n.endsWith('.js')).length} files of code`);
