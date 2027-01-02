// School districts: which serve a home, whether another one is close, and what the card says. Made-up squares of a kilometre, and New York's file.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { distance, isDistricts, served, sorted, words } from '../../web/src/districts.ts';
import { dividing, sides, switchOf } from '../../web/src/areas.ts';
import worker from '../../worker/index.ts';
const square = (x0, y0, x1, y1) => [x0, y0, x1 - x0, 0, 0, y1 - y0, x0 - x1, 0, 0, y0 - y1],
  file = {
    source: 'A list',
    url: 'https://example.org/',
    year: '2025-26',
    districts: [
      ['0000001', 'Oak Elementary District', 'PK', '8', [square(0, 0, 1000, 1000)]],
      ['0000002', 'Elm Elementary District', 'K', '8', [square(1000, 0, 2000, 1000)]],
      ['0000003', 'Hill High School District', '9', '12', [square(0, 0, 2000, 1000)]],
      ['0000004', 'Lake Unified District', 'PK', '12', [square(0, 1000, 2000, 2000)]],
    ],
  },
  d = sorted(file, (p) => p),
  names = (s) => s.own.map((o) => o.name);

test('a home has one district for the young and one for high school, or one for all', () => {
  assert.ok(isDistricts(file));
  assert.deepEqual(names(served(d, 500, 500)), ['Oak Elementary District', 'Hill High School District']);
  assert.deepEqual(names(served(d, 500, 1500)), ['Lake Unified District']);
  assert.deepEqual(names(served(d, -500, 500)), []);
});
test('another district is only mentioned when it is close, with how far and which way', () => {
  assert.equal(served(d, 500, 500).other, null);
  const east = served(d, 910, 500).other;
  assert.equal(east.district.name, 'Elm Elementary District');
  assert.equal(east.way, 'east');
  assert.ok(east.far >= 90 && east.far <= 95);
  assert.equal(served(d, 500, 960).other.way, 'north');
  assert.equal(served(d, 500, 1040).other.way, 'south');
});
test('the card says it in two lines, and the rest when asked', () => {
  const both = words(served(d, 910, 500), '2025-26');
  assert.equal(both.title, 'School districts');
  assert.deepEqual(both.lines, ['PK\u20138 Oak Elementary District', '9\u201312 Hill High School District']);
  assert.equal(both.near, 'Another 300 ft east');
  assert.match(
    both.more,
    /starts about 300 ft east: Elm Elementary District\. This close to a border, ask the district\./,
  );
  const one = words(served(d, 500, 1500), '2025-26');
  assert.deepEqual(
    [one.title, one.lines, one.near],
    ['School district', ['Lake Unified District', 'School year 2025-26'], ''],
  );
  assert.equal(words(served(d, 500, 1040), '2025-26').lines[1], 'Close to a border: ask the district');
  assert.equal(distance(92, true), '90 m');
  assert.equal(distance(3, false), '50 ft');
});
test('the lines of both kinds of district are one where they lie on each other', () => {
  const county = {
      name: 'A County',
      box: [-9e3, -9e3, 9e3, 9e3],
      rings: sorted({ ...file, districts: [['', '', '', '', [square(-9e3, -9e3, 9e3, 9e3)]]] }, (p) => p).first[0]
        .rings,
    },
    areas = { counties: [county], districts: d.first, highs: d.later },
    on = (k) => switchOf(k) === 'districts',
    runs = dividing(areas, [-200, -200, 2200, 2200], on);
  assert.ok(runs.length && runs.every((r) => r.kind === 'districts'));
  assert.deepEqual(sides(areas, [1040, 500], [960, 500], on), ['Elm Elementary District', 'Oak Elementary District']);
  assert.deepEqual(sides(areas, [500, 1040], [500, 960], on), [
    'Lake Unified District',
    'Oak Elementary District\nHill High School District',
  ]);
});
test('a file without its year is refused, and a broken district goes alone', async () => {
  const { saved } = await import('../../web/src/read.ts');
  assert.ok(!isDistricts({ ...file, year: undefined }));
  const bad = { ...file, districts: [...file.districts, ['5', 'Broken', 'K', '8', [[1, 2, 3]]]] };
  assert.ok(!isDistricts(bad));
  assert.equal(saved(isDistricts, bad).districts.length, 4);
});
test("New York's real file passes, and Times Square is in the city's district", async () => {
  const read = (f) => JSON.parse(gunzipSync(readFileSync(new URL(`../../public-data/nyc/${f}`, import.meta.url)))),
    ny = read('districts.json.gz'),
    { toLocal } = await import('../../web/src/geo.ts');
  assert.ok(isDistricts(ny));
  const s = served(
    sorted(ny, (p) => p),
    ...toLocal(40.758, -73.9855, read('index.json.gz').origin),
  );
  assert.deepEqual(names(s), ['New York City Department Of Education']);
  assert.equal(s.other, null);
});
test('the worker hands the file out', async () => {
  const asked = [],
    MAPS = { get: (k) => (asked.push(k), Promise.resolve({ body: 'x', size: 1 })) },
    key = 'districts/13089/0123456789.districts.json.gz',
    r = await worker.fetch(new Request(`https://x/us/${key}`), { MAPS });
  assert.equal(r.status, 200);
  assert.deepEqual(asked, [key]);
});
