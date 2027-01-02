// The places that matter to someone: kept in this browser, at most two, and read back with care. And where a row of the search leads.
import './fake-canvas.mjs';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { forget, keep, KEY, myPlaces, onMine, reread } from '../../web/src/my-places.ts';
import { hitOf } from '../../web/src/lookup.ts';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, v),
  removeItem: (k) => store.delete(k),
};
const spot = (name, o = {}) => ({ name, title: '12 Maple St', sub: '00000', at: [33.7, -84.3], county: '13121', ...o }),
  names = () => myPlaces().map((p) => p.name);
beforeEach(() => {
  store.clear();
  reread();
});
test('one or two are kept, and read back', () => {
  let told = 0;
  onMine(() => told++);
  assert.ok(keep(spot('Work')));
  keep(spot('Family'));
  reread();
  assert.deepEqual(names(), ['Work', 'Family']);
  keep(spot('Work', { title: '7 Oak Ln' }));
  assert.deepEqual(names(), ['Work', 'Family'], 'the new work takes the place of the old');
  assert.equal(myPlaces()[0].title, '7 Oak Ln');
  keep(spot('Gym'));
  assert.deepEqual(names(), ['Family', 'Gym']);
  assert.equal(told, 5);
});
test('the last one that goes leaves nothing behind', () => {
  keep(spot('Work'));
  forget('Work');
  assert.deepEqual(names(), []);
  assert.equal(store.has(KEY), false);
});
test('what is damaged is left out', () => {
  const list = (...places) => store.set(KEY, JSON.stringify({ v: 1, places }));
  for (const bad of [
    spot(''),
    spot('A', { at: [133, 0] }),
    spot('B', { county: 'x' }),
    spot('C', { title: 7 }),
    null,
  ]) {
    list(bad, spot('Work'));
    reread();
    assert.deepEqual(names(), ['Work']);
  }
  for (const text of ['', '{', '[]', '{"v":9,"places":[]}']) {
    store.set(KEY, text);
    reread();
    assert.deepEqual(names(), []);
  }
});
test('without storage they last for the visit, and it says so', () => {
  const was = globalThis.localStorage;
  globalThis.localStorage = {
    getItem() {
      throw Error('off');
    },
    setItem() {
      throw Error('off');
    },
  };
  reread();
  assert.equal(keep(spot('Work')), false);
  assert.deepEqual(names(), ['Work']);
  globalThis.localStorage = was;
});
test('a row of the search leads to a spot', async () => {
  const row = { title: 'A', sub: 'B', name: '', kind: '' },
    origin = async (c) => (c === '13121' ? [33.8, -84.4] : null);
  assert.deepEqual(await hitOf({ ...row, href: '?town=13121&near=33.7,-84.3' }, origin), {
    ...{ title: 'A', sub: 'B', at: [33.7, -84.3], county: '13121' },
  });
  const hit = await hitOf({ ...row, how: 'exact', href: '?town=13121&at=0,0,0&home=x' }, origin);
  assert.equal(hit.sub, 'B, exact');
  assert.ok(Math.hypot(hit.at[0] - 33.8, hit.at[1] + 84.4) < 1e-6);
  assert.equal((await hitOf({ ...row, ask: 'A, GA' }, origin)).ask, 'A, GA');
  for (const href of [undefined, './', '?town=nyc&at=0,0,0', '?town=13121', '?town=99999&at=0,0,0'])
    assert.equal(await hitOf({ ...row, href }, origin), null, href);
});
