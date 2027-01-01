// Where areas end: each border once, none at a coast, and what is said there. Made-up squares a kilometre wide, and the real borders of Denver.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { KINDS, area, areaAt, countyName, dividing, gather, sides } from '../../web/src/areas.ts';
import { crossing, sentence } from '../../web/src/crossing.ts';
import { meet } from '../../web/src/border-signs.ts';
const all = () => true,
  box = (name, x0, y0, x1, y1) =>
    area(name, [
      [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
        [x0, y0],
      ],
    ]),
  long = (runs, kind) =>
    Math.round(
      runs
        .filter((r) => r.kind === kind)
        .flatMap((r) => r.points.slice(1).map((p, i) => Math.hypot(p[0] - r.points[i][0], p[1] - r.points[i][1])))
        .reduce((a, b) => a + b, 0),
    );
// Two counties side by side at x = 0. A town lies in the west one and ends at the line, give or take some metres. One zip code crosses it.
const made = {
    counties: [box('Oak County', -1000, 0, 0, 1000), box('Elm County', 0, 0, 1000, 1000)],
    cities: [box('Acorn', -500, 300, 8, 700)],
    zips: [box('00001', -1000, 0, 400, 1000), box('00002', 400, 0, 1000, 1000)],
  },
  wide = [-1200, -200, 1200, 1200];

test('a border that two neighbours share is there once, and none at the coast', () => {
  const runs = dividing(made, wide, (k) => k === 'counties');
  assert.equal(long(runs, 'counties'), 1000);
  assert.ok(runs.every((r) => r.points.every(([x]) => x === 0)));
});
test('a town that ends where its county does has no second line there', () => {
  const runs = dividing(made, wide, all);
  assert.equal(long(runs, 'counties'), 1000);
  assert.ok(Math.abs(long(runs, 'cities') - (500 + 400 + 500)) < 60, `${long(runs, 'cities')} m`);
  assert.equal(long(runs, 'zips'), 1000);
  // With the county line switched off that side is the town's own.
  const town = dividing(made, wide, (k) => k === 'cities');
  assert.equal(long(town, 'cities'), 508 + 400 + 508 + 400);
});
test('cut into squares of the map, the same lines come out', () => {
  const sum = Object.fromEntries(KINDS.map((k) => [k, 0]));
  for (let x = -1536; x < 1536; x += 512)
    for (let y = -512; y < 1536; y += 512) {
      const runs = dividing(made, [x, y, x + 512, y + 512], all);
      for (const k of KINDS) sum[k] += long(runs, k);
    }
  const whole = dividing(made, wide, all);
  for (const k of KINDS) assert.ok(Math.abs(sum[k] - long(whole, k)) < 3, `${k}: ${sum[k]} and ${long(whole, k)}`);
});
test('both sides are named, with all that ends there', () => {
  assert.deepEqual(sides(made, [40, 500], [-40, 500], all), ['Elm County\noutside Acorn', 'Oak County\nAcorn']);
  assert.deepEqual(sides(made, [440, 500], [360, 500], all), ['Zip 00002', 'Zip 00001']);
  assert.deepEqual(
    sides(made, [40, 500], [-40, 500], (k) => k === 'zips'),
    ['', ''],
  );
  assert.deepEqual(sides(made, [40, 500], [-40, 500], all, 'zips'), ['', ''], 'a line that does not part these two');
  assert.equal(areaAt(made.cities, -100, 500).name, 'Acorn');
  assert.equal(areaAt(made.cities, 100, 500), null);
});
test('a county is called what it is', () => {
  for (const [n, full] of [
    ['DeKalb', 'DeKalb County'],
    ['James City', 'James City County'],
    ['Orleans Parish', 'Orleans Parish'],
    ['Baltimore city', 'Baltimore city'],
    ['Carson City', 'Carson City'],
    ['District of Columbia', 'District of Columbia'],
  ])
    assert.equal(countyName(n), full);
});
test('the real borders of Denver: one line for the county and the city, which are the same there', () => {
  const file = new URL('../fixtures/lines/08031.around.json.gz', import.meta.url),
    d = JSON.parse(gunzipSync(readFileSync(file))),
    areas = gather([d.map, d.map], d.zips, all);
  assert.equal(
    areas.counties.length,
    d.map.counties.filter((c) => c[2].length).length,
    'the same file twice adds nothing',
  );
  const denver = areas.counties[0],
    runs = dividing(areas, denver.box, all),
    city = areas.cities.find((c) => c.name === 'Denver');
  assert.ok(long(runs, 'counties') > 5000, `${long(runs, 'counties')} m`);
  // Around the city of Denver only the county line stands.
  const on = (x, y) => city.rings.some((P) => P.some(([a, b]) => Math.hypot(a - x, b - y) < 2));
  const twice = runs.filter((r) => r.kind === 'cities').flatMap((r) => r.points.filter(([x, y]) => on(x, y)));
  assert.ok(twice.length < 20, `${twice.length} points of a second line`);
});

const ride = (path, on = all, step = 5) => {
  const said = [];
  let t = 0;
  const c = crossing(
    (s) => said.push(s),
    () => t,
  );
  path.forEach(([x, y], i) => {
    const [a, b] = path[i - 1] ?? [x, y],
      n = i ? Math.ceil(Math.hypot(x - a, y - b) / step) : 1;
    for (let s = 1; s <= n; s++) {
      t += 250;
      c.look({ x: a + ((x - a) * s) / n, y: b + ((y - b) * s) / n }, made, on);
    }
  });
  return said;
};
test('crossing is said once, in one sentence, and once more on the way back', () => {
  assert.deepEqual(
    ride(
      [
        [-200, 100],
        [200, 100],
      ],
      (k) => k === 'counties',
    ),
    ['Now in Elm County'],
  );
  const there = ride([
    [-200, 500],
    [200, 500],
  ]);
  assert.equal(there.at(-1), 'Now in Elm County, outside Acorn');
  assert.ok(there.length <= 2);
  assert.deepEqual(
    ride(
      [
        [-200, 100],
        [60, 100],
        [-200, 100],
      ],
      (k) => k === 'counties',
    ),
    ['Now in Elm County', 'Now in Oak County'],
  );
});
test('a street along the line says nothing, nor does a search that lands over there', () => {
  const zigzag = Array.from({ length: 20 }, (_, i) => [i % 2 ? 8 : -8, 20 + i * 40]);
  assert.deepEqual(
    ride(zigzag, (k) => k === 'counties'),
    [],
  );
  assert.deepEqual(
    ride(
      [
        [-900, 100],
        [900, 100],
      ],
      all,
      1e4,
    ),
    [],
  );
});
test('a sentence goes from small to large', () => {
  assert.equal(sentence(['Zip 00002', 'Acorn', 'Oak County']), 'Now in Zip 00002, Acorn, Oak County');
  assert.equal(sentence(['outside Acorn']), 'Now outside Acorn');
});
test('the sign hangs where the way ahead meets the line', () => {
  const runs = dividing(made, wide, (k) => k === 'counties'),
    [best] = meet({ x: -50, y: 300, a: Math.PI / 2 }, runs, 170);
  assert.ok(Math.abs(best.y - 300) < 25 && best.x === 0);
  // Looking along it, it is farther up the line.
  assert.ok(meet({ x: -50, y: 300, a: 0 }, runs, 170)[0].y > 310);
  assert.deepEqual(meet({ x: -400, y: 300, a: 0 }, runs, 170), []);
});
