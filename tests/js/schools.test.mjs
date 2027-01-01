import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { isSchools } from '../../web/src/formats.ts';
import { ASK, ASK_ANY, closestSchools } from '../../web/src/schools.ts';
import { askSchools, inList, mapSchools, shownOf } from '../../web/src/map-schools.ts';
import { putSchools } from '../../web/src/shift.ts';
import { schools } from '../../web/src/files.ts';
import { counties, countyAt } from '../../web/src/county.ts';
import worker from '../../worker/index.ts';
const read = (p) => JSON.parse(gunzipSync(readFileSync(new URL('../../' + p, import.meta.url))));
const LEVELS = ['', 'prekindergarten', 'elementary', 'middle', 'high', 'secondary', 'other'],
  at = (x, name, level, grades, more = {}) => {
    const { pupils = 400, ratio = 15.4, marks = '', district = 0, county } = more;
    return [
      x,
      0,
      name,
      LEVELS.indexOf(level),
      grades,
      pupils,
      ratio,
      marks,
      district,
      '00001',
      ...(county ? [county] : []),
    ];
  },
  file = (...schools) => ({
    source: 'Made-up Center',
    url: 'https://example.org/',
    licence: 'public domain',
    years: { public: '2025-26', private: '2023-24' },
    levels: LEVELS,
    districts: [
      ['0000001', 'Oak Valley Unified'],
      ['0000002', 'Creek Charter'],
    ],
    schools,
  }),
  names = (d) => closestSchools(d, 0, 0).map((s) => s.name);
test('the closest elementary, middle and high school, in the words of the card', () => {
  const found = closestSchools(
    file(
      at(900, 'Far Elementary', 'elementary', 'K-5'),
      at(300, 'Elm Elementary', 'elementary', 'K-5', { pupils: 1 }),
      at(500, 'Creek Middle', 'middle', '6-8', { ratio: null }),
      at(700, 'Hill High', 'high', '9-12', { pupils: 1723, ratio: 23.6 }),
    ),
    0,
    0,
  );
  assert.deepEqual(
    found.map((s) => [s.level, s.grades, s.name, s.far, s.facts, ...s.more]),
    [
      [
        'Elementary',
        'K\u20135',
        'Elm Elementary',
        300,
        '1 student \u00b7 15 per teacher',
        'Run by Oak Valley Unified',
        'School year 2025-26',
      ],
      ['Middle', '6\u20138', 'Creek Middle', 500, '400 students', 'Run by Oak Valley Unified', 'School year 2025-26'],
      [
        'High',
        '9\u201312',
        'Hill High',
        700,
        '1,723 students \u00b7 24 per teacher',
        'Run by Oak Valley Unified',
        'School year 2025-26',
      ],
    ],
  );
});
test('a school for two or three levels is there once', () => {
  const d = file(at(100, 'K8', 'elementary', 'PK-8'), at(900, 'Hill High', 'secondary', '7-12'));
  assert.deepEqual(
    closestSchools(d, 0, 0).map((s) => `${s.level} ${s.grades}`),
    ['Elementary and middle PK\u20138', 'High 7\u201312'],
  );
  assert.deepEqual(
    closestSchools(file(at(100, 'All', 'other', 'K-12')), 0, 0).map((s) => `${s.level} ${s.grades}`),
    ['All grades K\u201312'],
  );
});
test('a public school comes before a private one, which says what it is', () => {
  const maple = at(50, 'Maple Academy', 'elementary', '1-8', { marks: 'p', district: null }),
    d = file(maple, at(4000, 'Elm Elementary', 'elementary', 'K-5')),
    found = closestSchools(d, 0, 0);
  assert.deepEqual(
    found.map((s) => [s.name, s.facts, ...s.more]),
    [
      ['Elm Elementary', '400 students \u00b7 15 per teacher', 'Run by Oak Valley Unified', 'School year 2025-26'],
      ['Maple Academy', 'Private \u00b7 400 students \u00b7 15 per teacher', 'Private school', 'School year 2023-24'],
    ],
  );
});
test('online, special and alternative schools are not offered as the closest', () => {
  const odd = ['v', 'cv', 's', 'a', 't'].map((marks, n) => at(n + 1, marks, 'high', '9-12', { marks }));
  assert.deepEqual(names(file(...odd)), []);
  assert.deepEqual(names(file(...odd, at(9000, 'Hill High', 'high', '9-12'))), ['Hill High']);
});
test('a charter school says so, and a name is not said twice', () => {
  const run = (school) => closestSchools(file(school), 0, 0)[0].more[0];
  assert.equal(run(at(1, 'Creek Charter', 'high', '9-12', { marks: 'c', district: 1 })), 'Charter school');
  assert.equal(
    run(at(1, 'North Campus', 'high', '9-12', { marks: 'c', district: 1 })),
    'Charter school, run by Creek Charter',
  );
  assert.equal(run(at(1, 'Creek Charter', 'high', '9-12', { district: 1 })), 'School year 2025-26');
  assert.deepEqual(names(file(at(1, 'Oak School (the)', 'high', '9-12'))), ['The Oak School']);
});
test('nobody is told which school is theirs', () => {
  for (const words of [ASK, ASK_ANY]) {
    assert.match(words, /^Ask the district which one/);
    assert.doesNotMatch(words, /assigned/i);
  }
});
test('a broken file is mended or refused', () => {
  const good = at(1, 'Good', 'high', '9-12'),
    bad = [
      null,
      [],
      [1, 2, 'Short'],
      good.with(0, 'x'),
      good.with(3, 99),
      good.with(3, -1),
      good.with(5, -4),
      good.with(5, '400'),
      good.with(6, NaN),
      good.with(7, null),
      good.with(8, 2),
      [...good, 7],
    ],
    d = file(good, ...bad);
  assert.ok(!isSchools(d));
  const mended = isSchools.mend(d);
  assert.ok(isSchools(mended));
  assert.deepEqual(mended.schools, [good]);
  // A district that cannot be read keeps its place, so the others still go with their schools.
  const second = good.with(8, 1),
    lame = isSchools.mend({ ...file(second), districts: [7, ['0000002', 'Creek Charter']] });
  assert.ok(isSchools(lame));
  assert.equal(closestSchools(lame, 0, 0)[0].more[0], 'Run by Creek Charter');
  for (const without of ['source', 'years', 'levels', 'districts', 'schools', 'url']) {
    const { [without]: _, ...rest } = file(good);
    assert.ok(!isSchools(isSchools.mend(rest)), without);
  }
  assert.ok(!isSchools(isSchools.mend({ ...file(good), url: 'javascript:alert(1)' })), 'a link on the page');
  for (const x of [null, 7, [], 'x']) assert.ok(!isSchools(isSchools.mend(x)));
});
test('the real files pass, and have no score in them', () => {
  for (const p of [
    'public-data/nyc/schools.json.gz',
    'tests/fixtures/counties/06073.schools.json.gz',
    'tests/fixtures/counties/20135.schools.json.gz',
  ]) {
    const d = read(p);
    assert.ok(isSchools(d), p);
    assert.ok(d.schools.length > 0 && d.schools.every((s) => s.length <= 11), p);
    assert.doesNotMatch(Object.keys(d).join(), /score|rank|rating/);
  }
});
test('a county next door has its schools put into the metres of this page', () => {
  const school = at(10, 'Hill High', 'high', '9-12'),
    moved = putSchools({ s: 1, x: 1000, y: -50 }, file(school));
  assert.deepEqual(moved.schools, [school.with(0, 1010).with(1, -50)]);
  assert.ok(isSchools(moved));
});
test('the small map takes them for those of OpenStreetMap, each once', async () => {
  const d = file(
    at(0, 'Hill High', 'high', '9-12'),
    at(500, 'Screen School', 'high', '9-12', { marks: 'v' }),
    at(700, 'Next Door', 'high', '9-12', { county: '00003' }),
  );
  assert.deepEqual(
    shownOf(d).map((q) => [q.name, q.grades]),
    [['Hill High', '9-12']],
  );
  const place = (cat, x) => ({ cat, x, y: 0, z: 0, name: 'On the map' }),
    school = place('school', 20);
  assert.equal(inList(school), false, 'nothing is here yet');
  const was = globalThis.fetch,
    asked = [],
    needs = { schools, counties, countyAt };
  globalThis.fetch = async (u) => {
    asked.push(String(u));
    return new Response(gzipSync(JSON.stringify(d)));
  };
  try {
    await new Promise((done) => {
      askSchools(done, needs);
      askSchools(done, needs);
    });
  } finally {
    globalThis.fetch = was;
  }
  assert.equal(asked.length, 1);
  assert.match(asked[0], /nyc\/schools\.json\.gz$/);
  assert.equal(mapSchools().length, 1);
  assert.ok(inList(school));
  assert.ok(inList(place('school', 9000)), 'the list is of the whole county');
  assert.ok(inList(place('kindergarten', 20)) && !inList(place('kindergarten', 400)));
  assert.ok(!inList(place('university', 20)));
});
test('the file may be asked for online, and nothing beside it', async () => {
  const env = { MAPS: { get: async () => ({ body: 'x' }) } },
    ask = async (key) => (await worker.fetch(new Request('https://x.test/us/' + key), env)).status;
  assert.equal(await ask('schools/06073/0123456789.schools.json.gz'), 200);
  for (const key of [
    'schools/06073/0123456789.schools.json',
    'schools/06073/0123456789.near.json.gz',
    'schools/0607/0123456789.schools.json.gz',
    'schools/06073/raw.schools.json.gz',
    'schools/06073/0123456789.schools.json.gz.part',
  ])
    assert.equal(await ask(key), 404, key);
});
