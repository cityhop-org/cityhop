// Fetching exact house numbers: the small list once, then one piece of the pack. And what happens when a file is broken or not there.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import { gzipSync } from 'node:zlib';
import { exactOf, pointsOf } from '../../web/src/files.ts';
import { net } from '../../web/src/net.ts';
const MARK = '0123456789',
  source = {
    name: 'Made-up County',
    url: 'https://x.test/a',
    licence: 'CC BY',
    licence_url: 'https://x.test/by',
    edited: '2026-01-02',
  },
  oak = gzipSync(JSON.stringify([['Oak St', '00501', [10, 2], [5, 5], [1, 1]]])),
  elm = gzipSync(JSON.stringify([['Elm St', '00501', [1], [0], [0]]])),
  pack = Buffer.concat([oak, elm]),
  index = { source, count: 3, pieces: { oak: [0, oak.length], elm: [oak.length, elm.length] } };
// A county of its own for each test, because what came is kept.
let county = 10000;
function online(files) {
  const code = String(++county),
    asked = [],
    all = { 'points.json.gz': gzipSync(JSON.stringify(index)), 'points.pack': pack, ...files };
  mock.method(console, 'warn', () => {});
  mock.method(globalThis, 'fetch', async (u, how) => {
    const path = u.split('?')[0];
    asked.push(path.split('.').slice(1).join('.') + (how?.headers.Range ? ' ' + how.headers.Range : ''));
    if (path.startsWith('us/versions/'))
      return new Response(JSON.stringify({ [code]: files === null ? { map: MARK } : { points: MARK } }));
    const body = all[path.replace(`us/points/${code}/${MARK}.`, '')];
    if (!body) return new Response('', { status: 404 });
    if (body instanceof Error) throw body;
    const part = /=(\d+)-(\d+)/.exec(how?.headers.Range ?? '');
    return part ? new Response(body.subarray(+part[1], +part[2] + 1), { status: 206 }) : new Response(body);
  });
  return { code, asked, all };
}
test.beforeEach(() => mock.restoreAll());
test.afterEach(() => mock.restoreAll());
test('a street brings the list and its own piece, once, and the bytes count as search', async () => {
  const { code, asked } = online({}),
    before = net.by.more ?? 0,
    got = await exactOf(code, 'north oak street');
  assert.deepEqual(got.source, source);
  assert.deepEqual(got.streets[0].spots, [
    [10, 5, 1],
    [12, 10, 2],
  ]);
  await exactOf(code, 'oak street');
  assert.deepEqual(asked, ['json', 'points.json.gz', `points.pack bytes=0-${oak.length - 1}`]);
  assert.equal(net.by.more - before, gzipSync(JSON.stringify(index)).length + oak.length);
  assert.equal((await exactOf(code, 'elm street')).streets[0].name, 'Elm St');
  assert.equal(await exactOf(code, 'pine street'), null);
  assert.equal(asked.length, 4, 'a street that is not on the list asks for nothing');
});
test('a county without exact numbers costs no request', async () => {
  const { code, asked } = online(null);
  assert.equal(await exactOf(code, 'oak street'), null);
  assert.deepEqual(asked, ['json'], 'only the list of files, which is needed anyway');
});
test('broken files leave the search as it was', async () => {
  const gz = (x) => gzipSync(JSON.stringify(x));
  for (const files of [
    { 'points.json.gz': undefined },
    { 'points.json.gz': Buffer.from('not zipped') },
    { 'points.json.gz': gz([]) },
    { 'points.json.gz': gz({ ...index, source: {} }) },
    { 'points.json.gz': gz({ ...index, pieces: { oak: [0, 9999] } }) },
    { 'points.json.gz': gz({ ...index, pieces: { oak: [3, 20] } }) },
    { 'points.pack': undefined },
    { 'points.pack': oak.subarray(0, 20) },
    { 'points.pack': Buffer.alloc(200) },
  ])
    assert.equal(await exactOf(online(files).code, 'oak street'), null);
});
test('after a failure of the network the next question asks again', async () => {
  const o = online({ 'points.pack': Error('offline') });
  assert.equal(await exactOf(o.code, 'oak street'), null);
  o.all['points.pack'] = pack;
  assert.equal((await exactOf(o.code, 'oak street')).streets.length, 1);
  assert.ok(await pointsOf(o.code));
});
