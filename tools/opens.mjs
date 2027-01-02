// Can the game open these map files? Uses the game's own checks. pipeline/live.py asks this before an upload.
// In: a JSON list of [kind, file, its pack or null]. Out: a JSON list of [file, what is wrong], empty when all is well.
import './need-node.mjs';
import { closeSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import * as f from '../web/src/formats.ts';
import { isDistricts } from '../web/src/districts.ts';
import { isFacts, isPiece } from '../web/src/home-facts.ts';
import { isOriginsFile } from '../web/src/origins-file.ts';
import { isPartsFile } from '../web/src/parts-file.ts';
import { isEthnicity, isPeople } from '../web/src/people.ts';
import { saved } from '../web/src/read.ts';
import { isFire, isFlood } from '../web/src/risk-files.ts';
import { isZones } from '../web/src/school-zones.ts';
import { isRoads, isWaysIndex, isWaysSquare } from '../web/src/ways-file.ts';

const PIECES = 5; // of one pack: a few are enough to see that list and pack belong together
// Three places say where it lies; what may follow, such as a fingerprint, does not.
const slices = (table) => Object.values(table ?? {}).map((s) => s.slice(0, 3));
// kind: [the check of the file, where its pieces lie in the pack as [first byte, bytes, more bytes], the check of a piece]
const KINDS = {
  map: [f.isCounty, (d) => slices(d.squares), f.isSquare],
  find: [f.isFind],
  around: [f.isAround],
  photo: [f.isPhotosFile, (d) => slices(d.squares)], // colours and a picture, no JSON
  water: [f.isWaterFile],
  addr: [f.isHouses],
  points: [f.isPointsFile, (d) => slices(d.pieces), f.isExactPiece],
  objects: [f.isObjects],
  roofs: [f.isRoofsFile],
  origins: [isOriginsFile],
  near: [f.isNear],
  schools: [f.isSchools],
  districts: [isDistricts],
  zones: [isZones],
  flood: [isFlood],
  fire: [isFire],
  people: [isPeople],
  ethnicity: [isEthnicity],
  gates: [f.isGates],
  parts: [isPartsFile],
  trees: [f.isScanFile, (d) => slices(d.squares).map(([at, n]) => [at, n]), f.isTreeLists],
  ways: [
    isWaysIndex,
    (d) => {
      let at = 0;
      return d.bytes.map((n) => [(at += n) - n, n]);
    },
    isWaysSquare,
  ],
  roads: [isRoads],
  sold: [f.isSoldFile],
  facts: [isFacts, (d) => slices(d.squares).map(([at, n]) => [at, n]), isPiece],
};
// What the game would use of it. It leaves out single bad records, but a file that loses half of itself that way is no good.
function open(body, is) {
  const text = gunzipSync(body).toString(),
    whole = JSON.parse(text),
    used = saved(is, whole);
  if (used === undefined) throw Error('is not in the format the game knows');
  if (used !== whole && JSON.stringify(used).length < JSON.stringify(whole).length / 2)
    throw Error('has more parts the game would leave out than it would use');
  return used;
}
function look(kind, file, pack) {
  if (!Object.hasOwn(KINDS, kind)) throw Error(`is of a kind nobody can check. Add "${kind}" to tools/opens.mjs`);
  const [is, where, isPart] = KINDS[kind],
    list = open(readFileSync(file), is);
  if (!where) return;
  const all = where(list),
    { size } = statSync(pack);
  if (all.some(([at, ...bytes]) => at + bytes.reduce((a, b) => a + b, 0) > size))
    throw Error('speaks of more than its pack holds');
  if (!isPart) return;
  const some = all.filter((_, i) => i % Math.ceil(all.length / PIECES) === 0 || i === all.length - 1),
    from = openSync(pack, 'r');
  try {
    for (const [at, n] of some) {
      const piece = Buffer.alloc(n);
      readSync(from, piece, 0, n, at);
      open(piece, isPart);
    }
  } finally {
    closeSync(from);
  }
}
const wrong = [];
for (const [kind, file, pack] of JSON.parse(readFileSync(0, 'utf8')))
  try {
    look(kind, file, pack);
  } catch (e) {
    wrong.push([file, e.message]);
  }
console.log(JSON.stringify(wrong));
