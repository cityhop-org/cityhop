// The website as it goes online, for the tools that measure it: built with pipeline/site.py and served the way Cloudflare does,
// over HTTP/2 with compressed code, US counties under /us/ by version, and a pack only in pieces. wait adds ms to each answer.
import { execFileSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  readSync,
  rmSync,
  statSync,
} from 'node:fs';
import { createHash, createPublicKey } from 'node:crypto';
import { createSecureServer } from 'node:http2';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { gzipSync } from 'node:zlib';

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.css': 'text/css',
  '.webp': 'image/webp',
};
const ENDS = {
  map: 'pack',
  find: 'find.json.gz',
  around: 'around.json.gz',
  water: 'water.json.gz',
  addr: 'addr.json.gz',
  photo: 'photo.json.gz',
  sold: 'sold.json.gz',
  objects: 'objects.json.gz',
  roofs: 'roofs.json.gz',
  near: 'near.json.gz',
  gates: 'gates.json.gz',
  origins: 'origins.json.gz',
  parts: 'parts.json.gz',
  trees: 'trees.json.gz',
  schools: 'schools.json.gz',
  ways: 'ways.json.gz',
  roads: 'roads.json.gz',
  districts: 'districts.json.gz',
  zones: 'zones.json.gz',
  flood: 'flood.json.gz',
  fire: 'fire.json.gz',
  people: 'people.json.gz',
  ethnicity: 'ethnicity.json.gz',
  facts: 'facts.json.gz',
};
// Chrome only speaks HTTP/2 over a secure connection, so this makes a certificate and, with this argument, has Chrome trust just that one.
// Ignoring every certificate error would also switch its cache off, and the worker would load the library a second time.
const pair = mkdtempSync(join(tmpdir(), 'cityhop-key-')),
  [key, cert] = ['key', 'cert'].map((n) => join(pair, n));
execFileSync(
  'openssl',
  [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    key,
    '-out',
    cert,
    '-days',
    '2',
    '-subj',
    '/CN=localhost',
  ],
  { stdio: 'ignore' },
);
const KEYS = { key: readFileSync(key), cert: readFileSync(cert) };
rmSync(pair, { recursive: true });
export const TRUST =
  '--ignore-certificate-errors-spki-list=' +
  createHash('sha256')
    .update(createPublicKey(KEYS.cert).export({ type: 'spki', format: 'der' }))
    .digest('base64');

// root is a checkout. us: the folder with the counties, or several: the first one that has a file counts. Returns {url, sent: {bytes, code, requests}, close}.
export async function publish(root, { us, wait = 0 } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'cityhop-')),
    dist = join(home, 'dist'),
    zipped = new Map(),
    sent = { bytes: 0, code: 0, requests: 0 };
  execFileSync('python3', ['-m', 'pipeline.site', '--out', dist], { cwd: root, stdio: ['ignore', 'ignore', 'pipe'] });
  const folders = us ? [us].flat() : [],
    counties = [
      ...new Set(
        folders.flatMap((f) =>
          readdirSync(f)
            .filter((n) => /^\d{5}\.pack$/.test(n))
            .map((n) => n.slice(0, 5)),
        ),
      ),
    ],
    inUs = (name) => {
      const f = folders.find((f) => existsSync(join(f, name)));
      return f && join(f, name);
    };
  const live = (state) =>
    JSON.stringify(
      Object.fromEntries(
        counties
          .filter((c) => c.startsWith(state))
          .map((c) => [
            c,
            Object.fromEntries(
              Object.keys(ENDS)
                .filter((k) => inUs(`${c}.${ENDS[k]}`))
                .map((k) => [k, '0000000000']),
            ),
          ]),
      ),
    );
  const answer = (req, res) => {
    const path = normalize(new URL(req.url, 'https://x').pathname),
      list = /^\/us\/versions\/(\d\d)\.json$/.exec(path),
      county = /^\/us\/\w+\/(\d{5})\/0{10}\.(.+)$/.exec(path);
    const done = (code, headers, body) => {
      sent.bytes += body.length;
      res.writeHead(code, headers).end(body);
    };
    if (list && counties.length) return done(200, { 'content-type': 'application/json' }, live(list[1]));
    const file = county ? inUs(`${county[1]}.${county[2]}`) : join(dist, path === '/' ? 'index.html' : path);
    if (!file || !existsSync(file) || !statSync(file).isFile()) return done(404, {}, '');
    const type = { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' };
    if (/\.(html|js|css|json|svg)$/.test(file)) {
      if (!zipped.has(file)) zipped.set(file, gzipSync(readFileSync(file)));
      const body = zipped.get(file);
      sent.code += body.length;
      return done(200, { ...type, 'content-encoding': 'gzip' }, body);
    }
    const size = statSync(file).size,
      part = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || ''),
      from = part ? +part[1] : 0,
      to = Math.min(part ? +part[2] : Infinity, size - 1),
      body = Buffer.alloc(Math.max(0, to - from + 1)),
      f = openSync(file);
    readSync(f, body, 0, body.length, from);
    closeSync(f);
    done(part ? 206 : 200, type, body);
  };
  const server = createSecureServer({ ...KEYS, allowHTTP1: true }, (req, res) => {
    sent.requests++;
    setTimeout(answer, wait, req, res);
  });
  await new Promise((go) => server.listen(0, '127.0.0.1', go));
  return {
    url: `https://127.0.0.1:${server.address().port}/`,
    sent,
    close() {
      server.close();
      rmSync(home, { recursive: true, force: true });
    },
  };
}
