// Golden pictures: eight approved pictures in tests/golden/. This takes them again and fails when the look has changed.
// node tools/golden.mjs            compare; old, new and a marked difference go to golden-out/
// node tools/golden.mjs --accept   fetch the pictures GitHub made for this branch and make them the approved ones. Look at them first
// node tools/golden.mjs --take=DIR only take them, to measure how much two runs differ; --only=street for one
// Graphics chips and fonts differ between computers, so the approved pictures are always those of GitHub's Mac. Anywhere else the
// comparison is looser.
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import {
  appendFileSync,
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';
import { CHANNEL } from './chrome.mjs';
import { read } from './ts.mjs';

const ROOT = join(import.meta.dirname, '..'),
  GOLDEN = join(ROOT, 'tests/golden'),
  OUT = join(ROOT, 'golden-out'),
  HERE = !process.env.GITHUB_ACTIONS;
const arg = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=')[1];
// dots: pixels that are clearly another colour. patches: squares of 16 pixels whose average colour moved a little, such as a wall in
// another shade. In percent of the picture. How they were chosen is in docs/golden.md.
const LIMITS = HERE ? { dots: 0.5, patches: 2 } : { dots: 0.05, patches: 0.1 };

const wait = (page, ms) => page.waitForTimeout(ms);
const PICTURES = {
  street: { at: '?town=nyc&spot=40.740929,-73.988288,118', bare: true },
  skyline: { at: '?town=nyc&spot=40.698500,-74.016500,15,90', bare: true },
  suburb: { at: '?town=06073&spot=32.994016,-117.269274,30', bare: true },
  city: { at: '?town=08031&near=39.7528,-104.9992', bare: true },
  bunny: { at: '?town=nyc&spot=40.742440,-73.988940,28', bare: true, rider: true },
  map: {
    at: '?town=nyc&spot=40.742440,-73.988940,28',
    size: [1280, 900],
    show: async (p) => {
      await p.click('#map .seg button:has-text("Near")');
      await wait(p, 400);
    },
    part: '#map',
  },
  next: {
    at: '?town=20135&near=38.4528,-99.9057',
    show: async (p) => {
      await p.keyboard.press('i');
      await p.click('#about [role=tab]:has-text("next")');
      await p.click('#about .goal li:nth-child(6) button');
      await wait(p, 300);
    },
    part: '#about',
  },
  phone: {
    at: '?town=nyc&spot=40.742440,-73.988940,28',
    size: [390, 844],
    show: async (p) => {
      await p.click('#filt');
      await p.waitForSelector('#filter:not([hidden])');
      await wait(p, 400);
    },
  },
};

if (process.argv.includes('--accept')) {
  accept();
  process.exit();
}

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.ts': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.css': 'text/css',
  '.webp': 'image/webp',
};
const server = createServer((req, res) => {
  // only what is in the repository: New York and the pieces of four counties
  const path = normalize(new URL(req.url, 'http://x').pathname),
    file =
      path === '/'
        ? join(ROOT, 'web/index.html')
        : path.startsWith('/data/us/')
          ? join(ROOT, 'tests/fixtures/counties', path.slice(9))
          : path.startsWith('/data/')
            ? join(ROOT, 'public-data', path.slice(6))
            : join(ROOT, 'web', path);
  if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
  if (extname(file) === '.ts') return res.writeHead(200, { 'content-type': TYPES['.ts'] }).end(read(file));
  const size = statSync(file).size,
    part = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || ''),
    from = part ? +part[1] : 0,
    to = Math.min(part ? +part[2] : Infinity, size - 1),
    body = Buffer.alloc(Math.max(0, to - from + 1)),
    f = openSync(file);
  readSync(f, body, 0, body.length, from);
  closeSync(f);
  res.writeHead(part ? 206 : 200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const launch = async (tries = 3) => {
  try {
    return await chromium.launch({
      channel: CHANNEL,
      headless: true,
      timeout: 45000,
      args:
        process.platform === 'darwin'
          ? ['--use-angle=metal']
          : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    });
  } catch (e) {
    if (tries < 2) throw e;
    return launch(tries - 1);
  }
};
const browser = await launch();

async function take(name) {
  const { at, bare, rider, show, part, size = [960, 600] } = PICTURES[name],
    phone = size[0] < 700;
  const context = await browser.newContext({
      viewport: { width: size[0], height: size[1] },
      deviceScaleFactor: 1,
      hasTouch: phone,
      isMobile: phone,
      reducedMotion: 'reduce',
    }),
    page = await context.newPage(),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // A square that did not come explains a picture that differs.
  page.on(
    'console',
    (m) => /^Square .* did not come/.test(m.text()) && console.log(`${name}: ${m.text().slice(0, 200)}`),
  );
  await page.route(
    (u) => u.hostname !== '127.0.0.1',
    (r) => r.abort(),
  );
  await page.addInitScript(() => {
    // The clock of the scene stands still: no swell on the water, no ears that move. Nothing is left to chance either.
    // The time is far ahead of the real one, so the first frame takes the longest step there is, always the same.
    const ask = requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (f) => ask(() => f(1e9));
    Math.random = () => 0.5;
    localStorage.setItem(
      'city-ride-ui',
      JSON.stringify({
        v: 3,
        theme: 'terminal',
        traffic: false,
        pedestrians: false,
        data: false,
        over: ['sold', 'food'],
        bigMap: true,
      }),
    );
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/${at}`);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
  await page.evaluate(
    ([bare, rider]) =>
      import('/src/rider.ts').then(({ bike }) => {
        bike.visible = !!rider || !bare;
        document.body.classList.toggle('bare', !!bare);
        document.getElementById('help').style.display = 'none';
        document.getElementById('by').open = false;
      }),
    [bare, rider],
  );
  await settle(page, /nyc|06073/.test(at));
  if (show) {
    await show(page);
    await settle(page, false);
  }
  await page.evaluate(() => {
    document.getElementById('by').open = false;
  });
  const options = { type: 'jpeg', quality: 90, animations: 'disabled', caret: 'hide' },
    picture = part ? await page.locator(part).screenshot(options) : await page.screenshot(options);
  await context.close();
  if (errors.length) throw Error(`${name}: ${errors[0]}`);
  return picture;
}
// Until every square and the planting are there and nothing has been added for a second and 30 frames: on a slow machine a second can pass
// without one new frame, and then the last things are still to come. Where there are street lights they come last, some seconds after the start.
const settle = (page, lights) =>
  page
    .waitForFunction(
      (lights) => {
        const s = ride.stats(),
          all = [...ride.tiles.values()],
          key = [s.tris, s.calls, s.files, all.length, document.querySelectorAll('#marks *').length].join(),
          w = (window.still ??= {});
        if (!w.counting) {
          w.counting = true;
          w.frames = 0;
          const count = () => {
            w.frames++;
            requestAnimationFrame(count);
          };
          requestAnimationFrame(count);
        }
        if (
          w.key !== key ||
          !all.every((t) => t.g) ||
          s.missing ||
          !ride.planted ||
          (lights && !document.getElementById('credit').textContent.includes('Street lights'))
        )
          Object.assign(w, { key, at: performance.now(), since: w.frames });
        return performance.now() - w.at > 1000 && w.frames - w.since >= 30;
      },
      lights,
      { timeout: 45000, polling: 50 },
    )
    .catch(async (e) => {
      e.still = await page
        .evaluate(() =>
          JSON.stringify([
            window.still,
            [...ride.tiles].filter(([, t]) => !t.g).map(([k]) => k),
            document.getElementById('credit').textContent.slice(-60),
          ]),
        )
        .catch(() => '');
      throw e;
    });

// Both pictures are compared in Chrome itself, which saves a library for reading them.
const desk = await browser.newPage();
const compare = (a, b) =>
  desk.evaluate(
    async ([a, b]) => {
      const read = async (s) => {
        const i = new Image();
        i.src = 'data:image/jpeg;base64,' + s;
        await i.decode();
        const c = document.createElement('canvas');
        c.width = i.width;
        c.height = i.height;
        const g = c.getContext('2d');
        g.drawImage(i, 0, 0);
        return { w: i.width, h: i.height, p: g.getImageData(0, 0, i.width, i.height).data };
      };
      const A = await read(a),
        B = await read(b);
      if (A.w !== B.w || A.h !== B.h)
        return { dots: 100, patches: 100, size: `${A.w} x ${A.h} became ${B.w} x ${B.h}` };
      const c = document.createElement('canvas'),
        { w, h } = A;
      c.width = w;
      c.height = h;
      const g = c.getContext('2d'),
        out = g.createImageData(w, h);
      let dots = 0,
        patches = 0,
        count = 0;
      for (let i = 0; i < w * h * 4; i += 4) {
        const d = Math.max(...[0, 1, 2].map((k) => Math.abs(A.p[i + k] - B.p[i + k]))),
          hit = d > 40,
          grey = ((B.p[i] + B.p[i + 1] + B.p[i + 2]) / 3) * 0.4;
        dots += hit;
        out.data.set(hit ? [255, 60, 60, 255] : [grey, grey, grey, 255], i);
      }
      g.putImageData(out, 0, 0);
      g.strokeStyle = '#ffd166';
      for (let y = 0; y < h; y += 16)
        for (let x = 0; x < w; x += 16) {
          const sum = [0, 0, 0],
            W = Math.min(16, w - x),
            H = Math.min(16, h - y);
          for (let v = y; v < y + H; v++)
            for (let u = x; u < x + W; u++)
              for (let k = 0; k < 3; k++) sum[k] += A.p[(v * w + u) * 4 + k] - B.p[(v * w + u) * 4 + k];
          count++;
          if (sum.some((s) => Math.abs(s) / (W * H) > 4)) {
            patches++;
            g.strokeRect(x + 0.5, y + 0.5, W - 1, H - 1);
          }
        }
      return {
        dots: (dots / (w * h)) * 100,
        patches: (patches / count) * 100,
        marked: c.toDataURL('image/png').split(',')[1],
      };
    },
    [a, b].map((x) => x.toString('base64')),
  );

const names = Object.keys(PICTURES).filter((n) => !arg('only') || arg('only').split(',').includes(n)),
  dir = arg('take') || OUT;
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const made = {},
  work = [...names],
  failed = [];
await Promise.all(
  [1, 2, 3].map(async () => {
    for (let n; (n = work.shift());)
      try {
        made[n] = await take(n);
        writeFileSync(join(dir, n + '.jpg'), made[n]);
      } catch (e) {
        failed.push(`${n}: ${e.still || ''} ${e.message.split('\n')[0]}`);
      }
  }),
);
const rows = [];
if (!arg('take'))
  for (const n of names) {
    if (!made[n]) continue;
    const old = join(GOLDEN, n + '.jpg');
    if (!existsSync(old)) {
      failed.push(`${n}: no approved picture yet`);
      rows.push([n, '', '', 'new']);
      continue;
    }
    const r = await compare(readFileSync(old), made[n]),
      bad = r.dots > LIMITS.dots || r.patches > LIMITS.patches;
    rows.push([n, r.dots.toFixed(3), r.patches.toFixed(3), bad ? '**changed**' : 'same']);
    if (bad) {
      failed.push(`${n}: looks different${r.size ? ', ' + r.size : ''}`);
      copyFileSync(old, join(OUT, n + '-old.jpg'));
      if (r.marked) writeFileSync(join(OUT, n + '-marked.png'), Buffer.from(r.marked, 'base64'));
    }
  }
await browser.close();
server.close();
const text = [
  `| Picture | Clearly different dots, % (limit ${LIMITS.dots}) | Patches in another shade, % (limit ${LIMITS.patches}) | |`,
  '|---|---:|---:|---|',
  ...rows.map((r) => `| ${r.join(' | ')} |`),
  ...(failed.length
    ? [
        '',
        ...failed.map((f) => '- ' + f),
        '',
        'Not meant to change? Then this pull request broke something. Meant to? Look at the pictures in the artifact "golden", then run `make golden-accept` and commit.',
      ]
    : []),
].join('\n');
if (!arg('take')) {
  console.log(text);
  if (!HERE && process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Golden pictures\n\n${text}\n`);
  if (HERE) console.log("\nThis is not GitHub's machine, so small changes do not count here.");
}
if (failed.length) {
  if (arg('take')) console.log(failed.join('\n'));
  process.exitCode = 1;
}

// The pictures of the newest finished run of this branch, for the commit that is checked out.
function accept() {
  const sh = (c, ...a) => execFileSync(c, a, { cwd: ROOT, encoding: 'utf8' }).trim(),
    branch = sh('git', 'branch', '--show-current'),
    head = sh('git', 'rev-parse', 'HEAD');
  const run = JSON.parse(
    sh(
      'gh',
      'run',
      'list',
      '-R',
      'cityhop-org/cityhop',
      '--branch',
      branch,
      '--workflow',
      'tests.yml',
      '--limit',
      '10',
      '--json',
      'databaseId,headSha',
    ),
  ).find((r) => r.headSha === head);
  if (!run) {
    console.error('GitHub has no pictures of this commit yet. Push it and wait for the check "golden".');
    process.exit(1);
  }
  const to = mkdtempSync(join(tmpdir(), 'golden-'));
  sh('gh', 'run', 'download', String(run.databaseId), '-R', 'cityhop-org/cityhop', '-n', 'golden', '-D', to);
  mkdirSync(GOLDEN, { recursive: true });
  let n = 0;
  for (const f of readdirSync(to))
    if (f.slice(0, -4) in PICTURES && f.endsWith('.jpg')) {
      copyFileSync(join(to, f), join(GOLDEN, f));
      n++;
    }
  rmSync(to, { recursive: true });
  console.log(
    `${n} pictures from run ${run.databaseId} are in tests/golden/. Look at them, then commit.\n${sh('git', 'status', '--short', 'tests/golden')}`,
  );
}
