// Stops with a clear message on a Node too old to run our .ts files. First import of each tool that loads them, and make asks it too.
import { readFileSync } from 'node:fs';

const need = parseInt(
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).engines.node.slice(2),
);
if (parseInt(process.versions.node) < need) {
  console.error(`
Cityhop needs Node ${need} or newer. This is Node ${process.versions.node}.

  With fnm:       fnm install ${need} && fnm use ${need}
  With nvm:       nvm install ${need} && nvm use ${need}
  With neither:   https://nodejs.org/en/download
`);
  process.exit(1);
}
