// Are the files with the main roads good? Reads each as the game does, and drives three trips in its county twice: as the game does, over
// the main roads and the small streets around both ends, and over every street of the county. Both have to take as long.
// node tools/roads-check.mjs <folder with *.roads.json.gz> <folder with *.ways.pack> [county code ...]. Prints a line where something is wrong.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { driver } from '../web/src/drive.ts';
import { saved } from '../web/src/read.ts';
import { graphOf, metresFrom, ways } from '../web/src/route-graph.ts';
import { isRoads, isWaysSquare, partOf } from '../web/src/ways-file.ts';
import { streetsOf } from './ways-read.mjs';

const [roads, folder, ...only] = process.argv.slice(2);
if (!folder) throw Error('Which folders? node tools/roads-check.mjs <roads> <ways> [county code ...]');
const TRIPS = 3,
  OFF = 0.1, // a trip may take this much longer or shorter
  DEGREE = 111195,
  codes = only.length
    ? only
    : readdirSync(folder)
        .filter((n) => n.endsWith('.ways.pack'))
        .map((n) => n.slice(0, 5))
        .sort();
const json = (zipped) => JSON.parse(gunzipSync(zipped)),
  buffer = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
// The same made-up places each time a county is checked.
let seed = 1,
  driven = 0;
const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
async function check(code) {
  const path = join(roads, `${code}.roads.json.gz`);
  if (!existsSync(path)) return ['there is no file'];
  const file = readFileSync(path),
    main = saved(isRoads, json(file));
  if (!main) return ['the game refuses it'];
  const { index, parts } = streetsOf(join(folder, `${code}.ways`)),
    pack = readFileSync(join(folder, `${code}.ways.pack`)),
    whole = graphOf(parts),
    open = [...whole.use.keys()].filter((p) => (whole.use[p] & 3) === 3 && !(whole.use[p] & 32)),
    wrong = [];
  if (String(main.origin) !== String(index.origin)) return ['it has another origin than the streets'];
  if (!main.to.length) return open.length > 2000 ? ['no main road in it'] : [];
  const here = ([x, y]) => {
    const [lat, lon] = index.origin;
    return [lat + y / DEGREE, lon + x / (DEGREE * Math.cos((lat * Math.PI) / 180))];
  };
  const drive = driver(
    {
      national: async () => ({ boxes: { [code]: [-18000, -9000, 18000, 9000] } }),
      roads: async () => buffer(file),
      index: async () => index,
      square: async (_, { at, bytes }) => buffer(pack.subarray(at, at + bytes)),
    },
    async (q) => {
      const all = [];
      for (const { square, get } of q.pieces) {
        const got = json(Buffer.from(await get()));
        all.push(square ? partOf(square.head, [square.i, square.j], saved(isWaysSquare, got)) : saved(isRoads, got));
      }
      const g = graphOf(all, q.origin),
        at = (p) => metresFrom(g.origin, p);
      return ways(g, q.by, at(q.from), q.to.map(at), q.most);
    },
  );
  seed = 1 + +code;
  for (let n = 0; n < TRIPS && open.length; n++) {
    const [a, b] = [0, 0].map(() => whole.a[open[random(open.length)]]).map((k) => here([whole.x[k], whole.y[k]])),
      [full] = ways(whole, 'drive', metresFrom(whole.origin, a), [metresFrom(whole.origin, b)]),
      quick = await drive({ at: a, county: code }, { at: b, county: code }),
      where = `from ${a.map((v) => v.toFixed(4))} to ${b.map((v) => v.toFixed(4))}`;
    if (!full || quick?.far) continue; // an island, or too far for the game
    driven++;
    if (!quick?.seconds) wrong.push(`no way ${where}, ${Math.round(full.seconds)} s over all streets`);
    else if (Math.abs(quick.seconds - full.seconds) > Math.max(60, full.seconds * OFF))
      wrong.push(`${Math.round(quick.seconds)} s and not ${Math.round(full.seconds)} ${where}`);
  }
  return wrong;
}
const sizes = [];
let bad = 0;
for (const code of codes) {
  const path = join(roads, `${code}.roads.json.gz`),
    wrong = await check(code).catch((e) => [String(e)]);
  if (existsSync(path)) sizes.push([statSync(path).size, code]);
  if (wrong.length) {
    bad++;
    console.log(`${code}: ${wrong.join('; ')}`);
  }
}
sizes.sort((a, b) => b[0] - a[0]);
console.log(
  `${sizes.length} files for ${codes.length} counties, ${(sizes.reduce((n, [s]) => n + s, 0) / 1e6).toFixed(1)} MB. Largest: ${sizes
    .slice(0, 5)
    .map(([s, c]) => `${c} ${(s / 1e3).toFixed(0)} KB`)
    .join(', ')}. ${driven} trips driven, ${bad} counties to look at.`,
);
if (bad) process.exitCode = 1;
