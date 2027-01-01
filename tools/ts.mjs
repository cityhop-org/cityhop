// Browsers cannot run TypeScript, so what we serve on this computer goes through here first: the types are taken out, nothing else.
// tsc checks the types (make lint). For the website tools/bundle.mjs does this while it packs.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';

// Said here and not left to tsconfig.json, which esbuild looks for beside the code: the packed copy may lie in another folder.
// Without it, esbuild would also drop an import that looks unused, and with it what that file does when it loads.
export const SETTINGS = { compilerOptions: { verbatimModuleSyntax: true, target: 'esnext' } };

// map: also say where each line came from, so that the browser's developer tools show the real file.
export const plain = (file, map = false) =>
  transformSync(readFileSync(file, 'utf8'), {
    loader: 'ts',
    target: 'esnext',
    tsconfigRaw: SETTINGS,
    sourcefile: basename(file),
    sourcemap: map && 'inline',
  }).code;
// For a web server: any file, ready to send.
export const read = (file, map) => (file.endsWith('.ts') ? Buffer.from(plain(file, map)) : readFileSync(file));

// For Node before 22.18, see run-ts.mjs.
export const load = (url, context, next) =>
  url.startsWith('file:') && url.endsWith('.ts')
    ? { format: 'module', shortCircuit: true, source: plain(fileURLToPath(url), true) }
    : next(url, context);
