// Packs the game's code for the website: node tools/bundle.mjs <folder with src/>   (pipeline/site.py runs it on its copy)
// The browser had to fetch some 100 small files in many rounds, each round finding out what the next one needs. Now a start needs three:
//   main    main.ts, which wires it together
//   start   all that it needs at once
//   shape   what makes squares, for the page and for its worker, which cannot load the rest
// Then second.ts comes as one file, and one more for each part that loads on demand. The code in git stays as it is, and a source map
// beside every file shows it on the site. tests/js/start.test.mjs says what may be in the first three.
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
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
// src: the folder of the code. Returns Rolldown's list of files, not written yet.
export async function pack(src) {
  const at = (name) => join(src, name),
    shapes = at('shapes.ts');
  const bundle = await rolldown({
    input: Object.fromEntries(
      ['main', 'worker'].filter((n) => existsSync(at(`${n}.ts`))).map((n) => [n, at(`${n}.ts`)]),
    ),
    tsconfig: false,
    transform: { ...SETTINGS, target: 'es2022' },
    preserveEntrySignatures: false,
    plugins: [
      {
        name: 'cityhop',
        // The library stays a file of its own: it hardly ever changes, so people keep it from one version to the next.
        resolveId: (id) => (/\/vendor\//.test(id) ? { id: '../vendor/' + basename(id), external: true } : null),
        // Nothing looks inside the address of the worker. Packed, that file is called worker.js. Without this the game still runs, but does
        // all the work itself and stutters.
        transform(code, id) {
          if (id !== shapes) return null;
          if (code.split('./worker.ts').length !== 2)
            throw Error('shapes.ts no longer names ./worker.ts once: update tools/bundle.mjs');
          return { code: code.replace('./worker.ts', './worker.js'), map: null };
        },
      },
    ],
  });
  const sets = {};
  // all: with the file itself, for one that is loaded with import().
  const part = (name, entry, all = false) => ({
    debugName: name,
    name(id, graph) {
      sets[name] ??= needs(at(entry), (m) => graph.getModuleInfo(m));
      return sets[name].has(id) || (all && id === at(entry)) ? name : null;
    },
  });
  const { output } = await bundle.generate({
    format: 'esm',
    minify: true,
    sourcemap: true,
    entryFileNames: '[name].js',
    chunkFileNames: '[name]-[hash].js',
    postBanner: NOTE,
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
// The files a packed file needs at once.
export const files = (output, name) => [
  ...needs(name, (n) => {
    const f = output.find((o) => o.fileName === n);
    return f && { importedIds: f.imports };
  }),
];
if (import.meta.main) {
  const src = realpathSync(join(process.argv[2], 'src')), // Rolldown names files by their real place
    output = await pack(src);
  rmSync(src, { recursive: true });
  mkdirSync(src);
  for (const f of output) writeFileSync(join(src, f.fileName), f.type === 'chunk' ? f.code : f.source);
  // What main.js needs at once, one per line, for the page to ask for together with it.
  console.log(files(output, 'main.js').join('\n'));
  console.error(`${output.filter((f) => f.type === 'chunk').length} files of code`);
}
