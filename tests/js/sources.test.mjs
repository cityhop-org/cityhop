import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LINES,
  SOURCES,
  on,
  turn,
  bones,
  everything,
  quick,
  onSource,
  sourceOf,
  here,
  notHere,
} from '../../web/src/sources.ts';
import { setConfig, ui } from '../../web/src/config.ts';
import { floor } from '../../web/src/square.ts';

test('a source can be switched off and on, and only its own listeners hear it', () => {
  everything();
  const heard = [];
  onSource('water', (y) => heard.push(y));
  turn('water', false);
  turn('trees', false);
  assert.ok(!on('water') && !on('trees') && on('roofs'));
  turn('water', true);
  assert.deepEqual(heard, [false, true]);
  everything();
  assert.deepEqual(ui.off, []);
});
test('only the bones leaves just the map itself', () => {
  bones();
  assert.deepEqual(
    SOURCES.filter((s) => on(s.id)).map((s) => s.id),
    ['osm'],
  );
  everything();
  assert.ok(SOURCES.every((s) => on(s.id)));
});
test('P switches the extras and nothing else', () => {
  everything();
  turn('water', false);
  assert.equal(quick(), false);
  assert.ok(!on('objects') && !on('plants') && !on('surfaces') && !on('wires') && !on('water') && on('roofs'));
  assert.equal(quick(), true);
  assert.ok(on('objects') && !on('water'));
  everything();
});
test('a broken saved choice does no harm', () => {
  setConfig({ off: 'water' });
  assert.deepEqual(ui.off, []);
  setConfig({ off: ['water', 3, '<b>', 'water'] });
  assert.deepEqual(ui.off, ['water']);
  everything();
});
test('bytes go to the source they came for', () => {
  for (const [u, id] of [
    ['data/nyc/0_1.json.gz', 'osm'],
    ['us/map/06073/a.pack', 'osm'],
    ['data/nyc/0_1.webp', 'photo'],
    ['us/photo/06073/a.pack', 'photo'],
    ['us/roofs/06073/a.roofs.json.gz', 'roofs'],
    ['data/nyc/water.json.gz', 'water'],
    ['us/sold/09001/a.sold.json.gz', 'sold'],
    ['data/nyc/objects.json.gz', 'objects'],
    ['us/districts/13089/a.districts.json.gz', 'districts'],
    ['us/zones/17031/a.zones.json.gz', 'zones'],
    ['us/flood/25025/a.flood.json.gz', 'flood'],
    ['us/fire/25025/a.fire.json.gz', 'fire'],
    ['data/nyc/prices.json.gz', 'prices'],
    ['us/trees/13089/a.trees.json.gz', 'scan'],
    ['us/trees/13089/a.trees.pack', 'scan'],
    ['us/gates/13089/a.gates.json.gz', 'gates'],
    ['us/parts/11001/a.parts.json.gz', 'parts'],
    ['us/find/06073/a.find.json.gz', 'more'],
    ['us/points/13089/a.points.json.gz', 'more'],
    ['us/points/13089/a.points.pack', 'more'],
    ['us/facts/24031/a.facts.json.gz', 'more'],
    ['us/people/24031/a.people.json.gz', 'more'],
    ['us/ethnicity/24031/a.ethnicity.json.gz', 'more'],
    ['us/facts/24031/a.facts.pack', 'more'],
  ])
    assert.equal(sourceOf(u), id, u);
});
test('a place only offers the sources it has', () => {
  const ids = (f, ...a) => here(f, ...a).map((s) => s.id),
    county = ids((k) => (k === 'water' ? 'us/x' : null), '06073');
  assert.ok(county.includes('water') && county.includes('trees'));
  assert.ok(!county.includes('roofs') && !county.includes('layers'));
  assert.ok(county.includes('plants') && !county.includes('wires'), 'no wires where no poles are known');
  const town = ids(null, null);
  assert.ok(town.includes('layers') && town.includes('photo') && !town.includes('roofs'));
});
test('without water the sea floor is level ground, and land keeps its height', () => {
  const o = { base: -3, h: [0, 1, 6, -2] };
  floor(o);
  let h = o.base;
  assert.deepEqual(
    o.h.map((d) => (h += d)),
    [0, 0, 4, 2],
  );
});
test('what a place does not have is named, so each source is in one of the two lists', () => {
  const only = (kinds) => (kind) => (kinds.includes(kind) ? 'x' : null),
    ids = (l) => l.map((s) => s.id);
  // A county with nothing but water, as most are.
  const gone = ids(notHere(only(['water']), '02020', false));
  for (const id of ['roofs', 'photo', 'sold', 'objects', 'wires']) assert.ok(gone.includes(id), id);
  assert.ok(!gone.includes('water') && !gone.includes('osm'));
  for (const a of [
    [only(['water']), '02020', false],
    [only(['water', 'objects', 'roofs']), '13089', false],
    [null, null, false],
  ])
    assert.deepEqual(ids([...here(...a), ...notHere(...a)]).sort(), ids(SOURCES).sort());
});
test('of the lines only that of the county is on at first, also for who was here before there were any', async () => {
  const { FALLBACK } = await import('../../web/src/config.ts');
  assert.deepEqual(
    LINES.filter((id) => !FALLBACK.off.includes(id)),
    ['counties'],
  );
  for (const [saved, off] of [
    [{ v: 3, off: ['water'] }, ['water', 'cities', 'zips', 'districts', 'zones', 'flood', 'fire']],
    [{ v: 4, off: ['water'] }, ['water', 'districts', 'zones', 'flood', 'fire']],
    [{ v: 5, off: [] }, ['zones', 'flood', 'fire']],
    [{ v: 6, off: [] }, ['flood', 'fire']],
    [{ v: 7, off: [] }, []],
    [{ v: 8, off: [] }, []],
    [{}, FALLBACK.off],
  ]) {
    globalThis.localStorage = { getItem: () => JSON.stringify(saved), setItem() {}, removeItem() {} };
    const { ui } = await import(`../../web/src/config.ts?${JSON.stringify(saved)}`);
    assert.deepEqual(ui.off, off);
  }
  delete globalThis.localStorage;
});
