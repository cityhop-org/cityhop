import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { wanted } from '../../worker/index.ts';
import { Weather, kindIn, kindOf, placeIn } from '../../worker/weather.ts';
const pack = 'map/13089/0123456789.pack',
  env = {
    MAPS: {
      get: async (key, o) =>
        key === pack
          ? { size: 1000, body: 'x'.repeat(o.range.length) }
          : key === 'versions/13.json'
            ? { body: '{}' }
            : null,
    },
  };
const ask = (path, headers = {}, method = 'GET') =>
  worker.fetch(new Request('https://x.test/us/' + path, { headers, method }), env);
test('a piece of a pack comes back with the right headers', async () => {
  const r = await ask(pack, { range: 'bytes=100-199' });
  assert.equal(r.status, 206);
  assert.equal(r.headers.get('content-range'), 'bytes 100-199/1000');
  assert.equal((await r.text()).length, 100);
  assert.match(r.headers.get('cache-control'), /immutable/);
});
test('a piece has a tag, without which browsers do not keep it, and the lists that change have none', async () => {
  assert.equal((await ask(pack, { range: 'bytes=100-199' })).headers.get('etag'), '"0123456789"');
  assert.equal((await ask('versions/13.json')).headers.get('etag'), null);
});
test('a whole pack, or too much of one, is refused', async () => {
  for (const h of [{}, { range: 'bytes=0-' }, { range: 'bytes=0-99999999' }, { range: 'bytes=9-2' }])
    assert.equal((await ask(pack, h)).status, 416);
});
test('only map files can be asked for', async () => {
  for (const p of [
    '',
    'history/13/2027.json',
    'versions/',
    '../secret',
    'map/13089/',
    'versions/13.json/x',
    'map/1/0123456789.pack',
  ])
    assert.equal((await ask(p)).status, 404);
  assert.equal((await ask('versions/13.json')).status, 200);
  assert.equal((await ask('versions/13.json', {}, 'DELETE')).status, 405);
});
test('street objects are map files too', async () => {
  const key = 'objects/06073/0123456789.objects.json.gz',
    env = { MAPS: { get: async (k) => (k === key ? { body: 'x' } : null) } };
  assert.equal((await worker.fetch(new Request('https://x.test/us/' + key), env)).status, 200);
});
test('gates and real trees are map files too, the trees in pieces', async () => {
  const env = { MAPS: { get: async (_, o) => ({ body: 'x'.repeat(o?.range.length ?? 1), size: 1000 }) } },
    ask = async (p, range) =>
      (await worker.fetch(new Request('https://x.test/us/' + p, { headers: range ? { range } : {} }), env)).status;
  assert.equal(await ask('gates/13089/0123456789.gates.json.gz'), 200);
  assert.equal(await ask('parts/13089/0123456789.parts.json.gz'), 200);
  assert.equal(await ask('trees/13089/0123456789.trees.json.gz'), 200);
  assert.equal(await ask('trees/13089/0123456789.trees.pack', 'bytes=10-29'), 206);
  assert.equal(await ask('trees/13089/0123456789.trees.pack'), 416);
  assert.equal(await ask('origins/13089/0123456789.origins.json.gz'), 200);
  assert.equal(await ask('gates/13089/0123456789.gates.pack'), 404);
});
test('street networks are map files too, and nothing beside them', async () => {
  const env = { MAPS: { get: async () => ({ body: 'x' }) } },
    code = async (p) => (await worker.fetch(new Request('https://x.test/us/' + p), env)).status;
  assert.equal(await code('ways/36029/0123456789.ways.json.gz'), 200);
  assert.equal(await code('roads/36029/0123456789.roads.json.gz'), 200);
  assert.equal(await code('roads/36029/0123456789.roads.pack'), 404);
  for (const p of ['ways/36029/0123456789.ways.json', 'ways/36029/', 'ways/3602/0123456789.ways.json.gz'])
    assert.equal(await code(p), 404);
});
test('exact house numbers come in pieces, and nothing beside them is open', async () => {
  const mark = 'points/13089/0123456789.',
    env = { MAPS: { get: async (_, o) => ({ body: 'x'.repeat(o?.range.length ?? 1), size: 1000 }) } },
    ask = (p, range) => worker.fetch(new Request('https://x.test/us/' + p, { headers: range ? { range } : {} }), env);
  assert.equal((await ask(mark + 'points.json.gz')).status, 200);
  const piece = await ask(mark + 'points.pack', 'bytes=10-29');
  assert.equal(piece.status, 206);
  assert.equal((await piece.text()).length, 20);
  assert.match(piece.headers.get('cache-control'), /immutable/);
  assert.equal((await ask(mark + 'points.pack')).status, 416, 'never the whole list');
  for (const p of [
    mark + 'pack',
    mark + 'json.gz',
    mark + 'points.json',
    mark + 'points.csv',
    'points/13089/points.pack',
    'points/130/0123456789.points.pack',
    'points/13089/../0123456789.points.pack',
  ])
    assert.equal((await ask(p, 'bytes=0-9')).status, 404, p);
});
test('ranges', () => {
  assert.deepEqual(wanted('bytes=0-9', Infinity), { offset: 0, length: 10 });
  assert.equal(wanted('items=0-9', 99), null);
});
test('homes sold are map files too', async () => {
  const key = 'sold/09190/0123456789.sold.json.gz',
    env = { MAPS: { get: async (k) => (k === key ? { body: 'x' } : null) } };
  assert.equal((await worker.fetch(new Request('https://x.test/us/' + key), env)).status, 200);
});
test('facts about homes go out, a pack only in pieces, and no neighbours', async () => {
  const env = { MAPS: { get: async () => ({ body: 'x', size: 99 }) } },
    code = async (p, headers = {}) =>
      (await worker.fetch(new Request('https://x.test/us/' + p, { headers }), env)).status;
  assert.equal(await code('facts/24031/0123456789.facts.json.gz'), 200);
  assert.equal(await code('facts/24031/0123456789.facts.pack', { range: 'bytes=0-9' }), 206);
  assert.equal(await code('facts/24031/0123456789.facts.pack'), 416);
  for (const p of [
    'facts/24031/0123456789.facts.json',
    'facts/24031/done.json',
    'facts/24031/0123456789.owners.json.gz',
  ])
    assert.equal(await code(p), 404);
});
test('pieces of the street list can be asked for, and nothing beside them', async () => {
  const key = 'streets/0123456789/cam.json.gz',
    env = { MAPS: { get: async () => ({ body: 'x' }) } },
    code = async (p) => (await worker.fetch(new Request('https://x.test/us/' + p), env)).status;
  assert.equal(await code(key), 200);
  for (const p of [
    'streets/0123456789/',
    'streets/0123456789/ca.json.gz',
    'streets/x/cam.json.gz',
    'streets/0123456789/Cam!.json.gz',
  ])
    assert.equal(await code(p), 404);
});
test('what the jobs did can be read, for a minute at a time, and nothing beside it', async () => {
  const env = { MAPS: { get: async () => ({ body: '{}' }) } },
    ask = (p) => worker.fetch(new Request('https://x.test/us/' + p), env),
    r = await ask('status/jobs.json');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'public, max-age=60');
  assert.equal((await ask('status/storage.json')).status, 200);
  for (const p of ['status/', 'status/keys.json', 'status/jobs.json.gz', 'status/../jobs.json'])
    assert.equal((await ask(p)).status, 404, p);
});

// A stand-in for the weather service: no test asks the real one.
function service(t, answers) {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    const { hostname, pathname } = new URL(url);
    assert.equal(hostname, 'api.weather.gov');
    assert.match(o.headers['user-agent'], /cityhop\.org/);
    asked.push(pathname);
    const body = answers[pathname];
    if (body instanceof Error) throw body;
    return body ? Response.json(body) : new Response('no', { status: 404 });
  });
  return asked;
}
const seen = (p, minutes = 20) => ({
    properties: {
      timestamp: new Date(Date.now() - minutes * 6e4).toISOString(),
      stationName: 'Some Airport',
      temperature: { value: 1.5 },
      ...p,
    },
  }),
  sky = (amount, ...weather) => ({
    cloudLayers: [{ amount }],
    visibility: { value: 1000 },
    presentWeather: weather.map((w) => ({ weather: w, rawString: w })),
  }),
  cell = (spot, stations) => ({
    [`/points/${spot}`]: { properties: { gridId: 'OKX', gridX: 34, gridY: 41 } },
    '/gridpoints/OKX/34,41/stations': {
      features: stations.map((id) => ({ properties: { stationIdentifier: id } })),
    },
  }),
  weather = async (spot) => {
    const r = await worker.fetch(new Request(`https://x.test/us/weather/${spot}.json?me=1`), {});
    return { code: r.status, keep: r.headers.get('cache-control'), body: r.status === 200 ? await r.json() : null };
  };
test('the weather at a place, from the closest airport that has a fresh word on it', async (t) => {
  const asked = service(t, {
    ...cell('40.7,-74', ['D3101', 'KAAA', 'KBBB', 'KCCC']),
    '/stations/KAAA/observations/latest': seen(sky('CLR'), 300),
    '/stations/KBBB/observations/latest': seen(sky('OVC', 'snow')),
  });
  const r = await weather('40.7,-74.0');
  assert.equal(r.code, 200);
  assert.equal(r.keep, 'public, max-age=900');
  assert.deepEqual({ ...r.body, at: '' }, { kind: 'snow', at: '', station: 'Some Airport', c: 1.5 });
  assert.deepEqual(asked, [
    '/points/40.7,-74',
    '/gridpoints/OKX/34,41/stations',
    '/stations/KAAA/observations/latest',
    '/stations/KBBB/observations/latest',
  ]);
  await weather('40.7,-74.0');
  assert.equal(asked.length, 6, 'the stations are looked up once');
});
test('without an airport it is the forecast, and without an answer there is none', async (t) => {
  const hour = (shift) => new Date(Date.now() + shift * 3600e3).toISOString();
  service(t, {
    ...cell('61.2,-149.9', []),
    '/gridpoints/OKX/34,41/forecast/hourly': {
      properties: {
        periods: [
          {
            startTime: hour(-0.5),
            endTime: hour(0.5),
            temperature: 24,
            temperatureUnit: 'F',
            shortForecast: 'Light Snow',
          },
        ],
      },
    },
  });
  const r = await weather('61.2,-149.9');
  assert.equal(r.body.kind, 'snow');
  assert.equal(r.body.c, -4.4);
  assert.equal(r.body.station, undefined);
  const none = await weather('30.0,-90.0');
  assert.deepEqual([none.code, none.keep, none.body], [200, 'public, max-age=300', { kind: null }]);
  t.mock.restoreAll();
  service(t, { '/points/30.1,-90': Error('no network') });
  assert.deepEqual((await weather('30.1,-90.0')).body, { kind: null });
});
test('only places in the US, in steps of 0.1 degree, and no other address', async (t) => {
  const asked = service(t, {});
  for (const p of ['51.5,-0.1', '40.71,-74.01', '40.7,-74', '40.7,74.0', '-33.9,-151.2', '48.9,-200.0', '40.7,-74.0/x'])
    assert.equal((await weather(p)).code, 404, p);
  assert.equal(placeIn('weather/https://example.com.json'), null);
  assert.equal((await Weather.fetch(new Request('https://x.test/us/weather/stations.json'))).status, 404);
  assert.deepEqual(asked, [], 'nobody is asked for those');
  assert.deepEqual(placeIn('weather/40.7,-74.0.json'), [40.7, -74]);
});
test('the answer goes by the cache of its own entrypoint, without what someone added to the address', async () => {
  const seen = [],
    loop = { exports: { Weather: { fetch: async (r) => (seen.push(r.url), Response.json({ kind: 'fog' })) } } };
  await worker.fetch(new Request('https://x.test/us/weather/40.7,-74.0.json?x=1'), {}, loop);
  assert.deepEqual(seen, ['https://x.test/us/weather/40.7,-74.0.json']);
});
test('what a station sees becomes one of five kinds', () => {
  const of = (p) => kindOf({ ...p }),
    far = (amount, w) => ({ ...sky(amount, w), visibility: { value: 9000 } });
  assert.equal(of(sky('OVC', 'rain')), 'rain');
  assert.equal(of(sky('OVC', 'rain', 'snow')), 'snow');
  assert.equal(of(sky('OVC', 'fog')), 'fog');
  assert.equal(of(far('OVC', 'fog_mist')), 'cloudy', 'mist that one can see through');
  assert.equal(of(far('FEW', 'haze')), 'clear');
  assert.equal(of(sky('BKN')), 'cloudy');
  assert.equal(of({}), null);
  const near = sky('SCT', 'thunderstorms');
  near.presentWeather[0].inVicinity = true;
  assert.equal(of(near), 'clear', 'a storm somewhere near');
  for (const [words, kind] of Object.entries({
    'Chance Light Snow': 'cloudy',
    'Light Snow': 'snow',
    'Rain Showers': 'rain',
    'Patchy Fog': 'fog',
    'Partly Sunny': 'clear',
    'Mostly Cloudy': 'cloudy',
    Windy: null,
  }))
    assert.equal(kindIn(words), kind, words);
});
