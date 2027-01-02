import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, draw } from '../../web/src/places/index.ts';
import { Kit } from '../../web/src/buildings/kit.ts';
const P = (l, d) => [
    [100, 100],
    [100 + l, 100],
    [100 + l, 100 + d],
    [100, 100 + d],
  ],
  tile = (o = {}) => ({
    entries: [],
    outlines: [],
    streets: [],
    lanes: [{ x: 60, y: 90, dx: 120, dy: 0, l2: 14400, w: 5 }],
    aisles: [],
    drives: [],
    lawns: [],
    ground: (x) => x * 0.02,
    solid: () => false,
    blocked: () => false,
    ...o,
  }),
  make = (l, d, h = 41, t = tile()) => plan(P(l, d), [h, 4, 0x555555, [], 'brick_office', '', []], 3, t);
test('a porch for every tenant, on the side of the lane, with a door and room for windows', () => {
  const S = make(50, 20);
  assert.equal(S.porches.length, 4);
  assert.ok(S.N.uy * 1 === 0 && S.N.ux > 0, 'the front looks south, where the lane is');
  assert.equal(S.sides[0].ops.filter((o) => o.t === 'door').length % 4, 0);
  for (const o of S.sides[0].ops)
    for (const q of S.sides[0].ops)
      if (o !== q) assert.ok(o.s1 <= q.s0 + 0.01 || q.s1 <= o.s0 + 0.01, 'openings overlap');
});
test('it is low, stands on the ground and its roof is no higher than one storey more', () => {
  for (const [l, d] of [
    [24, 10],
    [45, 16],
    [67, 17],
    [50, 21],
  ])
    for (const near of [false, true]) {
      const S = make(l, d),
        k = new Kit();
      draw(k, S, near);
      const y = [];
      for (let i = 0; i < k.n; i++) y.push(k.pos[i * 3 + 1]);
      assert.ok(Math.max(...y) - S.z < 7.5, `${Math.max(...y) - S.z}`);
      assert.ok(Math.min(...y) <= 2.01);
      assert.ok(y.every(Number.isFinite));
      assert.ok(near ? k.m / 3 < 7000 : k.m / 3 < 1200, `${near} ${k.m / 3}`);
    }
});
test('flowerbeds leave the porches free and the path is asked for once', () => {
  const t = tile(),
    S = make(45, 16, 41, t);
  assert.equal(t.drives.length, 1);
  assert.equal(S.beds.length, 4);
  assert.equal(S.beds[0].no.length, S.porches.length);
  assert.equal(make(45, 16, 41, tile({ blocked: () => true })).beds.length, 4);
});
test('the pattern on the flat middle of its roof lies as the roof itself does', () => {
  const S = make(50, 21),
    k = new Kit();
  draw(k, S, false);
  const flat = S.H + 0.1 + S.rise - 0.9, // the height of the flat middle
    corners = Array.from({ length: k.n }, (_, i) => i).filter((i) => Math.abs(k.pos[i * 3 + 1] - S.z - flat) < 0.01),
    roof = corners.filter((i) => Math.abs(k.nor[i * 4 + 1]) > 120);
  assert.equal(roof.length, 6, 'two triangles');
  // Where a corner is, counted along the front and away from it, is where it is in the pattern.
  for (const i of roof) {
    const [x, y] = [k.pos[i * 3] - S.N.cx, -k.pos[i * 3 + 2] - S.N.cy],
      [u, v] = [x * S.N.ux + y * S.N.uy, y * S.N.ux - x * S.N.uy];
    assert.ok(
      Math.hypot(k.uv[i * 2] - u, k.uv[i * 2 + 1] - v) < 0.01,
      `${k.uv[i * 2]}, ${k.uv[i * 2 + 1]} at ${u}, ${v}`,
    );
  }
});
