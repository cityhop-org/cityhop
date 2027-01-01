// Browsers cannot run TypeScript, so what we serve on this computer goes through here first: the types are taken out, nothing else.
// tsc checks the types (make lint). For the website tools/bundle.mjs does this while it packs.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { transformSync } from 'rolldown/utils';

// Only types are taken out. An import that looks unused stays, and with it what that file does when it loads.
export const SETTINGS = { target: 'esnext', typescript: { onlyRemoveTypeImports: true } };

// map: also say where each line came from, so that the browser's developer tools show the real file.
export function plain(file, map = false) {
  const {
    code,
    map: lines,
    errors,
  } = transformSync(basename(file), readFileSync(file, 'utf8'), {
    ...SETTINGS,
    lang: 'ts',
    tsconfig: false,
    sourcemap: map,
  });
  if (errors.length) throw Error(errors.map((e) => e.message).join('\n'));
  if (!map) return code;
  const text = Buffer.from(JSON.stringify(lines)).toString('base64');
  return `${code}\n//# sourceMappingURL=data:application/json;base64,${text}`;
}
// For a web server: any file, ready to send.
export const read = (file, map) => (file.endsWith('.ts') ? Buffer.from(plain(file, map)) : readFileSync(file));
