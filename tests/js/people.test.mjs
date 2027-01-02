// How many people are here: the Worker's side and the page's, with made-up storage, a clock we turn ourselves and nobody asked for real.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../worker/index.ts';
import { People, answerIn, asker, pace, question, saidIn } from '../../worker/people.ts';
import { checkIn } from '../../web/src/here.ts';
import { ago, isPeople } from '../../web/src/numbers.ts';

const NOON = Date.parse('2027-03-10T12:00:00Z'),
  MINUTE = 60e3,
  // Made up, and nothing like a real one.
  KEYS = { CLOUDFLARE_ANALYTICS_TOKEN: 'made-up', CLOUDFLARE_ACCOUNT_ID: '0'.repeat(32) };
// The Worker with one object behind it. wake: the object was put to sleep, and starts again from what it stored.
function online(t, keys = {}, store = new Map()) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: NOON });
  const make = () =>
    new People(
      {
        storage: {
          get: async (k) => structuredClone(store.get(k)),
          put: async (k, v) => void store.set(k, structuredClone(v)),
        },
      },
      keys,
    );
  let object = make();
  const env = { PEOPLE: { getByName: () => object }, MAPS: { get: async () => null } },
    ask = (path, o) => worker.fetch(new Request('https://x.test/us/' + path, o), env);
  return {
    store,
    wake: () => (object = make()),
    here: async (said = { first: false }, from = '192.0.2.1', headers = {}) => {
      const r = await ask('here', {
        method: 'POST',
        headers: { 'cf-connecting-ip': from, ...headers },
        body: typeof said === 'string' ? said : JSON.stringify(said),
      });
      return { code: r.status, ...(await r.json()) };
    },
    look: async () => {
      const r = await ask('status/live.json');
      assert.equal(r.status, 200);
      const x = await r.json();
      assert.ok(isPeople(x), 'the page can read it');
      return x;
    },
  };
}
const person = (n) => `198.51.${n >> 8}.${n & 255}`;

test('people are online until they stop saying so, and a visit counts once', async (t) => {
  const { here, look } = online(t);
  assert.equal((await look()).online, 0);
  assert.deepEqual(await here({ first: true, state: '36' }), { code: 200, again: 60 });
  await here({ first: true, state: '06' }, person(2));
  assert.deepEqual([(await look()).online, (await look()).today], [2, 2]);
  for (let i = 0; i < 5; i++) {
    t.mock.timers.tick(i ? MINUTE - 3000 : MINUTE);
    await here();
    t.mock.timers.tick(3000);
    assert.equal((await look()).online, 1, 'one went on, the other left');
  }
  t.mock.timers.tick(2 * MINUTE);
  const x = await look();
  assert.deepEqual([x.online, x.today, x.month, x.since], [0, 2, 2, '2027-03-10']);
});
test('a new day and a new month start at nothing', async (t) => {
  const { here, look } = online(t);
  await here({ first: true });
  t.mock.timers.tick(864e5);
  assert.deepEqual([(await look()).today, (await look()).month], [0, 1]);
  await here({ first: true });
  assert.deepEqual([(await look()).today, (await look()).month], [1, 2]);
  t.mock.timers.tick(30 * 864e5);
  assert.deepEqual([(await look()).today, (await look()).month, (await look()).since], [0, 0, '2027-03-10']);
});
test('the totals are still there after the object has slept', async (t) => {
  const { here, look, wake } = online(t);
  await here({ first: true });
  wake();
  assert.deepEqual([(await look()).online, (await look()).month], [1, 1]);
});
test('nothing about anyone is stored', async (t) => {
  const { here, store } = online(t);
  await here({ first: true, state: '36', name: 'Someone' }, '203.0.113.77', {
    cookie: 'a=b',
    'user-agent': 'Some browser',
  });
  assert.deepEqual([...store.keys()].sort(), ['days', 'people']);
  assert.deepEqual(store.get('days'), {});
  const text = JSON.stringify([...store]);
  assert.doesNotMatch(text, /203\.0|Someone|a=b|browser/);
  assert.deepEqual(Object.keys(store.get('people')).sort(), [
    'checks',
    'day',
    'from',
    'hours',
    'month',
    'open',
    'since',
    'states',
    'today',
    'visits',
  ]);
});
test('a state is named from ten visits up', async (t) => {
  const { here, look } = online(t);
  for (let i = 0; i < 12; i++) await here({ first: true, state: i < 10 ? '32' : '56' }, person(i));
  assert.deepEqual((await look()).states, [['32', 10]]);
});
test('one person who sends thousands is not thousands of people', async (t) => {
  const { here, look, store } = online(t);
  let refused = 0;
  for (let i = 0; i < 3000; i++) if ((await here({ first: true })).code === 429) refused++;
  assert.equal(refused, 2970);
  assert.equal((await look()).today, 30);
  assert.equal(store.get('people').checks, 30, 'and the others do not use up the day');
  assert.equal((await here({ first: true }, person(2))).code, 200, 'someone else is still counted');
  // The second half of a long address is free to choose for whoever has it.
  assert.equal(asker('2001:db8:1:2:3:4:5:6'), asker('2001:db8:1:2:9:9:9:9'));
  assert.notEqual(asker('2001:db8:1:2:3:4:5:6'), asker('2001:db8:1:3:3:4:5:6'));
});
test('rubbish and other websites are refused', async (t) => {
  const { here, look } = online(t);
  for (const bad of [
    '',
    'x',
    '5',
    'null',
    '{}',
    '{"first":1}',
    '{"first":true,"state":"99"}',
    '{"first":true,"state":["36"]}',
  ])
    assert.equal((await here(bad)).code, 400, bad);
  assert.equal(saidIn(`{"first":true,"x":"${'x'.repeat(200)}"}`), null);
  assert.equal((await here({ first: true }, person(1), { 'sec-fetch-site': 'cross-site' })).code, 403);
  assert.equal((await here({ first: true }, person(1), { 'sec-fetch-site': 'same-origin' })).code, 200);
  assert.equal((await look()).today, 1);
});
test('on a busy day pages ask less often, and then not until midnight', async (t) => {
  assert.deepEqual(
    [0, 7999, 8000, 13000, 19999, 20000].map((n) => pace(n, null)),
    [60, 60, 120, 300, 300, 0],
  );
  assert.deepEqual(
    [59_999, 60_000, 80_000].map((n) => pace(5, n)),
    [60, 300, 0],
    'the map files go first',
  );
  const { here, look, store, wake } = online(t);
  await here({ first: true });
  store.get('people').checks = 20_000;
  wake();
  const { again } = await here({ first: true });
  assert.ok(again >= 12 * 3600 && again <= 12 * 3600 + 601, `${again}`);
  assert.deepEqual([(await look()).online, (await look()).today], [null, 2], 'visits still count');
});
test('without the counter, or with a broken one, map files go on', async () => {
  const MAPS = { get: async () => ({ body: '{}' }) },
    broken = {
      getByName() {
        throw Error('over the limit');
      },
    };
  for (const PEOPLE of [undefined, broken, { getByName: () => ({ fetch: () => Promise.reject(Error('gone')) }) }]) {
    const ask = async (p, o) => (await worker.fetch(new Request('https://x.test/us/' + p, o), { MAPS, PEOPLE })).status;
    assert.equal(await ask('status/live.json'), 503);
    assert.equal(await ask('here', { method: 'POST', body: '{"first":true}' }), 503);
    assert.equal(await ask('versions/13.json'), 200);
    assert.equal(await ask('here'), 404);
    assert.equal(await ask('versions/13.json', { method: 'POST' }), 405);
  }
});

// What Cloudflare would say.
const ANSWER = {
  data: {
    viewer: {
      accounts: [
        {
          worker: [{ sum: { requests: 1200 } }, { sum: { requests: 34 } }],
          use: [
            { sum: { requests: 5000 }, dimensions: { actionType: 'GetObject' } },
            { sum: { requests: 7 }, dimensions: { actionType: 'HeadObject' } },
            { sum: { requests: 90 }, dimensions: { actionType: 'PutObject' } },
            { sum: { requests: 2 }, dimensions: { actionType: 'ListObjects' } },
            { sum: { requests: 400 }, dimensions: { actionType: 'DeleteObject' } },
          ],
          stored: [{ max: { objectCount: 42, payloadSize: 9000, metadataSize: 10 }, dimensions: {} }],
        },
      ],
    },
  },
};
function cloudflare(t, answer) {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    assert.equal(url, 'https://api.cloudflare.com/client/v4/graphql');
    assert.equal(o.headers.authorization, 'Bearer made-up');
    asked.push(JSON.parse(o.body).query);
    const x = answer();
    if (x instanceof Error) throw x;
    return x;
  });
  return asked;
}
test('without the key nobody is asked, and the page hears that it is not connected', async (t) => {
  const asked = cloudflare(t, () => Response.json(ANSWER)),
    { look, here } = online(t);
  await here({ first: true });
  const x = await look();
  assert.deepEqual([x.connected, x.cloud, asked.length], [false, null, 0]);
});
test('Cloudflare is asked once in a quarter of an hour, however many look', async (t) => {
  const asked = cloudflare(t, () => Response.json(ANSWER)),
    { look, here, wake } = online(t, KEYS);
  const all = await Promise.all(Array.from({ length: 50 }, look));
  for (const x of all)
    assert.deepEqual(x.cloud, {
      at: '2027-03-10T12:00:00.000Z',
      requests: 1234,
      reads: 5007,
      writes: 92,
      files: 42,
      bytes: 9010,
    });
  for (let i = 0; i < 14; i++) {
    t.mock.timers.tick(MINUTE);
    await here({ first: true }, person(i));
    wake();
    await look();
  }
  assert.equal(asked.length, 1, 'also when the object slept in between');
  t.mock.timers.tick(2 * MINUTE);
  await look();
  assert.equal(asked.length, 2);
  assert.match(asked[0], /datetime_geq: "2027-03-01T00:00:00\.000Z"/);
  assert.equal(JSON.stringify(all).includes('made-up'), false);
});
test('when Cloudflare does not answer, people are still counted, the key stays out of sight, and we wait before asking again', async (t) => {
  const said = [];
  t.mock.method(console, 'warn', (...x) => said.push(x.join(' ')));
  const wrong = [
      () => Error('made-up was refused'),
      () => new Response('made-up', { status: 403 }),
      () => new Response('<html>'),
      () => Response.json({ data: null, errors: [{ message: 'made-up' }] }),
    ],
    asked = cloudflare(t, () => wrong[asked.length - 1]()),
    { look, here } = online(t, KEYS);
  for (let i = 0; i < wrong.length; i++) {
    await here({ first: true }, person(i));
    const x = await look();
    await look();
    assert.deepEqual([x.connected, x.cloud, x.today, asked.length], [true, null, i + 1, i + 1]);
    t.mock.timers.tick(16 * MINUTE);
  }
  assert.equal(said.length, 4);
  assert.doesNotMatch(said.join(), /made-up/);
});
test('a part Cloudflare leaves out is not known, and not zero', () => {
  const only = (o) => answerIn({ data: { viewer: { accounts: [o] } } }, NOON);
  assert.deepEqual(only({ stored: [] }), {
    at: '2027-03-10T12:00:00.000Z',
    requests: null,
    reads: null,
    writes: null,
    files: null,
    bytes: null,
  });
  assert.equal(only({ worker: [] }).requests, 0);
  for (const x of [null, {}, { data: { viewer: { accounts: [] } } }]) assert.equal(answerIn(x, NOON), null);
  assert.ok(question('0'.repeat(32), NOON).includes('bucketName: "cityhop-public"'));
});

// The page's side. send answers what the test wants.
function page(t, answer) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: NOON });
  const sent = [],
    it = { shown: true, state: '36' },
    c = checkIn({
      visible: () => it.shown,
      state: () => it.state,
      send: async (body) => {
        sent.push(JSON.parse(body));
        return answer();
      },
    }),
    // A minute at a time, and room in between for what waits for an answer.
    wait = async (ms) => {
      for (let left = ms; left > 0; left -= 5000) {
        t.mock.timers.tick(Math.min(5000, left));
        for (let i = 0; i < 5; i++) await null;
      }
    };
  return { sent, it, c, wait };
}
test('a page says it is here once a minute, its first time and each state once', async (t) => {
  const { sent, it, wait } = page(t, () => ({ again: 60 }));
  await wait(1000);
  assert.equal(sent.length, 0);
  await wait(3 * MINUTE);
  it.state = '34';
  await wait(MINUTE);
  it.state = '36';
  await wait(MINUTE);
  assert.deepEqual(sent, [
    { first: true, state: '36' },
    { first: false },
    { first: false },
    { first: false, state: '34' },
    { first: false },
  ]);
});
test('a page in the back or left alone is quiet, and does not ask more often when it comes back', async (t) => {
  const { sent, it, c, wait } = page(t, () => ({ again: 60 }));
  await wait(MINUTE);
  it.shown = false;
  c.look();
  await wait(5 * MINUTE);
  assert.equal(sent.length, 1);
  for (let i = 0; i < 20; i++) {
    it.shown = !it.shown;
    c.look();
    await wait(1000);
  }
  assert.equal(sent.length, 2);
  it.shown = true;
  c.look();
  c.touch();
  await wait(60 * MINUTE);
  assert.ok(sent.length < 19, 'nobody touched it for a quarter of an hour');
  const quiet = sent.length;
  c.touch();
  await wait(5000);
  assert.equal(sent.length, quiet + 1);
});
test('a page does as it is told, and leaves it after three failures', async (t) => {
  const slow = page(t, () => ({ again: 300 }));
  await slow.wait(11 * MINUTE);
  assert.equal(slow.sent.length, 3);
  t.mock.timers.reset();
  for (const bad of [() => Promise.reject(Error('blocked')), () => ({}), () => ({ again: 0 }), () => null]) {
    const { sent, c, wait } = page(t, bad);
    for (let i = 0; i < 60; i++) {
      c.touch();
      await wait(MINUTE);
    }
    assert.equal(sent.length, 3);
    t.mock.timers.reset();
  }
});
test('how long ago, in words', () => {
  assert.deepEqual([-5, 20e3, MINUTE, 14 * MINUTE, 300 * MINUTE].map(ago), [
    'just now',
    'just now',
    '1 minute ago',
    '14 minutes ago',
    '5 hours ago',
  ]);
});
