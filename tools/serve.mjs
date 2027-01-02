// The game on this computer, with the code as it is right now: change a file and load the page again. node tools/serve.mjs [port] [--plain]
// As it runs online: the same Worker, reading county files from us/ instead of R2. Private files are not served.
// --plain: only what is in web/, with your own start point and listings. That is `make serve`, and enough for New York.
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync, openSync, readSync, closeSync, readdirSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import './need-node.mjs';
import { read } from './ts.mjs';

const ROOT = join(import.meta.dirname, '..'),
  US = join(ROOT, 'us'),
  FACTS = join(ROOT, 'facts'), // from make facts, a folder of its own
  SOLD = join(ROOT, 'sold'), // from make sold
  port = +process.argv[2] || 8933,
  open = process.argv.includes('--plain'),
  online = open ? null : await import('../worker/index.ts'), // not at the top: need-node.mjs has to come first
  worker = online?.default;
// The counter of people, in memory. This copy only counts a page that is opened with ?count.
const kept = new Map(),
  counter =
    online &&
    new online.People({ storage: { get: async (k) => kept.get(k), put: async (k, v) => kept.set(k, v) } }, {}),
  PEOPLE = { getByName: () => counter };
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.ts': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.css': 'text/css',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
};
const MARK = '0'.repeat(10),
  local = (key) => {
    const m =
      /^(map|find|around|photo|water|addr|points|objects|roofs|near|schools|districts|zones|flood|fire|people|ethnicity|ways|roads|gates|origins|parts|trees|facts|sold)\/(\d{5})\/\w+\.(.+)$/.exec(
        key,
      );
    return m && join(m[1] === 'facts' ? FACTS : m[1] === 'sold' ? SOLD : US, `${m[2]}.${m[3]}`);
  };
const MAPS = {
  async get(key, { range } = {}) {
    const v = /^versions\/(\d\d)\.json$/.exec(key);
    if (v)
      return {
        body: JSON.stringify(
          Object.fromEntries(
            (existsSync(US) ? readdirSync(US) : []) // without any county there is still New York
              .filter((f) => f.startsWith(v[1]) && /^\d{5}\.pack$/.test(f))
              .map((f) => [
                f.slice(0, 5),
                {
                  map: MARK,
                  find: MARK,
                  around: MARK,
                  ...(existsSync(join(US, f.replace('.pack', '.roofs.json.gz'))) && { roofs: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.origins.json.gz'))) && { origins: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.water.json.gz'))) && { water: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.addr.json.gz'))) && { addr: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.points.json.gz'))) && { points: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.photo.json.gz'))) && { photo: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.objects.json.gz'))) && { objects: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.gates.json.gz'))) && { gates: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.parts.json.gz'))) && { parts: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.trees.json.gz'))) && { trees: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.near.json.gz'))) && { near: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.schools.json.gz'))) && { schools: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.ways.json.gz'))) && { ways: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.roads.json.gz'))) && { roads: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.districts.json.gz'))) && { districts: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.zones.json.gz'))) && { zones: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.flood.json.gz'))) && { flood: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.fire.json.gz'))) && { fire: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.people.json.gz'))) && { people: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.ethnicity.json.gz'))) && { ethnicity: MARK }),
                  ...(existsSync(join(FACTS, f.replace('.pack', '.facts.json.gz'))) && { facts: MARK }),
                  ...(existsSync(join(SOLD, f.replace('.pack', '.sold.json.gz'))) && { sold: MARK }),
                },
              ]),
          ),
        ),
      };
    const file = local(key);
    if (!file || !existsSync(file)) return null;
    const size = statSync(file).size;
    if (!range) return { size, body: readFileSync(file) };
    const b = Buffer.alloc(Math.max(0, Math.min(range.length, size - range.offset))),
      f = openSync(file);
    readSync(f, b, 0, b.length, range.offset);
    closeSync(f);
    return { size, body: b };
  },
};
createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`),
    path = normalize(url.pathname);
  if (worker && path.startsWith('/us/')) {
    let body = '';
    if (req.method === 'POST') for await (const part of req) body += part;
    const r = await worker.fetch(
      new Request(url, {
        method: req.method,
        headers: { range: req.headers.range || '' },
        ...(req.method === 'POST' && { body }),
      }),
      { MAPS, PEOPLE },
    );
    return res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
  }
  const file = path === '/' ? join(ROOT, 'web/index.html') : join(ROOT, 'web', path);
  if (
    (!open && /(spawn|listings)\.json$/.test(path)) ||
    !file.startsWith(join(ROOT, 'web')) ||
    !existsSync(file) ||
    statSync(file).isDirectory()
  )
    return res.writeHead(404).end();
  let body;
  try {
    body = read(file, true);
  } catch (e) {
    console.error(`${path}: ${e.message}`); // a typing mistake in the code. Say so, and keep going
    return res.writeHead(500).end(e.message);
  }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
