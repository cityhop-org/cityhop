// The street files of a county as one list of squares, read as the route worker reads them.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { isWaysIndex, isWaysSquare, partOf, squaresAround } from '../web/src/ways-file.ts';
import { saved } from '../web/src/read.ts';

// path: without .pack and .json.gz. Throws where the game would refuse something.
export function streetsOf(path) {
  const index = saved(isWaysIndex, JSON.parse(gunzipSync(readFileSync(`${path}.json.gz`)))),
    pack = readFileSync(`${path}.pack`);
  if (!index) throw Error(`${path}: the index is refused`);
  const places = squaresAround(index, [0, 0], Infinity),
    parts = places.map(({ i, j, at, bytes }) => {
      const square = saved(isWaysSquare, JSON.parse(gunzipSync(pack.subarray(at, at + bytes)))),
        part = square && partOf(index, [i, j], square);
      if (!part) throw Error(`${path}: square ${i}_${j} is refused`);
      return part;
    });
  return { index, places, parts, bytes: pack.length };
}
