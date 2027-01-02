// Flood zones and wildfire: which zone a spot is in, what the card says, and that what nobody knows is never told as "no risk".
import test from 'node:test';
import assert from 'node:assert/strict';
import { fireAt, floodAt, isFire, isFlood, readFlood } from '../../web/src/risk-files.ts';
import { FIRE, FLOOD, MEANS } from '../../web/src/risk-kinds.ts';
import { closed } from '../../web/src/risk-paint.ts';
import worker from '../../worker/index.ts';
const SAME = { s: 1, x: 0, y: 0 },
  about = {
    source: 'Made-up maps',
    url: 'https://example.org/',
    licence: 'CC0',
    licence_url: 'https://example.org/cc0',
  };
// AE is a square of 100 m, and X with moderate risk another one right beside it. They share the line in the middle, which is there once.
const file = {
    ...about,
    published: '2026-03-04',
    mapped: 'all',
    error: 5,
    zones: [
      [FLOOD.indexOf('high'), 'AE', [0, 1]],
      [FLOOD.indexOf('moderate'), 'X', [0, 2]],
    ],
    lines: [
      [100, 0, 0, 100],
      [100, 100, -100, 0, 0, -100, 100, 0],
      [100, 100, 100, 0, 0, -100, -100, 0],
    ],
  },
  d = readFlood(file, SAME);
test('a border is in the file once, and both sides of it are told apart', () => {
  assert.ok(isFlood(file));
  assert.deepEqual(floodAt(d, [50, 50]), { kind: 'high', name: 'AE', near: null });
  assert.deepEqual(floodAt(d, [160, 50]), { kind: 'moderate', name: 'X', near: null });
  const { near } = floodAt(d, [110, 50]);
  assert.deepEqual([near.name, near.far], ['AE', 10]);
});
test('outside every zone it is zone X only where the whole county is on the map', () => {
  const far = [5000, 5000];
  assert.deepEqual(floodAt(d, far), { kind: 'minimal', name: 'X', near: null });
  assert.equal(floodAt({ ...d, mapped: 'part' }, far).kind, 'elsewhere');
  assert.equal(floodAt({ ...d, mapped: 'none' }, far).kind, 'unmapped');
});
test('no word for what is not known says that there is no risk', () => {
  for (const k of ['unknown', 'unmapped', 'elsewhere', 'minimal']) {
    assert.doesNotMatch(MEANS[k][0], /low|safe|no risk/i, k);
    assert.match(MEANS[k][1], /nothing about the risk|flooding is possible|not the same as no risk/, k);
  }
});
test('every line about a zone fits on the card', () => {
  for (const [k, zones] of [
    ['coast', ['VE', 'V']],
    ['high', ['AE', 'A99']],
    ['floodway', ['AE']],
    ['moderate', ['X']],
    ['levee', ['X']],
    ['minimal', ['X']],
    ['unknown', ['D']],
    ['elsewhere', ['']],
  ])
    for (const z of zones) assert.ok(`Flood zone ${z}: ${MEANS[k][0]}`.length <= 33, k);
  assert.ok(Math.max(...FIRE.map((w) => `Wildfire: ${w} to very high`.length)) <= 33);
});
test('a file with a line missing, a zone nobody knows or no date is refused as a whole', () => {
  for (const bad of [
    { ...file, lines: file.lines.slice(0, 2) },
    { ...file, zones: [[99, 'AE', [0]]] },
    { ...file, zones: [[1.5, 'AE', [0]]] },
    { ...file, mapped: 'maybe' },
    { ...file, published: undefined },
    { ...file, source: undefined },
  ])
    assert.ok(!isFlood(bad));
  assert.equal(isFlood.mend, undefined, 'a zone that is dropped would read as minimal hazard');
});
test('the lines of a zone close to a ring, whichever way they run', () => {
  const rings = closed(d.zones[0].lines);
  assert.equal(rings.length, 1);
  assert.deepEqual(rings[0][0], rings[0].at(-1));
});
const fire = {
  ...about,
  made: '2024',
  land: '2022',
  cell: 240,
  x: -480,
  y: 480,
  rows: ['0123', '-4..', '0000', '0000'],
};
test('wildfire: the class of a spot, the worst one around it, and none where the map has no number', () => {
  assert.ok(isFire(fire));
  const at = (x, y) => fireAt({ ...fire, move: SAME }, [x, y]);
  assert.deepEqual(at(-470, 470), { level: 0, worst: 4 });
  assert.deepEqual([FIRE[at(10, 470).level], FIRE[at(250, 470).level]], ['medium', 'high']);
  assert.equal(at(-470, 100), null, 'no number');
  assert.equal(at(100, 100), null, 'another county');
  assert.equal(at(9999, 0), null);
  assert.ok(!isFire({ ...fire, rows: ['01', '0'] }));
  assert.ok(!isFire({ ...fire, rows: ['05'] }));
});
test('a county next door counts from its own middle', () => {
  const move = { s: 2, x: 1000, y: -500 };
  assert.equal(floodAt(readFlood(file, move), [1100, -400]).name, 'AE');
  assert.equal(fireAt({ ...fire, move }, [1000 + 20, -500 + 940]).level, 2);
});
test('both are map files, and nothing beside them can be asked for', async () => {
  const MAPS = { get: async () => ({ body: 'x', size: 1 }) },
    ask = async (key) => (await worker.fetch(new Request(`https://example.org/us/${key}`), { MAPS })).status;
  for (const k of ['flood', 'fire']) {
    assert.equal(await ask(`${k}/25025/0123456789.${k}.json.gz`), 200);
    assert.equal(await ask(`${k}/25025/0123456789.json.gz`), 404);
  }
});
