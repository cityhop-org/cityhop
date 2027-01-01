// The lookup you can watch in How it works. The page and the files are make-believe.
import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import { gzipSync } from 'node:zlib';
const node = (tag) => {
  const n = {
    tag,
    kids: [],
    append(...k) {
      n.kids.push(...k);
    },
    replaceChildren(...k) {
      n.kids = k;
    },
    setAttribute() {},
  };
  return n;
};
const words = (n) => (typeof n === 'string' ? n : (n.textContent || '') + n.kids.map(words).join(' ')),
  find = (n, tag) =>
    typeof n === 'string' ? null : n.tag === tag ? n : n.kids.map((k) => find(k, tag)).find(Boolean) || null;
const files = {
  'us-places.json.gz': {
    streets: '0123456789',
    zips: { '00777': ['02003', 30, -90] },
    towns: [],
    counties: { '02003': 'Far County, AL' },
  },
  'us/streets/0123456789/cam.json.gz': { 'Cmt Arenoso': [['02003', '00777', 3001, 3999]] },
  'data/us/02003.addr.json.gz': [['Cmt Arenoso', '00777', [3001, 98, 1, 0, 0, 0, 100]]],
};
test('the demo shows each step, and says so when nothing fits', async () => {
  const doc = globalThis.document,
    get = globalThis.fetch;
  globalThis.document = { ...doc, createElement: node, createElementNS: (_, t) => node(t) };
  globalThis.fetch = async (u) =>
    u in files ? new Response(gzipSync(JSON.stringify(files[u]))) : new Response('', { status: 404 });
  try {
    const { finding } = await import('../../web/src/howaddress.ts'),
      root = finding(),
      form = find(root, 'form'),
      box = find(form, 'input'),
      lists = [];
    (function all(n) {
      if (typeof n === 'string') return;
      if (n.tag === 'ol') lists.push(n);
      n.kids.forEach(all);
    })(root);
    const ask = async (q) => {
      box.value = q;
      await form.onsubmit({ preventDefault() {} });
      return words(lists[0]);
    };
    const good = await ask('3051 Caminito Arenoso');
    for (const t of [
      /Open the piece \u201ccam\u201d/,
      /Best match: 3051 Caminito Arenoso, 00777/,
      /Far County, AL/,
      /Find the block, 3001 to 3099/,
      /51% of the way along, on the right/,
    ])
      assert.match(good, t);
    assert.match(await ask('3501 Caminito Arenoso'), /falls in a gap/);
    assert.match(await ask('3051 Zebra'), /Nothing fits/);
    assert.match(await ask('3 ca'), /little more/);
    assert.match(await ask('Caminito'), /Start with a house number/);
  } finally {
    globalThis.document = doc;
    globalThis.fetch = get;
  }
});
