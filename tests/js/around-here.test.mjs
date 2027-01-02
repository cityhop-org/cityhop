// Who lives around a home, from the Census: the words for the numbers of a made-up county, which area a home is in, and that race and
// ethnicity stay where they belong. They are off at first, not asked for while they are off, and in no table, link or list of saved homes.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
const kept = new Map();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => kept.set(k, v),
    removeItem: (k) => kept.delete(k),
  },
});
const asked = [];
const P = await import('../../web/src/people.ts'),
  C = await import('../../web/src/config.ts'),
  { compare, asText } = await import('../../web/src/saved-words.ts'),
  { spotLink } = await import('../../web/src/share.ts'),
  { default: worker } = await import('../../worker/index.ts');
const square = (x0, y0, x1, y1) => [x0, y0, x1 - x0, 0, 0, y1 - y0, x0 - x1, 0, 0, y0 - y1],
  about = {
    source: 'Made-up Census',
    url: 'https://example.org/',
    years: '2020 to 2024',
    places: ['00001', '00001000100', '00001008305'],
  },
  numbers = (k, values, margins) => [
    [k, values],
    [k, margins],
  ],
  table = (...all) => ({
    values: Object.fromEntries(all.map(([v]) => v)),
    margins: Object.fromEntries(all.map(([, m]) => m)),
  }),
  file = {
    ...about,
    names: ['Maple County'],
    land: [150, 51800],
    rings: [[square(0, 0, 1000, 1000)], [square(1000, 0, 2000, 1000)]],
    ...table(
      numbers('people', [700123, 4127, null], [0, 352, null]),
      numbers('own', [55, 62, null], [1, 8, null]),
      numbers('age', [364, 384, null], [2, 41, null]),
      numbers('moved', [2014, 2012, 2024], [1, 2, null]),
      numbers('built', [1984, 1938, 1971], [1, null, 3]),
      numbers('income', [806, 2500, 25], [19, null, null]),
      numbers('rent', [34, 51, 9], [1, null, null]),
      numbers('transit', [4, 0, 3], [0, 0, 2]),
    ),
  },
  ethnicity = {
    ...about,
    ...table(numbers('white', [28, 40, null], [0, 9, null]), numbers('hispanic', [11, 52, 5], [0, 7, 4])),
  },
  d = P.readPeople(file, (p) => p),
  [A, B] = about.places.slice(1),
  line = (code, label) =>
    P.groups(d, code)
      .flatMap((g) => g.lines)
      .find((l) => l.label === label);

test('the line on the closed card is about the area, and leaves out what is not known', () => {
  assert.deepEqual(P.brief(d, A), [
    '62% own, median age 38, half here since 2012',
    '62% own, median age 38',
    '62% own, age 38',
  ]);
  assert.deepEqual(P.brief(d, B), ['not known']);
  assert.equal(
    P.intro(d, d.tracts[0]),
    'About an area of 4,100 people, not about this home. \u00b1 is the margin of error.',
  );
  assert.match(P.intro(d, d.tracts[1]), /^About an area, not about this home\./);
  assert.equal(P.about(d, d.tracts[0], false), 'The area is Census tract 1, Maple County, 0.6 square miles.');
  assert.equal(P.about(d, d.tracts[1], true), 'The area is Census tract 83.05, Maple County, 518 km\u00b2.');
});
test('every number has its margin, and the county beside it', () => {
  assert.deepEqual(line(A, 'Own their home'), {
    ...{ label: 'Own their home', here: '62%', margin: '\u00b18', there: '55%', bar: 62, mark: 55 },
  });
  const unsure = line(B, 'Own their home');
  assert.deepEqual([unsure.here, unsure.margin, unsure.bar, unsure.there], ['not known', '', null, '55%']);
  assert.equal(line(A, 'Public transit').margin, '\u00b11', 'never as sure as zero');
  assert.equal(line(A, 'Living alone').here, 'not known', 'a list that is not in the file');
  assert.deepEqual([line(A, 'Median age').here, line(A, 'Median age').margin], ['38', '\u00b14']);
});
test('the ends of a scale are said as the Census says them', () => {
  const both = (label) => [line(A, label).here, line(B, label).here];
  assert.deepEqual(both('Household income'), ['over $250K', 'under $2500']);
  assert.deepEqual(both('Income spent on rent'), ['over 50%', 'under 10%']);
  assert.deepEqual(both('Half built by'), ['1939 or before', '1971']);
  assert.equal(line(B, 'Half moved in by').here, '2023 or later');
});
test('a home is in one area, and one at the water belongs to the closest', () => {
  assert.equal(P.tractAt(d, 500, 500).name, A);
  assert.equal(P.tractAt(d, 1500, 500).name, B);
  assert.equal(P.tractAt(d, 1500, -200).name, B);
  assert.equal(P.tractAt(d, 500, -400), null);
});
test('a file whose lists do not fit its places is refused', () => {
  assert.ok(P.isPeople(file) && P.isEthnicity(ethnicity));
  assert.ok(!P.isPeople({ ...file, values: { ...file.values, own: [55, 62] } }));
  assert.ok(!P.isPeople({ ...file, margins: {} }));
  assert.ok(!P.isPeople({ ...file, land: [150] }));
  assert.ok(!P.isPeople({ ...file, years: undefined }));
  assert.ok(!P.isEthnicity({ ...ethnicity, places: ['00001'] }));
});
test('race and ethnicity have the words and the order of the Census, not that of the numbers', () => {
  const all = P.ethnicGroups(ethnicity, A);
  assert.deepEqual(
    all.map((g) => [g.title, g.lines.length]),
    [
      ['Not Hispanic or Latino', 7],
      ['Hispanic or Latino', 1],
    ],
  );
  assert.deepEqual([all[0].lines[0].here, all[1].lines[0].here], ['40%', '52%']);
  assert.equal(P.ethnicGroups(ethnicity, B)[0].lines[0].here, 'not known');
  const said = JSON.stringify([P.groups(d, A), P.brief(d, A), P.about(d, d.tracts[0])]);
  assert.doesNotMatch(said, /race|ethnic|hispanic|latino|white|black|asian/i);
});
test('race and ethnicity are off at first, and nothing is asked for while they are', async (t) => {
  const was = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = was;
  });
  globalThis.fetch = async (u) => {
    asked.push(String(u));
    return String(u).includes('ethnicity')
      ? new Response(gzipSync(JSON.stringify(ethnicity)))
      : new Response(null, { status: 404 });
  };
  assert.equal(C.ui.ethnicity, false);
  assert.equal(await P.ethnicity('00001'), null);
  assert.deepEqual(asked, [], 'not even the list of files');
  C.setConfig({ ethnicity: true });
  assert.deepEqual((await P.ethnicity('00001')).places, about.places);
  assert.equal(asked.filter((u) => u.includes('ethnicity')).length, 1);
  // The choice is kept with the others, also when another one changes, and a reset takes it back.
  C.setConfig({ compass: false });
  assert.equal(C.ui.ethnicity, true);
  assert.match([...kept.values()].join(), /"ethnicity":true/);
  C.setConfig({ ethnicity: false });
  assert.equal(await P.ethnicity('00001'), null, 'off again, though it is here');
  assert.equal(C.merge(C.FALLBACK, { ethnicity: 'yes' }).ethnicity, false);
});
test('nothing of who lives there is compared, saved or shared', () => {
  const facts = { title: '12 Maple St', kind: 'House', ownership: 62, ethnicity, people: file },
    homes = [1, 2].map((id) => ({ id, county: 'Maple County', seen: 0, note: '', facts })),
    said = JSON.stringify(compare(homes)) + asText(homes) + spotLink('00001', [33, -117], 1, 2);
  assert.doesNotMatch(said, /ethnic|race|hispanic|white|census|tract|median|\bown\b/i);
  // And no other part of the game reads these files, so none can sort, filter or paint by them.
  const src = new URL('../../web/src/', import.meta.url),
    readers = readdirSync(src, { recursive: true }).filter(
      (f) => f.endsWith('.ts') && /from '[./]*people\.ts'|ui\.ethnicity/.test(readFileSync(new URL(f, src), 'utf8')),
    );
  assert.deepEqual(readers.sort(), ['people-part.ts', 'people.ts']);
});
test('the worker hands out both kinds', async () => {
  const env = { MAPS: { get: async () => ({ body: 'x', size: 1 }) } },
    get = async (k) => (await worker.fetch(new Request(`https://x/us/${k}`), env)).status;
  assert.equal(await get('people/13089/0123456789.people.json.gz'), 200);
  assert.equal(await get('ethnicity/13089/0123456789.ethnicity.json.gz'), 200);
  assert.equal(await get('ethnicity/13089/0123456789.people.json.gz'), 404);
});
