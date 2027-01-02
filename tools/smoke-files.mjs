// Which browser tests run where on GitHub: node tools/smoke-files.mjs mac|a|b|c|d      prints their files. Used by .github/workflows/tests.yml.
// Linux machines are free at once and have no graphics chip: some three pictures a second in a county, one in New York. That is enough for
// cards, lists, texts and counts, one file at a time: with two at once some run out of time. Everything else needs one of the few Macs: rides, walls, county lines, and whatever has little time.
// A file that is not named here runs on the Mac, so a new one is never missed.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
export const LINUX = {
  a: ['home-card'],
  b: ['drive', 'saved'],
  c: ['fits', 'flats', 'nyc', 'fountains', 'landmarks'],
  d: ['small-map', 'still', 'start'],
};
const DIR = 'tests/smoke';
export function filesFor(where, all) {
  const linux = Object.values(LINUX).flat(),
    wanted = where === 'mac' ? all.filter((n) => !linux.includes(n)) : LINUX[where];
  if (!wanted?.length) throw Error(`No tests for "${where}"`);
  const gone = linux.filter((n) => !all.includes(n));
  if (gone.length) throw Error(`There is no ${DIR}/${gone[0]}.test.mjs any more`);
  return wanted.map((n) => `${DIR}/${n}.test.mjs`);
}
export const allTests = () =>
  readdirSync(join(import.meta.dirname, '..', DIR))
    .filter((f) => f.endsWith('.test.mjs'))
    .map((f) => f.slice(0, -'.test.mjs'.length))
    .sort();
if (import.meta.main) console.log(filesFor(process.argv[2], allTests()).join('\n'));
