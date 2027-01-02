// Draws the pictures that carry the logo: web/preview.jpg, shown when someone shares a link, web/icon.png for phones, and
// look/avatar.png for profile pages. Run after changing web/logo.svg: make brand
// --try="?town=...&spot=...;?town=...&spot=..." saves those views to look/ instead, to choose a new one. A link copied in the game ends like that.
// --photo=<picture> puts that picture on the card instead of taking a new one.
// Map files of counties come from the website. What they show is public, and no price and no address is on the card.
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';
import { CHANNEL } from './chrome.mjs';
import { read } from './ts.mjs';

const ROOT = join(import.meta.dirname, '..'),
  WEB = join(ROOT, 'web'),
  LOOK = join(ROOT, 'look'),
  LEFT = 470;
const VIEW = '?town=32003&spot=36.103454,-115.172983,0,100', // the Strip in Las Vegas
  HOUR = 18, // when the sky is orange and the hotels light up
  LIVE = 'https://cityhop.cityhop.workers.dev';
const arg = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const tries = arg('try')?.split(';');
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.ts': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.css': 'text/css',
  '.webp': 'image/webp',
};
const server = createServer(async (req, res) => {
  const path = normalize(new URL(req.url, 'http://x').pathname);
  if (path.startsWith('/us/')) {
    const { range } = req.headers,
      r = await fetch(LIVE + path, { headers: range ? { range } : {} }).catch(() => null);
    return res.writeHead(r?.status ?? 502).end(r?.ok ? Buffer.from(await r.arrayBuffer()) : '');
  }
  const file =
    path === '/'
      ? join(WEB, 'index.html')
      : path.startsWith('/data/')
        ? join(ROOT, 'public-data', path.slice(6))
        : join(WEB, path);
  if (!existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(read(file));
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
mkdirSync(LOOK, { recursive: true });
const browser = await chromium.launch({
  channel: CHANNEL,
  args: process.platform === 'darwin' ? ['--use-angle=metal'] : [],
});

async function city(view, options) {
  const page = await browser.newPage({ viewport: { width: 1200 - LEFT, height: 630 }, deviceScaleFactor: 1.5 });
  await page.addInitScript(
    (hour) =>
      localStorage.setItem(
        'city-ride-ui',
        JSON.stringify({ v: 3, markers: 'off', real: false, hour, off: ['counties', 'districts', 'cities', 'zips'] }),
      ),
    HOUR,
  );
  await page.goto(`http://127.0.0.1:${server.address().port}/${view}`);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
  await page.addStyleTag({ content: '.p,#foot,#compass,#go,#fly,#by,#marks{display:none!important}' });
  await page.waitForFunction(
    () => ride.planted && !ride.stats().missing && [...ride.tiles.values()].every((t) => t.g),
    null,
    {
      timeout: 60000,
    },
  );
  await page.waitForTimeout(5000); // what comes last: trees, lights and details
  const picture = await page.screenshot(options);
  await page.close();
  return picture;
}

if (tries)
  await Promise.all(tries.map((v, i) => city(v, { path: join(LOOK, `try-${i}.jpg`), type: 'jpeg', quality: 80 })));
else {
  const logo = `data:image/svg+xml;base64,${readFileSync(join(WEB, 'logo.svg')).toString('base64')}`;
  const ready = arg('photo'),
    photo = ready
      ? `data:image/jpeg;base64,${readFileSync(ready).toString('base64')}`
      : `data:image/png;base64,${(await city(VIEW)).toString('base64')}`;
  const card = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await card.setContent(`<style>*{box-sizing:border-box}body{margin:0;width:1200px;height:630px;background:#0a0a0a;color:#f4f4f1;font-family:"JetBrains Mono",ui-monospace,"SF Mono",Menlo,monospace}
    #city{position:absolute;left:${LEFT}px;top:0;width:${1200 - LEFT}px;height:630px;object-fit:cover}#side{position:absolute;inset:0 auto 0 0;width:${LEFT}px;padding:52px 48px;border-right:2px solid #f4f4f1;display:flex;flex-direction:column}
    #name{display:flex;align-items:center;gap:14px;font-size:42px;font-weight:700;letter-spacing:-.03em}#name img{width:92px;margin:-10px 0 0 -14px}h1{margin:auto 0;font-size:60px;line-height:1.14;letter-spacing:-.05em}p{margin:0;font-size:21px;color:#4ade80;letter-spacing:-.02em;white-space:nowrap}</style>
    <img id="city" src="${photo}"><div id="side"><div id="name"><img src="${logo}">cityhop</div><h1>Get a feel<br>for a place<br>before<br>you go</h1><p>Free in your browser</p></div>`);
  await card.waitForTimeout(300);
  await card.screenshot({ path: join(WEB, 'preview.jpg'), type: 'jpeg', quality: 88 });
  for (const [size, path] of [
    [180, join(WEB, 'icon.png')],
    [512, join(LOOK, 'avatar.png')],
  ]) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<style>body{margin:0}img{display:block;width:100vw}</style><img src="${logo}">`);
    await page.screenshot({ path });
  }
}
await browser.close();
server.close();
