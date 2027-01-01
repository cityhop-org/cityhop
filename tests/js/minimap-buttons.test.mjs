// Clicks the small map's buttons in a made-up county with one town, without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import './fake-canvas.mjs';
const stroked = [],
  arcs = [],
  pen = new Proxy(
    {},
    {
      get: (o, k) =>
        k === 'stroke'
          ? (p) => stroked.push(p)
          : k === 'arc'
            ? (...a) => arcs.push(a)
            : (o[k] ?? (() => ({ width: 0, addColorStop() {} }))),
      set: (o, k, v) => ((o[k] = v), true),
    },
  );
class Thing {
  constructor() {
    Object.assign(this, {
      kids: [],
      style: {},
      dataset: {},
      attributes: {},
      hidden: false,
      disabled: false,
      title: '',
      clientWidth: 440,
      clientHeight: 300,
    });
  }
  append(...k) {
    for (const c of k) {
      this.kids.push(c);
      if (c instanceof Thing) c.parent = this;
    }
  }
  remove() {
    this.parent.kids = this.parent.kids.filter((k) => k !== this);
  }
  prepend(...k) {
    this.kids.unshift(...k);
  }
  replaceChildren(...k) {
    this.kids = k;
  }
  blur() {}
  getContext() {
    return pen;
  }
  setAttribute(k, v) {
    this.attributes[k] = String(v);
  }
  get textContent() {
    return this.kids.map((k) => k.textContent ?? k).join('');
  }
  set textContent(t) {
    this.kids = [t];
  }
  click() {
    if (!this.disabled && !this.hidden) this.onclick();
  }
} // as in a browser: a button that is off ignores the click
document.createElement = () => new Thing();
document.documentElement = new Thing();
globalThis.devicePixelRatio = 1;
globalThis.Path2D = class {
  moveTo() {}
  lineTo() {}
  closePath() {}
};
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '#fff', fontFamily: 'mono' });
globalThis.location = { search: '?town=06073' };
const ring = (s) => [-s, -s, 2 * s, 0, 0, 2 * s, -2 * s, 0],
  zip = (o) => new Response(gzipSync(JSON.stringify(o)));
const map = {
  town: 'Made Up County',
  whole: true,
  main: [],
  side: [],
  counties: [['Made Up', [0, 0], [ring(9000)]]],
  cities: [['Smallville', [0, 0], [ring(2000)]]],
};
let sales;
const sold = new Promise((ok) => (sales = ok));
globalThis.fetch = async (u) =>
  u.endsWith('around.json.gz') ? zip({ map }) : u.endsWith('sold.json.gz') ? sold : new Response('', { status: 404 });

const { minimap } = await import('../../web/src/minimap.ts'),
  { setConfig, ui } = await import('../../web/src/config.ts').then((m) => ({ setConfig: m.setConfig, ui: () => m.ui }));
const { tiles } = await import('../../web/src/world.ts');
const parts = { canvas: new Thing(), '.seg': new Thing(), span: new Thing(), '.over': new Thing() },
  root = Object.assign(new Thing(), { querySelector: (q) => parts[q] });
const { build } = await import('../../web/src/tile-mesh.ts'),
  { Texture } = await import('../../web/vendor/three.module.min.js'),
  { readFileSync } = await import('node:fs'),
  { gunzipSync } = await import('node:zlib');
const street = {
  i: 0,
  j: 0,
  places: [],
  lines: [
    [
      [
        [0, 0],
        [50, 0],
      ],
      true,
    ],
    [
      [
        [0, 0],
        [0, 50],
      ],
      false,
    ],
  ],
};
tiles.set('0_0', street);
const paint = await minimap(root);
const button = (row, name) => parts[row].kids.find((b) => b.textContent === name),
  view = (n) => button('.seg', n),
  chip = (n) => button('.over', n),
  on = (b) => b.attributes['aria-pressed'] === 'true';
const begin = (where, ...over) => {
  setConfig({ over });
  view(where).click();
};

for (const far of ['City', 'County'])
  for (const name of ['Food', 'Coffee', 'Shops', 'Schools'])
    test(`${name} on ${far} goes to Near and turns on`, () => {
      begin(far);
      assert.ok(on(view(far)) && !on(chip(name)));
      chip(name).click();
      assert.ok(on(view('Near')), 'the map should move to Near');
      assert.ok(on(chip(name)), name + ' should be on');
    });
test('a layer left on is shown again, not switched off', () => {
  begin('City', 'coffee');
  assert.ok(!on(chip('Coffee')), 'City has no coffee dots, so the button must not look on');
  chip('Coffee').click();
  assert.ok(on(view('Near')) && on(chip('Coffee')));
  assert.deepEqual(ui().over, ['coffee']);
});
test('on Near a second click turns it off and the map stays', () => {
  begin('Near');
  chip('Food').click();
  assert.ok(on(chip('Food')));
  chip('Food').click();
  assert.ok(!on(chip('Food')) && on(view('Near')));
});
test('the town shows the streets around you, the county does not', () => {
  const drawn = () => {
    stroked.length = 0;
    paint();
    return (street.plan || []).filter((p) => stroked.includes(p)).length;
  };
  begin('City');
  assert.equal(drawn(), 2);
  begin('County');
  assert.equal(drawn(), 0);
  begin('Near');
  assert.equal(drawn(), 2);
});
test('Sold is hidden until there are sales to show, then works on City', async () => {
  begin('City');
  assert.ok(chip('Sold').hidden);
  (await import('../../web/src/files.ts')).begin(); // a county's sales are only asked for once the ride has begun
  sales(zip({ newest: '2026-11', squares: { '0_0': [[10, 10, 500, '2026-11', 0, '1 Main St']] } }));
  for (let i = 0; i < 50 && chip('Sold').hidden; i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(!chip('Sold').hidden);
  chip('Sold').click();
  assert.ok(on(chip('Sold')) && on(view('City')));
});
test('Schools shows schools, and not everything else without a name of its own', () => {
  const dots = (cats) => {
    street.places = cats.map((cat) => ({ cat, x: 5, y: 5 }));
    arcs.length = 0;
    paint();
    return arcs.filter((a) => a[2] === 3.6).length;
  };
  begin('Near', 'civic');
  assert.equal(dots(['school', 'kindergarten', 'university', 'college']), 4);
  assert.equal(dots(['bicycle_rental', 'post_box', 'theatre', 'fortune_teller', 'place_of_worship']), 0);
  begin('Near', 'food');
  assert.equal(dots(['restaurant', 'school']), 1);
  street.places = [];
});
test('a square as the game builds it can be drawn on the map', () => {
  const o = JSON.parse(gunzipSync(readFileSync(new URL('../fixtures/houses.json.gz', import.meta.url)))),
    t = { i: 1, j: 0 };
  build(t, o, new Texture());
  tiles.set('1_0', t);
  begin('Near');
  stroked.length = 0;
  paint();
  assert.ok(stroked.length > 1);
  begin('City');
  paint();
  tiles.delete('1_0');
});
