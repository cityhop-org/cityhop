import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
await import('../../web/src/world.ts');
const { shorten, boardWidth, signs, BOARD } = await import('../../web/src/buildings/signs.ts');
const { plan } = await import('../../web/src/buildings/block.ts');
const tile = { ground: () => 0, aisles: [], lanes: [], streets: [{ x: -50, y: -6, dx: 200, dy: 0, l2: 40000, w: 8 }] };
const shops = (l, names, more = {}) =>
  plan(
    [
      [0, 0],
      [l, 0],
      [l, 12],
      [0, 12],
    ],
    [50, 3, 0x888888, 0, names.map((n, i) => [((i + 0.5) * l) / names.length, 2, n, 'cafe'])],
    0,
    { ...tile, ...more },
  ).signs;

test('a name keeps its letters while it fits, then ends in an ellipsis', () => {
  assert.equal(shorten('Corner Books', 1000), 'Corner Books');
  assert.match(shorten('Corner Books', 100), /^Corne?…$/);
  assert.equal(shorten('Corner Books', 10), '');
});
test('signs on one wall are the same height and never overlap, however tight it is', () => {
  for (const l of [40, 16]) {
    const list = shops(l, ['Subterranean Coffee Boutique', 'North Park Computers', 'Bo']).sort((a, b) => a.s - b.s);
    assert.equal(list.length, 3);
    for (const g of list) {
      assert.equal(g.h, BOARD);
      assert.equal(g.board, 'coffee');
      assert.ok(g.s - g.w / 2 >= -1e-6 && g.s + g.w / 2 <= l + 1e-6);
    }
    for (let i = 1; i < 3; i++) assert.ok(list[i].s - list[i].w / 2 >= list[i - 1].s + list[i - 1].w / 2);
  }
  assert.ok(Math.abs(shops(40, ['Bo'])[0].w - boardWidth('Bo')) < 1e-6);
});
test('places with a look of their own keep plain letters', () =>
  assert.equal(shops(40, ['Bo'], { letters: true })[0].board, false));
test('one mesh holds every sign of a tile', () => {
  assert.equal(signs([]), null);
  assert.equal(
    signs([...shops(40, ['A', 'B']), ...shops(40, ['C'], { letters: true })]).geometry.attributes.position.count,
    12,
  );
});
test('a courtyard has walls, the cut that leads to it has none', () => {
  const outline = [
      [0, 0],
      [30, 0],
      [30, 30],
      [0, 30],
      [0, 0],
      [10, 10],
      [10, 20],
      [20, 20],
      [20, 10],
      [10, 10],
    ],
    S = plan(outline, [200, 0, 0x888888, 0, []], 0, tile);
  assert.equal(S.edges.length, 8);
  assert.equal(S.plant, 0);
  assert.ok(
    plan(
      [
        [0, 0],
        [30, 0],
        [30, 30],
        [0, 30],
      ],
      [200, 0, 0, 0, []],
      0,
      tile,
    ).plant > 0,
  );
  assert.ok(S.edges.every((e) => Math.abs(e.l - Math.round(e.l)) < 1e-9));
});
