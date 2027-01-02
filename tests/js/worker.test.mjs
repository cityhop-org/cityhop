import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { wanted } from '../../worker/index.ts';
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
  assert.equal(await ask('trees/13089/0123456789.trees.json.gz'), 200);
  assert.equal(await ask('trees/13089/0123456789.trees.pack', 'bytes=10-29'), 206);
  assert.equal(await ask('trees/13089/0123456789.trees.pack'), 416);
  assert.equal(await ask('gates/13089/0123456789.gates.pack'), 404);
});
test('street networks are map files too, and nothing beside them', async () => {
  const env = { MAPS: { get: async () => ({ body: 'x' }) } },
    code = async (p) => (await worker.fetch(new Request('https://x.test/us/' + p), env)).status;
  assert.equal(await code('ways/36029/0123456789.ways.json.gz'), 200);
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
