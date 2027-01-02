import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
await import('../../web/src/world.ts');
const { shorten, boardWidth, signs, BOARD } = await import('../../web/src/buildings/signs.ts');
// Every letter is as wide as on a board.
document.createElement('canvas').getContext('2d').measureText = (text) => ({ width: text.length * 20.4 });
const { Sheet, STEP, ROW, WIDE, HIGH } = await import('../../web/src/buildings/sheet.ts');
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
  const mesh = signs([...shops(40, ['A', 'B']), ...shops(40, ['C'], { letters: true })]);
  assert.equal(mesh.geometry.attributes.position.count, 12);
  mesh.material.dispose();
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
test('a sign is the same however many squares have the letters: only which ones they are is kept with the square', () => {
  const sheet = new Sheet(),
    cells = sheet.name('ABBA');
  assert.equal(cells.length, 4);
  assert.equal(cells[0], cells[3]);
  assert.equal(cells[1], cells[2]);
  assert.notEqual(cells[0].x, cells[1].x);
  const before = sheet.texture.version;
  sheet.name('AB');
  assert.equal(sheet.texture.version, before, 'nothing new to send to the chip');
});
test('every place on a sheet fits in a byte, no two overlap, and a full one says so', () => {
  const sheet = new Sheet(),
    seen = [];
  for (let c = 0x4e00; ; c++) {
    const cells = sheet.name(String.fromCodePoint(c));
    if (!cells) break;
    assert.equal(cells.length, 2, 'as wide as two others');
    seen.push(...cells);
    assert.ok(seen.length < 5000, 'it never fills');
  }
  assert.ok(seen.length > 500);
  for (const { x, y, w } of seen) {
    assert.ok(Number.isInteger(x / STEP) && x / STEP < 256 && y % ROW === 0 && y + ROW <= HIGH && x + w <= WIDE);
  }
  seen.sort((a, b) => a.y - b.y || a.x - b.x);
  for (let i = 1; i < seen.length; i++)
    assert.ok(seen[i].y > seen[i - 1].y || seen[i].x >= seen[i - 1].x + seen[i - 1].w + 7);
});
test('a full sheet makes room: the next square gets a new one, and the old one goes with its last square', () => {
  const text = (from) => Array.from({ length: 12 }, (_, i) => String.fromCodePoint(0x5000 + from * 12 + i)).join(''),
    sheets = new Map();
  for (let n = 0; n < 60; n++) {
    const mesh = signs(shops(60, [text(n)])),
      seen = { uniforms: {}, vertexShader: '', fragmentShader: '' };
    assert.ok(mesh, 'no sign is left out');
    mesh.material.onBeforeCompile(seen);
    const { value } = seen.uniforms.uSheet;
    if (!sheets.has(value)) {
      const own = { meshes: [], gone: 0 };
      value.addEventListener('dispose', () => own.gone++);
      sheets.set(value, own);
    }
    sheets.get(value).meshes.push(mesh);
  }
  assert.ok(sheets.size > 1);
  const [first] = sheets.values();
  first.meshes.slice(1).forEach((m) => m.material.dispose());
  assert.equal(first.gone, 0);
  first.meshes[0].material.dispose();
  assert.equal(first.gone, 1);
});
