// New York as the browser draws it: no two walls in one place, and water that lies flat. Both looked wrong once at the same corner, at the
// west end of 24th Street. This looks at the shapes that stand in the scene, so it does not depend on light, colours or the computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';
import { CHANNEL } from '../../tools/chrome.mjs';
import { read } from '../../tools/ts.mjs';
import { onePlane } from '../one-plane.mjs';
const ROOT = join(import.meta.dirname, '../..'),
  TYPES = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.ts': 'text/javascript',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.css': 'text/css',
  };
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname,
    file =
      path === '/'
        ? join(ROOT, 'web/index.html')
        : path.startsWith('/data/')
          ? join(ROOT, 'public-data', path.slice(6))
          : join(ROOT, 'web', path);
  if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
  const type = TYPES[extname(file)] ?? 'application/octet-stream';
  res.writeHead(200, { 'content-type': type }).end(extname(file) === '.ts' ? read(file) : readFileSync(file));
});
let browser;
test.before(async () => {
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  browser = await chromium.launch({
    channel: CHANNEL,
    headless: true,
    args:
      process.platform === 'darwin'
        ? ['--use-angle=metal']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
});
test.after(async () => {
  await browser?.close();
  server.close();
});
const visit = async (t, spot) => {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  t.after(() => page.close());
  await page.goto(`http://127.0.0.1:${server.address().port}/?spot=${spot}`);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 40000 });
  return page;
};
test('no two walls stand in one place, close by and far away', async (t) => {
  const page = await visit(t, '40.75007,-74.00810,6');
  // Until all squares are there and no more buildings close by get their details.
  await page.waitForFunction(
    () => {
      const all = [...ride.tiles.values()],
        near = all.flatMap((t) => t.items ?? []).filter((i) => i.mesh).length;
      if (near !== window.near) Object.assign(window, { near, since: performance.now() });
      return all.length > 6 && all.every((t) => t.g) && near > 3 && performance.now() - window.since > 400;
    },
    null,
    { timeout: 30000 },
  );
  const found = await page.evaluate((check) => {
    const onePlane = new Function(`return ${check}`)(),
      out = { far: 0, near: 0, bad: [] };
    for (const [k, t] of ride.tiles) {
      if (!t.g || !t.far) continue;
      const own = new Set(['church', 'worship']), // their walls are not on their outline
        position = t.far.geometry.attributes.position.array,
        index = t.far.geometry.index.array,
        seen = t.items
          .filter(({ n }) => !own.has(t.entries[n][4]))
          .map(({ n, start, count, mesh }) => {
            out[mesh ? 'near' : 'far']++;
            return mesh
              ? { n, position: mesh.geometry.attributes.position.array, index: mesh.geometry.index.array }
              : { n, position, index: index.subarray(start, start + count) };
          });
      for (const q of onePlane(seen)) out.bad.push({ k, ...q });
    }
    return out;
  }, onePlane.toString());
  t.diagnostic(`${found.near} buildings in detail, ${found.far} from afar`);
  assert.ok(found.near > 3 && found.far > 500, JSON.stringify(found));
  assert.deepEqual(found.bad, []);
});
// By the Hudson where the walls were, and by the Manhattan Bridge, where the river once had a hill of 50 m.
for (const [name, spot] of Object.entries({
  'the Hudson': '40.75007,-74.00810,6',
  'the East River': '40.7085,-73.9905,90,30',
}))
  test(`${name} is flat, and the ground does not stick out of it`, async (t) => {
    const page = await visit(t, spot);
    await page.waitForFunction(() => ride.tiles.size > 6 && [...ride.tiles.values()].every((t) => t.g), null, {
      timeout: 30000,
    });
    const found = await page.evaluate(async () => {
      const { water } = await import('/src/files.ts'),
        all = await water(),
        out = { spots: 0, high: 0, top: 0, sheet: null };
      const inside = (rings, x, y) => {
        let yes = false;
        for (const r of rings)
          for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2)
            if (r[i + 1] > y !== r[k + 1] > y && x < ((r[k] - r[i]) * (y - r[i + 1])) / (r[k + 1] - r[i + 1]) + r[i])
              yes = !yes;
        return yes;
      };
      for (const [k, t] of ride.tiles) {
        const sea = (all[k] ?? []).filter((s) => s[0] === 2);
        // One more square may have been asked for while the water came. It is not here yet.
        if (!sea.length || !t.g) continue;
        const ground = t.g.children.find((m) => m.renderOrder === -2).geometry.attributes.position.array,
          h = (i, j) => ground[(j * 33 + i) * 3 + 1];
        // Each cell of the ground that has sea in it.
        for (let j = 0; j < 32; j++)
          for (let i = 0; i < 32; i++) {
            if (!sea.some(([, ...rings]) => inside(rings, i * 16 + 8, j * 16 + 8))) continue;
            const top = Math.max(h(i, j), h(i + 1, j), h(i, j + 1), h(i + 1, j + 1)),
              low = Math.min(h(i, j), h(i + 1, j), h(i, j + 1), h(i + 1, j + 1));
            out.spots++;
            if (top > 0.01 || low < -0.01) out.high++;
            out.top = Math.max(out.top, top);
          }
      }
      // The sheet that goes on to the horizon lies under all of it.
      let scene = ride.tiles.values().next().value.g;
      while (scene.parent) scene = scene.parent;
      out.sheet = scene.children.find((m) => m.renderOrder === -3)?.position.y ?? null;
      return out;
    });
    t.diagnostic(`${found.spots} cells of sea, the highest at ${found.top} m`);
    assert.ok(found.spots > 500, 'no water here');
    assert.equal(found.high, 0, `${found.high} of ${found.spots} slope, up to ${found.top} m`);
    assert.ok(found.sheet !== null && found.sheet < 0);
  });
