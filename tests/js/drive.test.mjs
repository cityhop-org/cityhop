// Trips by car: which counties they may lead through, what is fetched, how long they take, and what is said about them.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { driver, rushOf, straight, through } from '../../web/src/drive.ts';
import { ABOUT, aboutRush, between, lasting, mapLink, wordsOf } from '../../web/src/drive-words.ts';
import { isCommute } from '../../web/src/commute-file.ts';
import { graphOf, metresFrom, ways } from '../../web/src/route-graph.ts';
import { USE, isRoads, isWaysIndex, isWaysSquare, partOf } from '../../web/src/ways-file.ts';
import { saved } from '../../web/src/read.ts';

const root = (p) => new URL(`../../${p}`, import.meta.url).pathname,
  json = (b) => JSON.parse(gunzipSync(b)),
  bytes = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
  national = json(readFileSync(root('web/commute.json.gz')));

test('the file for the whole US is sound', () => {
  assert.ok(isCommute(national));
  assert.ok(Object.keys(national.boxes).length > 3100);
  const [west, south, east, north] = national.boxes['13121'];
  assert.ok(west < -8430 && east > -8430 && south < 3380 && north > 3380, 'Atlanta lies in Fulton County');
  assert.equal(isCommute({ ...national, rush: { ...national.rush, counties: { 13121: 99 } } }), false);
});

// Four counties side by side, each a degree wide, and one far to the north.
const boxes = {
    1: [0, 0, 100, 100],
    2: [100, 0, 200, 100],
    3: [200, 0, 300, 100],
    4: [300, 0, 400, 100],
    9: [0, 900, 400, 1000],
  },
  place = (lat, lon, county) => ({ at: [lat, lon], county });
test('a trip may lead through the counties on its way, and none far from it', () => {
  assert.deepEqual(through(boxes, place(0.5, 0.5, '1'), place(0.5, 2.5, '3')), ['1', '3', '2']);
  assert.deepEqual(through(boxes, place(0.5, 0.5, '1'), place(0.52, 0.5, '1')), ['1']);
  assert.deepEqual(
    through(boxes, place(0.5, 0.97, '1'), place(0.5, 0.9, '1')),
    ['1', '2'],
    'the one next door, close by',
  );
  const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`c${i}`, [0, 0, 100, 100]]));
  assert.ok(through(many, place(0.5, 0.5, 'c0'), place(0.5, 0.6, 'c1')).length <= 14);
});

// The real pieces of two places across a county line, see tests/fixtures/ways. asked: what was fetched.
const FILES = root('tests/fixtures/ways/');
function real(change = {}, answer = null) {
  const asked = [],
    read = (name) => {
      asked.push(name);
      return existsSync(FILES + name) ? readFileSync(FILES + name) : null;
    };
  const source = {
    national: async () => national,
    roads: async (code) => {
      const b = read(`${code}.roads.json.gz`);
      return b && bytes(b);
    },
    index: async (code) => {
      const b = read(`${code}.ways.json.gz`);
      return b && saved(isWaysIndex, json(b));
    },
    square: async (code, { at, bytes: n }) => bytes(readFileSync(`${FILES}${code}.ways.pack`).subarray(at, at + n)),
    ...change,
  };
  const ask = async (q) => {
    const parts = [];
    for (const { square, get } of q.pieces) {
      const file = json(Buffer.from(await get()));
      parts.push(square ? partOf(square.head, [square.i, square.j], saved(isWaysSquare, file)) : saved(isRoads, file));
    }
    const g = graphOf(parts, q.origin);
    return ways(
      g,
      q.by,
      metresFrom(g.origin, q.from),
      q.to.map((t) => metresFrom(g.origin, t)),
      q.most,
    );
  };
  return { asked, drive: driver(source, answer ?? ask) };
}
const { trips } = JSON.parse(readFileSync(FILES + 'trips.json')),
  byCar = trips.filter((t) => t[0] === 'drive');
test('20 real trips, half of them across a county line, take about as long as OSRM says', async () => {
  const { drive } = real(),
    off = [];
  for (const [, a, b, lat, lon, toLat, toLon, seconds] of byCar) {
    // The trip file names the county of the start first. Its other one is where half of them end.
    const ends = await Promise.all([a, b].map((c) => drive(place(lat, lon, a), place(toLat, toLon, c))));
    off.push(Math.min(...ends.map((d) => Math.abs((d?.seconds ?? Infinity) / seconds - 1))));
  }
  assert.ok(off.filter((v) => v <= 0.25).length >= 18, off.map((v) => v.toFixed(2)).join(' '));
});
const [, A, B, ...SPOTS] = byCar[0],
  HOME = place(SPOTS[0], SPOTS[1], A),
  WORK = place(SPOTS[2], SPOTS[3], B);
test('no file is asked for that is far from the trip, and nothing for one that is too far', async () => {
  const { asked, drive } = real();
  await drive(HOME, WORK);
  assert.ok(asked.includes(`${A}.roads.json.gz`) && asked.includes(`${B}.roads.json.gz`));
  assert.ok(new Set(asked.map((n) => n.slice(0, 5))).size < 8, asked.join());
  const silent = real();
  assert.deepEqual(await silent.drive(HOME, place(34.05, -118.24, '06037')), { far: true });
  assert.deepEqual(silent.asked, []);
});
test('a county on the way without a file leaves a hole, and the trip goes around it', async () => {
  const more = { ...national, boxes: { ...national.boxes, 99999: national.boxes[A] } },
    { asked, drive } = real({ national: async () => more });
  assert.ok((await drive(HOME, WORK)).seconds > 0);
  assert.ok(asked.includes('99999.roads.json.gz'));
});
// In the middle of Irvine all streets close by are private ones that lead nowhere. They are only left for others when the whole network was
// searched, and a limit of six hours stopped that at eleven slow tracks in the desert: "No way by road".
test('a place among streets that lead nowhere is reached from a bit further off, however slow some far track is', async () => {
  const [, from, to, a, b] = byCar[0],
    origin = [a, b],
    both = USE.car | USE.carBack,
    // A street of 3 km, one of its own 300 m beside its end, and a track of 300 km.
    g = graphOf(
      [
        {
          origin,
          kinds: ['residential'],
          roads: [[0, 0]],
          size: 1024,
          x: [0, 0, 3000, 0, 200],
          y: [0, 300000, -300000, 300, 0],
          from: [0, 0, 3],
          to: [1, 2, 1],
          more: [0, 0, 0],
          road: [0, 0, 0],
          use: [both, both, both],
          seam: [[], []],
          edge: [],
        },
      ],
      origin,
    ),
    ask = async (q) =>
      ways(
        g,
        q.by,
        metresFrom(origin, q.from),
        q.to.map((t) => metresFrom(origin, t)),
        q.most,
      ),
    place = [a + 310 / 111195, b + 3100 / (111195 * Math.cos((a * Math.PI) / 180))],
    way = await real({}, ask).drive({ at: origin, county: from }, { at: place, county: to });
  assert.ok(way?.metres > 3200 && way.metres < 3500, JSON.stringify(way));
});
// Of 9,146 trips in all counties 341 took too long and 174 had no way: in the country the small road between two places was left out.
test('small streets half way count when both places are close together, and far ones when there is no way', async () => {
  const origin = [38, -99],
    at = (km) => [38, -99 + (km * 1000) / (111195 * Math.cos((38 * Math.PI) / 180))],
    squares = [0, 8, 16, 30], // km east of the home
    asked = [],
    { drive } = real(
      {
        national: async () => ({ ...national, boxes: { 20135: [-10100, 3700, -9800, 3900] } }),
        roads: async () => new ArrayBuffer(0),
        index: async () => ({
          origin,
          kinds: [],
          roads: [],
          size: 1000,
          i: squares.map((v, n) => v - (squares[n - 1] ?? 0)),
          j: squares.map(() => 0),
          bytes: squares.map(() => 1000),
        }),
      },
      async ({ pieces }) => {
        asked.push(pieces.flatMap((p) => p.square?.i ?? []).sort((a, b) => a - b));
        return [null];
      },
    ),
    home = { at: origin, county: '20135' };
  assert.deepEqual(await drive(home, { at: at(16), county: '20135' }), { far: false });
  assert.deepEqual(asked, [[0, 8, 16], [0, 8, 16], squares]);
});
test('without the roads of one of both counties nobody can say', async () => {
  const roads = async (code) => (code === B ? null : new ArrayBuffer(1));
  assert.equal(await real({ roads }).drive(HOME, WORK), null);
  assert.equal(await real({ index: async () => null }).drive(HOME, WORK), null);
});
test('the rush hour is that of the place, else that of the home', () => {
  const [name] = national.rush.areas[national.rush.counties['13121']];
  assert.equal(name, 'Atlanta, GA');
  assert.equal(rushOf(national, '13121', '36029').name, 'Buffalo, NY');
  assert.equal(rushOf(national, '13121', '20135').name, 'Atlanta, GA');
  assert.equal(rushOf(national, '20135', '20135'), null);
  assert.equal(rushOf(national, '20135', 'constructor'), null);
});
test('metres in a straight line', () => {
  assert.ok(Math.abs(straight([33.749, -84.388], [34.0537, -118.2428]) / 3.11e6 - 1) < 0.03);
});

const rush = { name: 'Atlanta, GA', usual: 1.32, bad: 2.13, when: 'July to September 2026' };
test('a trip in words', () => {
  assert.deepEqual(wordsOf({ drive: { seconds: 1130, metres: 9000 }, rush }), {
    big: '19 min',
    more: 'Rush hour 25\u201340 min',
  });
  assert.deepEqual(wordsOf({ drive: { seconds: 1130, metres: 9000 }, rush: null }), { big: '19 min', more: '' });
  assert.equal(wordsOf({ drive: { seconds: 20, metres: 60 }, rush }).big, 'here');
  assert.equal(wordsOf({ drive: undefined, rush: null }).big, '\u2026');
  assert.match(wordsOf({ drive: null, rush: null }).more, /No road data/);
  assert.match(wordsOf({ drive: { far: true }, rush: null }).more, /Too far/);
  assert.match(wordsOf({ drive: { far: false }, rush: null }).more, /No way/);
});
test('times from an hour on are in hours', () => {
  assert.deepEqual([59, 60, 80, 125].map(lasting), ['59 min', '1 h', '1 h 20', '2 h 5']);
  assert.deepEqual([between(21, 29), between(50, 80), between(7, 7)], ['21\u201329 min', '50\u201380 min', '7 min']);
});
test('long ranges are as short as they go', () => {
  assert.equal(between(95, 125), '1h35\u20132h05');
});
test('it says what the times are, and the link to live traffic holds no more than the two spots', () => {
  assert.match(ABOUT, /without traffic/);
  assert.match(aboutRush(rush), /all of Atlanta.*Federal Highway Administration, July to September 2026/);
  const u = new URL(mapLink([33.749, -84.388], [34, -84.123456789]));
  assert.equal(u.origin + u.pathname, 'https://www.google.com/maps/dir/');
  assert.deepEqual(Object.fromEntries(u.searchParams), {
    api: '1',
    origin: '33.74900,-84.38800',
    destination: '34.00000,-84.12346',
    travelmode: 'driving',
  });
});
