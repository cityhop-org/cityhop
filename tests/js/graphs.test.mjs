// The graphs in "Live numbers": what the Worker keeps for them, with a clock we turn ourselves, and the numbers and sentences on the page.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { People, daysIn, question } from '../../worker/people.ts';
import { isPeople, size } from '../../web/src/numbers.ts';
import { saved } from '../../web/src/read.ts';
import { fit, marks, together } from '../../web/src/graphs.ts';
import {
  dayColumns,
  hourColumns,
  hourWords,
  isDays,
  requestWords,
  runWords,
  storageWords,
  timeline,
  visitWords,
} from '../../web/src/graph-words.ts';

process.env.TZ = 'UTC';
const NOON = Date.parse('2027-03-10T12:00:00Z'),
  MINUTE = 60e3,
  HOUR = 60 * MINUTE,
  DAY = 24 * HOUR,
  // Made up, and nothing like a real one.
  KEYS = { CLOUDFLARE_ANALYTICS_TOKEN: 'made-up', CLOUDFLARE_ACCOUNT_ID: '0'.repeat(32) };
// One object with its storage. Each answer is checked with what the page checks it with.
function object(t, keys = {}, store = new Map()) {
  t.mock.timers.enable({ apis: ['Date'], now: NOON });
  const make = () =>
      new People(
        {
          storage: {
            get: async (k) => structuredClone(store.get(k)),
            put: async (k, v) => void store.set(k, structuredClone(v)),
          },
        },
        keys,
      ),
    ask = async (o, from = '192.0.2.1') => {
      const r = await it.fetch(new Request('https://x.test/', { headers: { 'x-asker': from }, ...o }));
      assert.equal(r.status, 200);
      return r.json();
    };
  let it = make();
  return {
    store,
    wake: () => (it = make()),
    here: (first = false, from) => ask({ method: 'POST', body: JSON.stringify({ first }) }, from),
    look: async () => {
      const x = await ask();
      assert.ok(isPeople(x), 'the page can read it');
      return x;
    },
  };
}
const last = (list, n) => list.slice(-n);

test('a day that ended is kept, also when the object slept, and a day without anyone is not counted', async (t) => {
  const { here, look, wake } = object(t);
  await here(true);
  await here(true);
  assert.deepEqual((await look()).days, { first: '2027-03-10', visits: [2], requests: [null], bytes: [null] });
  wake();
  t.mock.timers.tick(DAY);
  await here(true);
  wake();
  assert.deepEqual((await look()).days.visits, [2, 1]);
  t.mock.timers.tick(3 * DAY);
  const { days } = await look();
  assert.deepEqual([days.first, days.visits], ['2027-03-10', [2, 1, null, null, 0]]);
  wake();
  t.mock.timers.tick(DAY);
  assert.deepEqual((await look()).days.visits, [2, 1, null, null, 0, 0], 'on the day before someone only looked');
});
test('the most people at once in each hour, and one person is never two', async (t) => {
  const { here, look, wake } = object(t);
  await here(true);
  for (let i = 0; i < 70; i++) {
    t.mock.timers.tick(MINUTE);
    await here();
  }
  const one = (await look()).hours;
  assert.equal(one.online.length, 48);
  assert.equal(one.first, '2027-03-08T14:00:00.000Z');
  assert.deepEqual(last(one.online, 3), [null, 1, 1], 'before it began is not the same as nobody');
  for (let i = 0; i < 4; i++) await here(true, `192.0.2.${i + 2}`);
  t.mock.timers.tick(10 * MINUTE);
  await here();
  wake();
  t.mock.timers.tick(2 * HOUR);
  assert.deepEqual(last((await look()).hours.online, 5), [null, 1, 5, 0, 0]);
  t.mock.timers.tick(3 * DAY);
  assert.ok((await look()).hours.online.every((n) => n === 0));
});
test('hours in which the count was paused are not known, and after midnight it goes on', async (t) => {
  const { here, look, store, wake } = object(t);
  await here(true);
  store.get('people').checks = 20_000;
  wake();
  t.mock.timers.tick(HOUR);
  await here(true);
  t.mock.timers.tick(5 * HOUR);
  await here(true);
  assert.deepEqual(last((await look()).hours.online, 7), [1, 0, null, null, null, null, null]);
  t.mock.timers.tick(7 * HOUR);
  await here(true);
  assert.deepEqual(last((await look()).hours.online, 4), [null, null, 0, 1]);
});
test('an object from before there were graphs goes on, with the day it has', async (t) => {
  const old = {
      since: '2027-03-02',
      day: '2027-03-09',
      checks: 50,
      today: 7,
      month: '2027-03',
      visits: 40,
      states: { 36: 12 },
      open: {},
    },
    store = new Map([
      ['people', old],
      ['cloud', { tried: NOON - HOUR, cloud: { at: '2027-03-10T11:00:00.000Z', requests: 5, reads: 1, writes: 1 } }],
    ]),
    { here, look } = object(t, {}, store);
  await here(true);
  const x = await look();
  assert.deepEqual([x.since, x.today, x.month, x.states, x.cloud.requests], ['2027-03-02', 1, 41, [['36', 12]], 5]);
  assert.deepEqual([x.days.first, x.days.visits], ['2027-03-09', [7, 1]]);
  assert.deepEqual(last(x.hours.online, 2), [null, 1]);
});
test('rubbish in storage does not stop the count', async (t) => {
  const store = new Map([
      ['people', { day: 5, hours: { x: 'y', 3: -1 }, from: 'then', open: [] }],
      ['days', { yesterday: [1, 2, 3], '2027-03-08': ['a', 4, null], '2027-03-09': 7, '2027-99-99': [1, 1, 1] }],
    ]),
    { here, look } = object(t, {}, store);
  await here(true);
  const { days } = await look();
  assert.deepEqual([days.first, days.visits, days.requests], ['2027-03-08', [null, null, 1], [4, null, null]]);
});
test('a year and more: 400 days are kept and 48 hours, and it stays small', async (t) => {
  const { here, look, store, wake } = object(t);
  for (let i = 0; i < 450; i++) {
    for (let n = 0; n <= i % 3; n++) await here(true, `192.0.2.${n}`);
    t.mock.timers.tick(DAY);
    if (i % 50 === 0) wake();
  }
  await here(true);
  for (const row of store.get('days') ? Object.values(store.get('days')) : []) row[1] = row[2] = 29_304_950_409;
  wake();
  const x = await look();
  assert.equal(x.days.visits.length, 400);
  assert.ok(Object.keys(store.get('days')).length <= 400);
  assert.ok(Object.keys(store.get('people').hours).length <= 48);
  const sizes = [store.get('days'), store.get('people'), x].map((v) => JSON.stringify(v).length);
  t.diagnostic(`bytes: days ${sizes[0]}, people ${sizes[1]}, the answer ${sizes[2]}`);
  assert.ok(sizes[0] < 20_000 && sizes[1] < 2000 && sizes[2] < 15_000, `${sizes}`);
});

// What Cloudflare would say to the long question.
const said = (o) => ({ data: { viewer: { accounts: [o] } } }),
  LONG = {
    worker: [{ sum: { requests: 300 } }],
    use: [],
    stored: [{ max: { objectCount: 42, payloadSize: 9000, metadataSize: 10 } }],
    days: [
      { sum: { requests: 100 }, dimensions: { date: '2027-03-08' } },
      { sum: { requests: 11 }, dimensions: { date: '2027-03-08' } },
      { sum: { requests: 290 }, dimensions: { date: '2027-03-10' } },
      { sum: { requests: 1 }, dimensions: { date: 'x' } },
      { sum: null, dimensions: { date: '2027-03-09' } },
    ],
    sizes: [{ max: { payloadSize: 8000, metadataSize: 5 }, dimensions: { date: '2027-03-07' } }],
  };
function cloudflare(t, answer) {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (_url, o) => {
    asked.push(JSON.parse(o.body).query);
    return answer(asked[asked.length - 1]);
  });
  return asked;
}
test('Cloudflare is asked about the days before once a day, in the same question', async (t) => {
  const asked = cloudflare(t, (q) =>
      Response.json(said(/ days: /.test(q) ? LONG : { ...LONG, days: undefined, sizes: undefined })),
    ),
    { look, wake } = object(t, KEYS);
  const { days } = await look();
  assert.deepEqual(days, {
    first: '2027-03-07',
    visits: [null, null, null, 0],
    requests: [null, 111, null, 300],
    bytes: [8005, null, null, 9010],
  });
  assert.match(asked[0], /datetime_geq: "2027-02-08T00:00:00\.000Z"/, 'less than 31 days');
  for (let i = 0; i < 8; i++) {
    t.mock.timers.tick(5 * MINUTE);
    wake();
    await look();
    await new Promise(setImmediate); // it does not sleep while it waits for an answer
  }
  assert.deepEqual(
    asked.map((q) => / days: /.test(q)),
    [true, false, false],
    'one question in a quarter of an hour, and the others are short',
  );
  t.mock.timers.tick(DAY);
  await look();
  assert.ok(/ days: /.test(asked[3]));
});
test('when the long question is refused, the short one works as before', async (t) => {
  t.mock.method(console, 'warn', () => {});
  cloudflare(t, (q) =>
    / days: /.test(q)
      ? Response.json({ data: null, errors: [{ message: 'unknown field' }] })
      : Response.json(said({ worker: [{ sum: { requests: 300 } }], stored: [] })),
  );
  const { look } = object(t, KEYS);
  assert.deepEqual([(await look()).cloud, (await look()).days.requests], [null, [null]]);
  t.mock.timers.tick(16 * MINUTE);
  await look();
  await look();
  assert.deepEqual([(await look()).cloud.requests, (await look()).days.requests], [300, [300]]);
});
test('only days come out of an answer', () => {
  for (const x of [null, {}, said({}), said({ days: 5, sizes: [null] })])
    assert.deepEqual(
      Object.values(daysIn(x)).map((m) => m.size),
      [0, 0],
    );
  assert.doesNotMatch(question('0'.repeat(32), NOON), / days: /);
});

// The page's side.
const FIRST_DAY = { first: '2027-03-10', visits: [1], requests: [18816], bytes: [29_304_950_409] };
test('wrong days or hours take away the graphs, and nothing else', () => {
  const people = {
    online: 1,
    today: 1,
    month: 1,
    since: '2027-03-10',
    states: [],
    connected: false,
    cloud: null,
  };
  assert.ok(isPeople(people), 'the Worker from before');
  for (const days of [
    5,
    {},
    { ...FIRST_DAY, visits: [] },
    { ...FIRST_DAY, bytes: [1, 2] },
    { ...FIRST_DAY, first: 'x' },
  ]) {
    const x = saved(isPeople, { ...people, days, hours: { first: 'x', online: [1] } });
    assert.deepEqual([x.today, x.days, x.hours], [1, undefined, undefined]);
  }
  assert.ok(isDays(FIRST_DAY));
});
test('the first day is one bar among days that are not counted', () => {
  const c = dayColumns(FIRST_DAY.first, FIRST_DAY.visits, 30);
  assert.deepEqual(
    c.map((d) => d.value),
    [null, null, null, null, null, null, 1],
  );
  assert.deepEqual([c[0].name, c[6].name, c[6].foot], ['Mar 4, 2027', 'Today, Mar 10, so far', 'Today']);
  assert.equal(visitWords(FIRST_DAY), 'About 1 visit today so far. This is the first day we know.');
  assert.equal(
    requestWords(FIRST_DAY),
    '18,816 requests today so far, 19% of what is free. This is the first day we know.',
  );
  assert.equal(storageWords(FIRST_DAY, size), '29 GB now. This is the first day we know.');
});
test('many days: the last thirty, or all, and a sentence about the most', () => {
  const visits = Array.from({ length: 400 }, (_, i) => (i === 200 ? null : i % 50)),
    d = {
      first: '2026-02-04',
      visits,
      requests: visits,
      bytes: visits.map((n, i) => (n === null ? null : 1e9 * (500 - i))),
    };
  assert.equal(dayColumns(d.first, visits, 30).length, 30);
  const all = dayColumns(d.first, visits);
  assert.deepEqual([all.length, all[200].value, all[399].name], [400, null, 'Today, Mar 10, so far']);
  assert.ok(all.some((c) => c.foot === 'Jan 2027'));
  assert.equal(visitWords(d), 'About 49 visits today so far. The most was 49, on Jan 19, 2027.');
  assert.match(requestWords(d), /^49 requests today so far, less than 1% of what is free/);
  assert.match(storageWords(d, size), /^101 GB now, 399 GB less than on Feb 4, 2026\.$/);
  assert.equal(requestWords({ ...d, requests: [5, null] }), 'Today is not known yet. The most was 5, on Feb 4, 2026.');
});
test('hours have the name of the time where someone looks', () => {
  const online = Array.from({ length: 48 }, (_, i) => (i < 10 ? null : i % 7)),
    h = { first: '2027-03-08T13:00:00.000Z', online },
    c = hourColumns(h);
  assert.deepEqual([c[0].name, c[11].foot, c[11].line, c[17].foot], ['Mar 8, 1 PM to 2 PM', 'Mar 9', true, '6 AM']);
  assert.match(hourWords(h), /^At most 6 at the same time today, around 6 AM\. Yesterday it was 6, around 11 PM\.$/);
  assert.equal(hourWords({ ...h, online: online.map(() => null) }), 'Nobody yet today.');
});
test('the lines beside a graph are round numbers from zero', () => {
  assert.deepEqual([0, 1, 7, 100_000, 29.3e9].map(marks), [
    [0, 1],
    [0, 1],
    [0, 2, 4, 6, 8],
    [0, 50_000, 100_000],
    [0, 10e9, 20e9, 30e9],
  ]);
  for (let n = 1; n < 1e6; n = Math.ceil(n * 1.3)) {
    const m = marks(n);
    assert.ok(m.at(-1) >= n && m.length <= 5 && m.every(Number.isInteger), `${n}: ${m}`);
  }
});
test('words under a graph never run into each other, and stay inside', () => {
  const words = fit(
    Array.from({ length: 30 }, (_, i) => [300 - i * 10, 'Mar 10']),
    50,
    300,
  );
  assert.ok(words.length > 2);
  const at = words.map((w) => w.x).sort((a, b) => a - b);
  assert.ok(at.every((x, i) => !i || x - at[i - 1] >= 6 * 7.4));
  assert.ok(at[0] >= 50 && at.at(-1) + 22 <= 300);
});
test('runs of a job: close ones are one mark, and the line goes back a week at least', () => {
  const run = (hours, ok = true) => ({ at: NOON - hours * HOUR, ok, name: 'Mar', value: 'Worked' }),
    lane = { name: 'Homes sold', runs: [run(200), run(2, false), run(1)] };
  const all = together(lane.runs, (at) => (at - NOON) / HOUR);
  assert.deepEqual(
    all.map((m) => m.runs.length),
    [1, 2],
  );
  assert.equal(runWords([lane]), '1 of 3 runs since Mar 2, 2027 did not work, the last one on Mar 10, 2027.');
  assert.equal(runWords([{ ...lane, runs: [run(1)] }]), '1 run since Mar 10, 2027, and it worked.');
  assert.equal(timeline([{ ...lane, runs: [run(1)] }], NOON).from, Date.parse('2027-03-03'));
  assert.ok(timeline([lane], NOON).feet.length >= 4);
});
