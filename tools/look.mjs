// Looks at the interface the way a person would: opens the game in Chrome, visits every screen at several sizes, saves
// pictures to look/ and lists problems a machine can find. Usage: node tools/look.mjs [--mock] [--town=local] [--theme=simple]
// --mock rides a small made-up town, so it needs no map files and always looks the same.
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';
import { CHANNEL } from './chrome.mjs';
import { read } from './ts.mjs';

const ROOT = join(import.meta.dirname, '..'),
  WEB = join(ROOT, 'web'),
  OUT = join(ROOT, 'look');
const arg = (n) =>
  process.argv.find((a) => a === '--' + n || a.startsWith(`--${n}=`))?.split('=')[1] ??
  (process.argv.includes('--' + n) ? 'yes' : '');
const mock = !!arg('mock'),
  town = mock ? 'local' : arg('town') || 'nyc',
  theme = arg('theme') || 'terminal';
const SIZES = { desktop: [1440, 900], laptop: [1100, 700], phone: [390, 844] };
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.ts': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.css': 'text/css',
  '.webp': 'image/webp',
};
const OPTIONAL =
  /(spawn|listings)\.json$|prices\.json\.gz$|layers\.json\.gz$|dates\.json\.gz|water\.json\.gz$|objects\.json\.gz$|roofs\.json\.gz$|gates\.json\.gz$|origins\.json\.gz$|trees\.json\.gz$|near\.json\.gz$|\/data\/nyc\/|\/us\/versions\/36\.json$|\/us\/36061\.|\/us\/(streets|names)\//; // the last two: house numbers of Manhattan, which are not in public-data/

// Mock data stands in for data/ itself. The private start point is never served.
let data = existsSync(join(WEB, 'data/index.json.gz')) ? join(WEB, 'data') : join(ROOT, 'public-data'),
  made = '';
if (mock) {
  made = mkdtempSync(join(tmpdir(), 'look-'));
  execFileSync('uv', ['run', 'python', 'tests/python/made_up_town.py', made], {
    cwd: ROOT,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  data = join(made, 'data');
}
const server = createServer((req, res) => {
  const path = normalize(new URL(req.url, 'http://x').pathname),
    file =
      path === '/' ? join(WEB, 'index.html') : path.startsWith('/data/') ? join(data, path.slice(6)) : join(WEB, path);
  if (/(spawn|listings)\.json$/.test(path) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(read(file));
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const url = `http://127.0.0.1:${server.address().port}/?town=${town}`;

// Runs in the page. Compares what is on screen: panels over each other, cut-off text, small targets, anything off the edge.
function inspect(phone) {
  const seen = (e) => {
    const s = getComputedStyle(e),
      b = e.getBoundingClientRect();
    return b.width > 1 && b.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05;
  };
  const label = (e) =>
    (e.id
      ? '#' + e.id
      : e.className && typeof e.className === 'string'
        ? '.' + e.className.split(' ')[0]
        : e.tagName.toLowerCase()) +
    (e.textContent.trim() ? ` "${e.textContent.trim().replace(/\s+/g, ' ').slice(0, 24)}"` : '');
  const out = [],
    dialog = document.querySelector('dialog[open]'),
    scope = dialog || document.body;
  if (!dialog) {
    const panels = [
      '#hud',
      '#go',
      '#filter',
      '#weather',
      '#debug',
      '#saved',
      '#set',
      '#map',
      '#by',
      '#corner',
      '#help',
      '#fly',
      '#home',
      '#said.on',
    ]
      .map((q) => document.querySelector(q))
      .filter((e) => e && seen(e));
    for (const [i, a] of panels.entries())
      for (const b of panels.slice(i + 1)) {
        const p = a.getBoundingClientRect(),
          q = b.getBoundingClientRect(),
          w = Math.min(p.right, q.right) - Math.max(p.left, q.left),
          h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
        const menu = document.querySelector('#set.open');
        if (w > 2 && h > 2 && a !== menu && b !== menu && !a.contains(b) && !b.contains(a))
          out.push(`${a.id} covers ${b.id} by ${Math.round(w)} x ${Math.round(h)} px`);
      }
    for (const e of panels) {
      const b = e.getBoundingClientRect();
      if (b.left < -1 || b.top < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1)
        out.push(`${e.id} goes off the screen`);
    }
  } else if (dialog.scrollWidth > dialog.clientWidth + 1) out.push(`${dialog.id} scrolls sideways`);
  for (const e of scope.querySelectorAll('button,a,select,summary,input:not([type=checkbox])')) {
    if (!seen(e) || e.closest('#marks')) continue;
    const b = e.getBoundingClientRect();
    if (phone && e.type !== 'range' && (b.height < 32 || b.width < 32) && !e.closest('p'))
      out.push(`small target ${label(e)} ${Math.round(b.width)} x ${Math.round(b.height)}`);
    if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow !== 'visible' && e.tagName !== 'INPUT')
      out.push(`text cut off in ${label(e)}`);
    if (!e.textContent.trim() && !e.getAttribute('aria-label') && !e.title && e.tagName !== 'INPUT')
      out.push(`no name for screen readers: ${label(e)}`);
  }
  return [...new Set(out)];
}

const SCREENS = {
  start: async () => {},
  settled: async (p) => {
    await p.evaluate(() => {
      document.getElementById('help').classList.add('gone');
      document.getElementById('by').open = false;
    });
  },
  graph: async (p) => {
    await p.keyboard.press('g');
    await p.waitForTimeout(700);
  },
  filter: async (p) => {
    await p.click('#filt');
    await p.waitForSelector('#filter:not([hidden])');
    await p.waitForTimeout(500);
    const b = p.locator('#filter .chips button:has-text("6 months")');
    if (await b.count()) await b.click();
  },
  filteroff: async (p) => {
    if (await p.isEnabled('#filter footer button')) await p.click('#filter footer button');
    await p.click('#filter .x');
  },
  weather: async (p) => {
    await p.click('#sky');
    await p.waitForSelector('#weather:not([hidden])');
    await p.click('#weather button:has-text("Rain")');
    await p.waitForTimeout(3000);
  },
  weatheroff: async (p) => {
    await p.click('#weather button:has-text("Clear")');
    await p.click('#weather .x');
  },
  tools: async (p) => {
    await p.click('#dbg');
    await p.waitForSelector('#debug:not([hidden]) dd');
  },
  // Without the files of the website most of it says so.
  cityhop: async (p) => {
    await p.click('#debug .seg button:last-child');
    await p.waitForSelector('#numbers[data-ready]');
  },
  toolsoff: async (p) => {
    await p.click('#debug .x');
  },
  home: async (p) => {
    await p.keyboard.press('g');
    await p.keyboard.press('n');
    await p.waitForSelector('#home:not([hidden])', { timeout: 10000 });
  },
  saved: async (p) => {
    await p.click('#home .save:enabled');
    await p.keyboard.press('n');
    await p.click('#home .save:not(.on):enabled');
    await p.click('#home .keep .list');
    await p.waitForSelector('#saved li');
  },
  compare: async (p) => {
    await p.click('#saved .main');
    await p.waitForSelector('#saved table');
  },
  // The clipboard says no, so the largest message shows. Nothing reaches the real clipboard or share menu.
  share: async (p) => {
    await p.click('#saved .x');
    await p.evaluate(() => {
      for (const k of ['clipboard', 'share'])
        Object.defineProperty(navigator, k, { value: undefined, configurable: true });
    });
    if (await p.isVisible('#share')) await p.click('#share');
  },
  menu: async (p) => {
    if (await p.isVisible('#said button')) await p.click('#said button');
    if (await p.isVisible('#home')) await p.keyboard.press('Escape');
    await p.click('#menu');
  },
  search: async (p) => {
    if (await p.isVisible('#set.open')) await p.click('#menu');
    if (!(await p.isVisible('#q'))) await p.click('#menu');
    await p.fill('#q', 'ma');
    await p.waitForTimeout(900);
  },
  how: async (p) => {
    await p.keyboard.press('Escape');
    await p.keyboard.press('Escape');
    if (!(await p.isVisible('#how'))) await p.click('#menu');
    await p.click('#how');
  },
  layers: async (p) => {
    await p.click('#about [role=tab]:has-text("Data and layers")');
  },
  next: async (p) => {
    await p.click('#about [role=tab]:has-text("next")');
    await p.click('#about .goal li:nth-child(6) button');
  },
  covers: async (p) => {
    await p.click('#about header > button');
    if (!(await p.isVisible('#cover'))) await p.click('#menu');
    await p.click('#cover');
    await p.waitForSelector('#covers .usmap');
  },
  coversus: async (p) => {
    await p.click('#covers .cover.us tr:nth-child(7) button');
    await p.evaluate(() => document.querySelector('#covers .usmap').scrollIntoView());
  },
  customize: async (p) => {
    await p.click('#covers header > button');
    if (!(await p.isVisible('#cust'))) await p.click('#menu');
    await p.click('#cust');
  },
};
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT);
const browser = await chromium.launch({
    channel: CHANNEL,
    headless: true,
    args:
      process.platform === 'darwin'
        ? ['--use-angle=metal']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  }),
  report = [];
await Promise.all(
  Object.entries(SIZES).map(async ([size, [width, height]]) => {
    const phone = size === 'phone',
      page = await browser.newPage({ viewport: { width, height }, hasTouch: phone, isMobile: phone }),
      problems = [];
    page.on('pageerror', (e) => problems.push('script error: ' + e.message));
    page.on('response', (r) => {
      if (r.status() >= 400 && !OPTIONAL.test(r.url())) problems.push(`${r.status()} ${new URL(r.url()).pathname}`);
    });
    if (theme !== 'terminal')
      await page.addInitScript((t) => localStorage.setItem('city-ride-ui', JSON.stringify({ theme: t, v: 3 })), theme);
    try {
      await page.goto(url);
      await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 30000 });
      await page.waitForTimeout(1200);
      for (const [name, open] of Object.entries(SCREENS)) {
        await open(page);
        await page.waitForTimeout(450);
        for (const t of await page.evaluate(inspect, phone)) problems.push(`${name}: ${t}`);
        await page.screenshot({ path: join(OUT, `${size}-${name}.jpg`), type: 'jpeg', quality: 80 });
      }
      const s = await page.evaluate(() => {
        const s = ride.stats();
        return { fps: s.fps, ms: s.firstMs, mb: s.firstBytes / 1e6 };
      });
      report.push(
        `## ${size} ${width} x ${height}\nready in ${s.ms} ms, ${s.mb.toFixed(2)} MB of map files, ${s.fps} fps\n${problems.length ? problems.map((t) => '- ' + t).join('\n') : 'No problems found.'}`,
      );
    } catch (e) {
      report.push(`## ${size}\n- stopped: ${e.message.split('\n')[0]}\n${problems.map((t) => '- ' + t).join('\n')}`);
    }
  }),
);
// One picture with everything on it, for a first look.
const sheet = await browser.newPage({ viewport: { width: 1800, height: 900 } }),
  img = (n) => {
    const f = join(OUT, n);
    return existsSync(f)
      ? `<figure><img src="data:image/jpeg;base64,${readFileSync(f).toString('base64')}"><figcaption>${n.replace('.jpg', '')}</figcaption></figure>`
      : '';
  };
await sheet.setContent(
  `<style>body{margin:16px;background:#fff;font:600 15px system-ui}div{display:flex;gap:12px;margin-bottom:18px}figure{margin:0;flex:1 1 0;min-width:0}img{width:100%;border:1px solid #999}</style>${Object.keys(
    SIZES,
  )
    .map(
      (s) =>
        `<div>${Object.keys(SCREENS)
          .map((n) => img(`${s}-${n}.jpg`))
          .join('')}</div>`,
    )
    .join('')}`,
);
await sheet.screenshot({ path: join(OUT, 'sheet.jpg'), type: 'jpeg', quality: 82, fullPage: true });
await browser.close();
server.close();
if (made) rmSync(made, { recursive: true, force: true });
report.sort();
const text = `# Interface check, ${mock ? 'made-up town' : town}, ${theme} theme\n\n${report.join('\n\n')}\n`;
writeFileSync(join(OUT, 'report.md'), text);
console.log(text + '\nPictures: look/sheet.jpg and look/*.jpg');
if (/script error|stopped:/.test(text)) process.exitCode = 1; // layout remarks are for people to judge, these are not
