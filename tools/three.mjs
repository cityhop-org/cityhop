// Makes web/vendor/three.module.min.js: three.js with only the parts our code names. The whole of it is a third larger, and every visitor
// downloads and reads it before the first picture. node tools/three.mjs, or make three, after using a new part of it or raising its version.
// tests/js/vendor.test.mjs says so when that was forgotten.
import { globSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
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
// Parts of the renderer that are always in it, for things Cityhop has none of: headsets, reflections, cast shadows and bodies that change
// shape. Each is replaced by the little that the rest of the renderer asks of it. Needed after all? Take it off this list.
const WITHOUT = {
  'webxr/WebXRManager.js': `export class WebXRManager {
    enabled = false; isPresenting = false; cameraAutoUpdate = false;
    addEventListener() {} removeEventListener() {} setAnimationLoop() {} dispose() {}
    hasDepthSensing() { return false; } getEnvironmentBlendMode() { return 'opaque'; }
  }`,
  'webgl/WebGLCubeMaps.js': 'export const WebGLCubeMaps = function () { return { get: (t) => t, dispose() {} }; };',
  'webgl/WebGLCubeUVMaps.js': 'export const WebGLCubeUVMaps = function () { return { get: (t) => t, dispose() {} }; };',
  'webgl/WebGLMorphtargets.js': 'export const WebGLMorphtargets = function () { return { update() {} }; };',
  'webgl/WebGLShadowMap.js':
    'export const WebGLShadowMap = function () { return { enabled: false, autoUpdate: false, needsUpdate: false, type: 1, render() {} }; };',
};
// The materials our code uses, by the name of their shader. The others, and the pieces of shader only they have, stay out.
const SHADERS = ['basic', 'lambert', 'points', 'sprite'];
// What a shader is told when there is such a thing: a map for bumps or baked light, a reflection, a shadow, a skeleton. It never is here.
const NEVER =
  /^(USE_(ENVMAP|SHADOWMAP|MORPH\w*|SKINNING|BATCHING\w*|BUMPMAP|NORMALMAP\w*|DISPLACEMENTMAP|SPECULARMAP|AOMAP|LIGHTMAP|CLEARCOAT\w*|IRIDESCENCE\w*|SHEEN\w*|TRANSMISSION|ROUGHNESSMAP|METALNESSMAP|GRADIENTMAP|ANISOTROPY)|ENVMAP_TYPE_\w+|NUM_CLIPPING_PLANES|NUM_SPOT_LIGHT_COORDS|MORPHTARGETS_COUNT|STANDARD|PHYSICAL)$/;
// Whether a piece of shader says nothing at all without them: all of it stands between an #if about such a thing and its #endif, and there is
// no #else. One that says anything more stays whole. Every condition has to be one of NEVER alone, or several joined by "or".
export function idle(text) {
  let depth = 0,
    some = false;
  for (const line of text
    .replace(/\/\*[^]*?\*\//g, '')
    .split('\n')
    .map((l) => l.replace(/\/\/.*$/, '').trim())) {
    if (!line) continue;
    some = true;
    if (/^#\s*if/.test(line)) {
      if (!depth++) {
        if (/^#\s*ifndef|!|&&/.test(line)) return false;
        const names = (line.replace(/^#\s*if(def)?/, '').match(/[A-Za-z_]\w*/g) ?? []).filter((n) => n !== 'defined');
        if (!names.length || !names.every((n) => NEVER.test(n))) return false;
      }
    } else if (/^#\s*endif/.test(line)) depth--;
    else if (!depth || (depth === 1 && /^#\s*el/.test(line))) return false;
  }
  return some && !depth;
}
// Cuts a piece out of a file of the library, and stops when it is not what it was.
function cut(code, from, to, put) {
  const a = code.indexOf(from),
    b = code.indexOf(to, a);
  if (a < 0 || b < 0 || code.indexOf(from, a + 1) >= 0)
    throw Error(`three.js has changed near "${from}": update tools/three.mjs`);
  return code.slice(0, a) + put + code.slice(b);
}
const LIB = realpathSync(join(ROOT, 'node_modules/three/src/renderers')) + '/';
// The names of the pieces of shader that are reached from some.
function pieces(names, all, seen = new Set()) {
  for (const n of names)
    if (!seen.has(n)) {
      if (!(n in all)) throw Error(`three.js has no piece of shader called ${n}`);
      seen.add(n);
      pieces(
        [...all[n].matchAll(/#include <(\w+)>/g)].map((m) => m[1]),
        all,
        seen,
      );
    }
  return seen;
}
const CHANGES = {
  'shaders/ShaderLib.js': (code) => {
    let out = cut(code, 'ShaderLib.physical = {', 'export {', '');
    for (const [, name] of code.matchAll(/^\t(\w+): \{$/gm))
      if (!SHADERS.includes(name)) out = out.replace(new RegExp(`^\\t${name}: \\{\\n[^]*?^\\t\\}(,|$)`, 'm'), '');
    return out;
  },
  'shaders/ShaderChunk.js': (code) => {
    const all = whole.ShaderChunk,
      keep = pieces(
        [
          ...SHADERS.flatMap((s) => [s, `mesh${s}`].filter((n) => `${n}_vert` in all)).flatMap((n) => [
            `${n}_vert`,
            `${n}_frag`,
          ]),
          // Some the renderer adds by itself, such as how colors reach the screen.
          ...globSync('webgl/*.js', { cwd: LIB }).flatMap((f) =>
            [...readFileSync(LIB + f, 'utf8').matchAll(/ShaderChunk\[ *'(\w+)' *\]/g)].map((m) => m[1]),
          ),
        ],
        all,
      );
    return code.replace(/^\t(\w+): .*?,?$/gm, (line, name) => {
      if (!keep.has(name)) return '';
      return idle(all[name]) ? `\t${name}: '',` : line;
    });
  },
  // Our sky is one colour.
  'webgl/WebGLBackground.js': (code) =>
    cut(code, 'function addToRenderList(', 'function setClear(', 'function addToRenderList() {}\n'),
};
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
              : id.startsWith(LIB) && Object.hasOwn(WITHOUT, id.slice(LIB.length))
                ? WITHOUT[id.slice(LIB.length)]
                : null,
          transform: (code, id) => (id.startsWith(LIB) && CHANGES[id.slice(LIB.length)]?.(code)) || null,
        },
      ],
    }),
    { output } = await bundle.generate({ format: 'esm', minify: true, comments: false });
  const note = `// three.js r${whole.REVISION}, MIT, Copyright 2010-2024 Three.js Authors. Only what Cityhop uses, made by tools/three.mjs.\n`;
  writeFileSync(OUT, note + output[0].code);
  console.log(`${used().length} parts, ${Math.round(output[0].code.length / 1e3)} KB`);
}
