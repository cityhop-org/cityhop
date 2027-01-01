// The site as it runs online, on this computer: the same Worker, reading county files from us/ instead of R2.
// node tools/serve.mjs [port]. The plain `make serve` is enough for New York.
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync, openSync, readSync, closeSync, readdirSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import worker from '../worker/index.ts';

const ROOT = join(import.meta.dirname, '..'),
  US = join(ROOT, 'us'),
  port = +process.argv[2] || 8933;
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.css': 'text/css',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
};
const MARK = '0'.repeat(10),
  local = (key) => {
    const m = /^(map|find|around|photo|water|addr|objects|roofs|near)\/(\d{5})\/\w+\.(.+)$/.exec(key);
    return m && join(US, `${m[2]}.${m[3]}`);
  };
const MAPS = {
  async get(key, { range } = {}) {
    const v = /^versions\/(\d\d)\.json$/.exec(key);
    if (v)
      return {
        body: JSON.stringify(
          Object.fromEntries(
            readdirSync(US)
              .filter((f) => f.startsWith(v[1]) && /^\d{5}\.pack$/.test(f))
              .map((f) => [
                f.slice(0, 5),
                {
                  map: MARK,
                  find: MARK,
                  around: MARK,
                  ...(existsSync(join(US, f.replace('.pack', '.roofs.json.gz'))) && { roofs: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.water.json.gz'))) && { water: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.addr.json.gz'))) && { addr: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.photo.json.gz'))) && { photo: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.objects.json.gz'))) && { objects: MARK }),
                  ...(existsSync(join(US, f.replace('.pack', '.near.json.gz'))) && { near: MARK }),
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
  if (path.startsWith('/us/')) {
    const r = await worker.fetch(new Request(url, { headers: { range: req.headers.range || '' } }), { MAPS });
    return res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
  }
  const file = path === '/' ? join(ROOT, 'web/index.html') : join(ROOT, 'web', path);
  if (
    /(spawn|listings)\.json$/.test(path) ||
    !file.startsWith(join(ROOT, 'web')) ||
    !existsSync(file) ||
    statSync(file).isDirectory()
  )
    return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
