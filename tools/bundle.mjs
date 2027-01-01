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
// esbuild does not look inside the address of a worker. Packed, such a file ends in .js. Without this the game still runs, but does all the
// work itself and stutters, and finds no way to anywhere.
for (const [user, worker] of [
  ['shapes.ts', './worker.ts'],
  ['route.ts', './route-worker.ts'],
]) {
  const file = join(src, user),
    code = readFileSync(file, 'utf8');
  if (code.split(worker).length !== 2) throw Error(`${user} no longer names ${worker} once: update tools/bundle.mjs`);
  writeFileSync(file, code.replace(worker, worker.replace('.ts', '.js')));
}
// The library stays a file of its own: it hardly ever changes, so people keep it from one version to the next.
const library = {
  name: 'library',
  setup(b) {
    b.onResolve({ filter: /\/vendor\// }, (a) => ({ path: '../vendor/' + basename(a.path), external: true }));
  },
};
const how = {
  outdir: out,
  bundle: true,
  format: 'esm',
  target: 'es2022',
  tsconfigRaw: SETTINGS,
  minify: true,
  sourcemap: true,
  logLevel: 'warning',
  banner: { js: '// Readable code: https://github.com/cityhop-org/cityhop/tree/main/web/src' },
};
const { metafile } = await build({
  ...how,
  entryPoints: entries,
  splitting: true,
  metafile: true,
  plugins: [library],
  entryNames: '[name]',
  chunkNames: '[name]-[hash]',
});
// In one piece of its own. Shared with the game, its small parts would become files that everyone has to fetch at the start.
await build({ ...how, entryPoints: [join(src, 'route-worker.ts')] });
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
