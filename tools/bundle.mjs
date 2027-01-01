// Packs the game's code for the website: node tools/bundle.mjs <folder with src/>   (pipeline/site.py runs it on its copy)
// The browser had to fetch some 100 small files in many rounds, each round finding out what the next one needs. Now a start needs three:
//   main    main.ts, which wires it together
//   start   all that it needs at once
//   shape   what makes squares, for the page and for its worker, which cannot load the rest
// Then second.ts comes as one file, and one more for each part that loads on demand. The code in git stays as it is, and a source map
// beside every file shows it on the site. tests/js/start.test.mjs says what may be in the first three.
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { rolldown } from 'rolldown';
import { SETTINGS } from './ts.mjs';

const NOTE = '// Readable code: https://github.com/cityhop-org/cityhop/tree/main/web/src';
// The modules a file needs before it can run: what it imports, and what that imports. What it loads later with import() is not among them.
// info(id) gives {importedIds}, as Rolldown's getModuleInfo does.
export function needs(from, info, seen = new Set()) {
  for (const id of info(from)?.importedIds ?? [])
    if (!seen.has(id) && info(id)) {
      seen.add(id);
      needs(id, info, seen);
    }
  return seen;
}
// Files that start a worker, and its address in them.
const WORKERS = { 'shapes.ts': './worker.ts', 'route.ts': './route-worker.ts' };
// names: the files to begin with.
const open = (src, names) =>
  rolldown({
    input: Object.fromEntries(names.map((n) => [n, join(src, `${n}.ts`)]).filter(([, file]) => existsSync(file))),
    tsconfig: false,
    transform: { ...SETTINGS, target: 'es2022' },
    preserveEntrySignatures: false,
    plugins: [
      {
        name: 'cityhop',
        // The library stays a file of its own: it hardly ever changes, so people keep it from one version to the next.
        resolveId: (id) => (/\/vendor\//.test(id) ? { id: '../vendor/' + basename(id), external: true } : null),
        // Nothing looks inside the address of a worker. Packed, such a file ends in .js. Without this the game still runs, but does all the
        // work itself and stutters, and finds no way to anywhere.
        transform(code, id) {
          const worker = dirname(id) === src && WORKERS[basename(id)];
          if (!worker) return null;
          if (code.split(worker).length !== 2)
            throw Error(`${basename(id)} no longer names ${worker} once: update tools/bundle.mjs`);
          return { code: code.replace(worker, worker.replace('.ts', '.js')), map: null };
        },
      },
    ],
  });
const HOW = { format: 'esm', minify: true, sourcemap: true, entryFileNames: '[name].js', postBanner: NOTE };
// src: the folder of the code. Returns Rolldown's list of files, not written yet.
export async function pack(src) {
  const bundle = await open(src, ['main', 'worker']);
  const sets = {};
  // all: with the file itself, for one that is loaded with import().
  const part = (name, entry, all = false) => ({
    debugName: name,
    name(id, graph) {
      sets[name] ??= needs(join(src, entry), (m) => graph.getModuleInfo(m));
      return sets[name].has(id) || (all && id === join(src, entry)) ? name : null;
    },
  });
  const { output } = await bundle.generate({
    ...HOW,
    chunkFileNames: '[name]-[hash].js',
    codeSplitting: {
      includeDependenciesRecursively: false,
      groups: [part('shape', 'worker.ts'), part('start', 'main.ts'), part('second', 'second.ts', true)].map((g, i) => ({
        ...g,
        priority: 9 - i,
      })),
    },
  });
  return output;
}
// The worker that finds the way comes in one piece of its own. Packed with the game, its small parts would be shared with the start, which
// everyone waits for.
export const packRoute = async (src) => (await (await open(src, ['route-worker'])).generate(HOW)).output;
// The files a packed file needs at once.
export const files = (output, name) => [
  ...needs(name, (n) => {
    const f = output.find((o) => o.fileName === n);
    return f && { importedIds: f.imports };
  }),
];
if (import.meta.main) {
  const src = realpathSync(join(process.argv[2], 'src')), // Rolldown names files by their real place
    output = [...(await pack(src)), ...(await packRoute(src))];
  rmSync(src, { recursive: true });
  mkdirSync(src);
  for (const f of output) writeFileSync(join(src, f.fileName), f.type === 'chunk' ? f.code : f.source);
  // What main.js needs at once, one per line, for the page to ask for together with it.
  console.log(files(output, 'main.js').join('\n'));
  console.error(`${output.filter((f) => f.type === 'chunk').length} files of code`);
}
