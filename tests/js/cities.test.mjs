import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import { joined } from '../../web/src/net.ts';
import { recolour } from '../../web/src/square.ts';
import { progress } from '../../web/src/hop.ts';
import { cityMatches, zipPoint, link, landing, nationwide, nearSpot, closest } from '../../web/src/cities.ts';
test('a city is found by any word of its name, except the one you are in and one of your own', () => {
  const towns = {
    nyc: { name: 'New York (Manhattan, part)' },
    elm: { name: 'Elmville, GA' },
    local: { name: 'Elm of your own', local: true },
  };
  assert.deepEqual(
    cityMatches('elm', 'nyc', towns).map((r) => [r.title, r.href]),
    [['Elmville, GA', '?town=elm']],
  );
  assert.equal(cityMatches('manhat', 'elm')[0].href, './');
  assert.equal(cityMatches('NYC', 'elm').length, 1);
  assert.equal(cityMatches('elm', 'elm', towns).length, 0);
  assert.equal(cityMatches('e', 'nyc', towns).length, 0);
});
test('a link to a spot in another city lands there', () => {
  const url = link('06073', [-12.345, 60, 1.5]);
  assert.deepEqual(
    landing(url),
    [-12.35, 60, 1.5].map((v) => +v.toFixed(2)),
  );
  for (const bad of ['', '?at=', '?at=1,2', '?at=1,2,x']) assert.equal(landing(bad), null);
});
test('a zip code lands on the street nearest its middle', () => {
  const idx = {
    zips: { 12345: [[0, 0, 100, 0, 100, 100, 0, 100]] },
    streets: { A: [10, 10, 0], B: [50, 50, 0], C: [90, 90, 0], Far: [500, 500, 0] },
  };
  assert.deepEqual(zipPoint(idx, '12345'), [50, 50, 0]);
  assert.equal(zipPoint(idx, '99999'), null);
});
test('the loader counts squares and megabytes', () => {
  assert.deepEqual(progress({ got: 9, need: 14 }, 420000), { share: 9 / 14, text: '9 of 14 squares · 0.42 MB' });
  assert.equal(progress({ got: 0, need: 0 }, 0).share, 0);
});
test('any US town, county or zip code can be found', () => {
  const us = {
    towns: [
      ['Denver', 'CO', '08031', 39.7, -104.9],
      ['Denver City', 'TX', '48501', 33, -102.8],
      ['Denver', 'IA', '19017', 42.7, -92.3],
      ['Smallville', 'GA', '13089', 33.9, -84.3],
    ],
    zips: { 80212: ['08031', 39.77, -105.05] },
    counties: {
      '08031': 'Denver County, CO',
      48501: 'Yoakum County, TX',
      19017: 'Bremer County, IA',
      13089: 'Test County, GA',
    },
  };
  assert.deepEqual(
    nationwide(us, 'denver').map((r) => r.title),
    ['Denver, CO', 'Denver, IA', 'Denver City, TX'],
  );
  assert.deepEqual(
    nationwide(us, 'Denver, IA').map((r) => r.title),
    ['Denver, IA'],
  );
  assert.equal(nationwide(us, '80212')[0].href, '?town=08031&near=39.77,-105.05');
  assert.equal(nationwide(us, 'bremer county')[0].href, '?town=19017');
  assert.equal(nationwide(us, 'smallville').length, 1);
  assert.deepEqual(nearSpot('?near=39.77,-105.05'), [39.77, -105.05]);
  assert.equal(nearSpot('?near=x'), null);
  assert.deepEqual(closest({ a: [0, 0, 1], b: [9, 9, 1] }, [8, 8]), [9, 9, 1]);
  assert.deepEqual(
    closest({ a: [0, 0, 1], b: [9, 9, 1] }, [8, 8], (p) => p[0] < 5),
    [0, 0, 1],
  );
});
test('neighbouring squares are fetched in one request', () => {
  const g = joined([
    { at: 5000, n: 1000 },
    { at: 0, n: 5000 },
    { at: 900000, n: 10 },
  ]);
  assert.deepEqual(
    g.map((r) => [r.at, r.n, r.parts.length]),
    [
      [0, 6000, 2],
      [900000, 10, 1],
    ],
  );
  assert.equal(
    joined([
      { at: 0, n: 1.5e6 },
      { at: 1.5e6, n: 1e6 },
    ]).length,
    2,
  );
  const us = {
    towns: [['Urban Honolulu', 'HI', '15003', 21, -157]],
    zips: {},
    counties: { 15003: 'Honolulu County, HI' },
  };
  assert.equal(nationwide(us, 'honolulu')[0].title, 'Honolulu, HI');
});
test('roofs take the colours of the photo, unless the map has changed since', () => {
  const b = [
    [1, 1, 7],
    [1, 1, 8],
  ];
  recolour(b, new Uint8Array([255, 0, 1, 0, 16, 0]));
  assert.deepEqual(
    b.map((q) => q[2]),
    [0xff0001, 0x001000],
  );
  recolour(b, new Uint8Array([9, 9, 9]));
  assert.equal(b[0][2], 0xff0001);
});
