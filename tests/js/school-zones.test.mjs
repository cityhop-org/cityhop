// School zones: which school a home belongs to, when a level has no school of its own, when families choose, and how close the next zone is.
// Made-up squares of a kilometre, and New York's own file.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { brief, CHOICE, isZones, shortName, readZones, zoneAreas, zonedFor } from '../../web/src/school-zones.ts';
import { dividing, sides, switchOf } from '../../web/src/areas.ts';
import { saved } from '../../web/src/read.ts';
import worker from '../../worker/index.ts';
const square = (x0, y0, x1, y1) => [x0, y0, x1 - x0, 0, 0, y1 - y0, x0 - x1, 0, 0, y0 - y1],
  file = {
    source: 'A district',
    url: 'https://example.org/',
    licence: 'CC0',
    licence_url: 'https://example.org/terms',
    year: '2026-27',
    note: 'There are magnet schools too.',
    zones: [
      [0, [['Oak School', 'K-8', 10, 10]], [0]],
      [
        0,
        [
          ['Elm Elementary', 'K-5', null, null],
          ['Ash Elementary', 'K-5', null, null],
        ],
        [1],
      ],
      [1, [['Elm Middle', '6-8', null, null]], [1]],
      [2, [['Hill High', '9-12', null, null]], [0, 1]],
      [2, [], [2]],
    ],
    rings: [square(0, 0, 1000, 1000), square(1000, 0, 2000, 1000), square(0, 1000, 2000, 2000)],
  },
  d = readZones(file, (p) => p),
  lines = (x, y) => zonedFor(d, x, y).lines.map((l) => l.text),
  full = (x, y) => zonedFor(d, x, y).lines.map((l) => l.full);

test('a home has one line for each level, and a school with the grades of two levels is in both', () => {
  assert.ok(isZones(file));
  assert.deepEqual(lines(500, 500), ['Oak School', 'Same school', 'Hill High']);
  assert.deepEqual(full(500, 500), ['Oak School (K\u20138)', 'Oak School', 'Hill High (9\u201312)']);
  assert.deepEqual(full(1500, 500), [
    'Elm Elementary (K\u20135) or Ash Elementary (K\u20135)',
    'Elm Middle (6\u20138)',
    'Hill High (9\u201312)',
  ]);
});
test('where families choose it says so, and what nobody published is left open', () => {
  assert.deepEqual(lines(500, 1500), ['', '', CHOICE]);
  const nowhere = zonedFor(d, -500, 500);
  assert.deepEqual([nowhere.known, nowhere.lines.length], [false, 3]);
});
test('another zone is only mentioned when it is close, and not when it has the same school', () => {
  assert.equal(zonedFor(d, 500, 500).other, null);
  const near = zonedFor(d, 950, 500).other;
  assert.equal(near.place.name, 'Elm Elementary or Ash Elementary');
  assert.equal(near.way, 'east');
  assert.ok(near.far >= 50 && near.far <= 55);
  // North of it families choose: no school starts there.
  assert.equal(zonedFor(d, 500, 980).other, null);
});
test('the three levels are one switch, and lie on each other as one line', () => {
  const county = {
      name: 'A County',
      box: [-9e3, -9e3, 9e3, 9e3],
      rings: [
        [
          [-9e3, -9e3],
          [9e3, -9e3],
          [9e3, 9e3],
          [-9e3, 9e3],
          [-9e3, -9e3],
        ],
      ],
    },
    areas = { counties: [county], ...zoneAreas([d, null]) },
    on = (k) => switchOf(k) === 'zones',
    runs = dividing(areas, [200, 200, 1800, 800], on);
  assert.ok(runs.length > 0);
  // Between Oak and Elm two levels differ, and there is one line.
  const long = runs
    .flatMap((r) => r.points.slice(1).map((p, i) => Math.hypot(p[0] - r.points[i][0], p[1] - r.points[i][1])))
    .reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(long - 600) < 30, `${long} m`);
  assert.deepEqual(sides(areas, [1040, 500], [960, 500], on)[1], 'Oak School zone');
});
test('a file without its year or its terms is refused, and a broken zone goes alone', () => {
  for (const k of ['year', 'licence', 'source', 'note']) assert.ok(!isZones({ ...file, [k]: undefined }), k);
  const bad = { ...file, zones: [...file.zones, [0, 'Oak', [0]]] };
  assert.ok(!isZones(bad));
  assert.equal(saved(isZones, bad).zones.length, 5);
  // A ring that is not there leaves a zone without land, not an error.
  assert.equal(readZones({ ...file, zones: [[0, [['Oak', '', null, null]], [99]]] }, (p) => p).all[0].rings.length, 0);
});
test("New York's real file passes: an elementary school for the West Village, and high school by choice", async () => {
  const read = (f) => JSON.parse(gunzipSync(readFileSync(new URL(`../../public-data/nyc/${f}`, import.meta.url)))),
    ny = read('zones.json.gz'),
    { toLocal } = await import('../../web/src/geo.ts');
  assert.ok(isZones(ny));
  // Jefferson Market Library.
  const z = zonedFor(
    readZones(ny, (p) => p),
    ...toLocal(40.7346, -73.9992, read('index.json.gz').origin),
  );
  assert.match(z.lines[0].text, /PS \d+/);
  assert.equal(z.lines[2].text, CHOICE);
});
test('the worker hands the file out', async () => {
  const asked = [],
    MAPS = { get: (k) => (asked.push(k), Promise.resolve({ body: 'x', size: 1 })) },
    key = 'zones/17031/0123456789.zones.json.gz',
    r = await worker.fetch(new Request(`https://x/us/${key}`), { MAPS });
  assert.equal(r.status, 200);
  assert.deepEqual(asked, [key]);
});
test('all levels fit in one line: short names, and a school with two levels once', () => {
  const said = (x, y) => brief(zonedFor(d, x, y));
  assert.equal(said(500, 500), 'Oak \u00b7 Hill');
  assert.equal(said(1500, 500), 'Elm or Ash \u00b7 Elm \u00b7 Hill');
  assert.equal(said(500, 1500), 'high by choice');
  assert.equal(said(-500, 500), '');
  for (const [name, short] of [
    ['Justice Page Middle', 'Justice Page'],
    ['Lake View High School', 'Lake View'],
    ['Blaine Elem School', 'Blaine'],
    ['PS 41 Greenwich Village', 'PS 41 Greenwich Village'],
    ['MS 297', 'MS 297'],
    ['High School', 'High'],
  ])
    assert.equal(shortName(name), short);
});
