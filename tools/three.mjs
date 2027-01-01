// Makes web/vendor/three.module.min.js: three.js with only the parts our code names. The whole of it is a third larger, and every visitor
// downloads and reads it before the first picture. node tools/three.mjs, or make three, after using a new part of it or raising its version.
// tests/js/vendor.test.mjs says so when that was forgotten.
import { globSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as whole from 'three';
import { rolldown } from 'rolldown';

const ROOT = join(import.meta.dirname, '..'),
  OUT = join(ROOT, 'web/vendor/three.module.min.js'),
  LIST = '\0list';
// What the code takes from it: T.Mesh and the like. Names that are only types are in no list of the library.
export const used = () =>
  [
    ...new Set(
      globSync('web/src/**/*.ts', { cwd: ROOT }).flatMap((f) =>
        [...readFileSync(join(ROOT, f), 'utf8').matchAll(/\bT\.([A-Z]\w*)/g)].map((m) => m[1]),
      ),
    ),
  ]
    .filter((n) => n in whole)
    .sort();
if (import.meta.main) {
  const bundle = await rolldown({
      input: LIST,
      // Its files do nothing by themselves but make what they export, so what nobody names can go.
      treeshake: { moduleSideEffects: false },
      plugins: [
        {
          name: 'list',
          resolveId: (id) => (id === LIST ? id : null),
          load: (id) =>
            id === LIST
              ? `export { ${used().join(', ')} } from '${join(ROOT, 'node_modules/three/src/Three.js')}';`
              : null,
        },
      ],
    }),
    { output } = await bundle.generate({ format: 'esm', minify: true, comments: false });
  const note = `// three.js r${whole.REVISION}, MIT, Copyright 2010-2024 Three.js Authors. Only what Cityhop uses, made by tools/three.mjs.\n`;
  writeFileSync(OUT, note + output[0].code);
  console.log(`${used().length} parts, ${Math.round(output[0].code.length / 1e3)} KB`);
}
