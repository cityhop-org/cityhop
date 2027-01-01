// The game in a folder that any web server can hand out, for `make share`: packed code, and links to the rest of web/.
// node tools/share.mjs <folder>, which is emptied first.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const WEB = join(import.meta.dirname, '../web'),
  out = resolve(process.argv[2]);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const n of readdirSync(WEB)) if (n !== 'src' && n !== 'index.html') symlinkSync(join(WEB, n), join(out, n));
cpSync(join(WEB, 'src'), join(out, 'src'), { recursive: true });
execFileSync('node', [join(import.meta.dirname, 'bundle.mjs'), out], { stdio: 'ignore' });
writeFileSync(
  join(out, 'index.html'),
  readFileSync(join(WEB, 'index.html'), 'utf8').replace('src="src/main.ts"', 'src="src/main.js"'),
);
