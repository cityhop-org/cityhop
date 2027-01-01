import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { world } = await import('../../web/src/world.js'),
  { toLatLon, toLocal } = await import('../../web/src/geo.js');
const { spotLink, sharedSpot, send } = await import('../../web/src/share.js');
const set = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
test('a link brings back the same spot, direction and height', () => {
  world.idx = { origin: [40, -100] };
  const url = spotLink('06073', toLatLon(1234.5, -987.6), -2, 120.4),
    s = sharedSpot(url),
    p = toLocal(s.lat, s.lon);
  assert.match(url, /^\?town=06073&spot=[\d.]+,-[\d.]+,245,120$/);
  assert.ok(Math.hypot(p[0] - 1234.5, p[1] + 987.6) < 0.2);
  assert.ok(Math.cos(s.a + 2) > 0.9998);
  assert.equal(s.z, 120);
  world.idx = { origin: [40.03, -100.02] };
  const q = toLatLon(...toLocal(s.lat, s.lon));
  assert.ok(Math.abs(q[0] - s.lat) < 1e-9 && Math.abs(q[1] - s.lon) < 1e-9); // the map was rebuilt around another middle
});
test('on the ground the height is left out, and every direction is 0 to 359', () => {
  assert.equal(spotLink('nyc', [40.7, -74], 0, 0.4), '?town=nyc&spot=40.700000,-74.000000,0');
  for (const a of [-1e-9, Math.PI * 2, -Math.PI * 6, 6.2831]) assert.match(spotLink('nyc', [0, 0], a), /,0$/);
  assert.match(spotLink('nyc', [0, 0], -Math.PI / 2), /,270$/);
});
test('anything odd in the address bar is ignored', () => {
  for (const bad of [
    '',
    '?spot=',
    '?spot=1,2',
    '?spot=1,2,3,4,5',
    '?spot=,,',
    '?spot=1,2,',
    '?spot=1,2,x',
    '?spot=91,0,0',
    '?spot=0,181,0',
    '?spot=0,0,999',
    '?spot=0,0,0,301',
    '?spot=0,0,0,-1',
    '?spot=1e1,2,3',
    '?spot=0x1,2,3',
    '?spot=Infinity,0,0',
    '?spot=NaN,0,0',
    '?spot=%3Cb%3E,0,0',
    '?at=1,2,3',
  ])
    assert.equal(sharedSpot(bad), null, bad);
  assert.deepEqual(sharedSpot('?spot=40.7%2C-74%2C0'), { lat: 40.7, lon: -74, a: 0, z: 0 });
});
test('phones share, computers copy, and a refusal is told', async () => {
  const was = Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
    done = [],
    clipboard = {
      writeText: async (s) => {
        done.push(s);
      },
    },
    named = (name) => async () => {
      throw Object.assign(Error(), { name });
    };
  try {
    set('matchMedia', () => ({ matches: true }));
    set('navigator', {
      clipboard,
      share: async (d) => {
        done.push(d);
      },
    });
    assert.equal(await send('u', 't'), 'shared');
    assert.deepEqual(done, [{ title: 't', url: 'u' }]);
    set('navigator', { clipboard, share: named('AbortError') });
    assert.equal(await send('u', 't'), 'closed');
    assert.equal(done.length, 1);
    set('navigator', { clipboard, share: named('NotAllowedError') });
    assert.equal(await send('u', 't'), 'copied');
    assert.equal(done[1], 'u');
    set('matchMedia', () => ({ matches: false }));
    set('navigator', { clipboard, share: async () => assert.fail('a computer copies') });
    assert.equal(await send('v', 't'), 'copied');
    set('navigator', {});
    assert.equal(await send('u', 't'), 'refused');
    set('navigator', { clipboard: { writeText: named('NotAllowedError') } });
    assert.equal(await send('u', 't'), 'refused');
  } finally {
    delete globalThis.navigator;
    if (was) Object.defineProperty(globalThis, 'navigator', was);
    delete globalThis.matchMedia;
  }
});
