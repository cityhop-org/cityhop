// Draws the pictures that carry the logo: web/preview.jpg, shown when someone shares a link, web/icon.png for phones, and
// look/avatar.png for profile pages. Run after changing web/logo.svg: make brand
// --try=x,y,angle,height/x,y,angle,height/... saves those views to look/ instead, to choose a new one.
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
const VIEW = [-255, -670, 3.55, 42]; // The Flatiron Building from Madison Square Park: metres from the middle of town, radians clockwise from north, metres up
const tries = process.argv
  .find((a) => a.startsWith('--try='))
  ?.slice(6)
  .split('/')
  .map((v) => v.split(',').map(Number));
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
  const path = normalize(new URL(req.url, 'http://x').pathname);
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

async function city([x, y, a, z], options) {
  const page = await browser.newPage({ viewport: { width: 1200 - LEFT, height: 630 }, deviceScaleFactor: 1.5 });
  await page.addInitScript(() =>
    localStorage.setItem('city-ride-ui', JSON.stringify({ hover: true, markers: 'off', v: 3 })),
  );
  await page.goto(`http://127.0.0.1:${server.address().port}/?town=nyc`);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 30000 });
  await page.addStyleTag({ content: '.p,#foot,#compass,#go,#fly,#by{display:none!important}' });
  await page.evaluate((p) => Object.assign(ride.me, p, { v: 0, vz: 0, h: null }), { x, y, a, z });
  await page.waitForTimeout(5000); // streets, details and price tags near the new spot
  const picture = await page.screenshot(options);
  await page.close();
  return picture;
}

if (tries)
  await Promise.all(tries.map((v, i) => city(v, { path: join(LOOK, `try-${i}.jpg`), type: 'jpeg', quality: 80 })));
else {
  const logo = `data:image/svg+xml;base64,${readFileSync(join(WEB, 'logo.svg')).toString('base64')}`;
  const photo = `data:image/png;base64,${(await city(VIEW)).toString('base64')}`;
  const card = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await card.setContent(`<style>*{box-sizing:border-box}body{margin:0;width:1200px;height:630px;background:#0a0a0a;color:#f4f4f1;font-family:"JetBrains Mono",ui-monospace,"SF Mono",Menlo,monospace}
    #city{position:absolute;left:${LEFT}px;top:0;width:${1200 - LEFT}px;height:630px}#side{position:absolute;inset:0 auto 0 0;width:${LEFT}px;padding:52px 48px;border-right:2px solid #f4f4f1;display:flex;flex-direction:column}
    #name{display:flex;align-items:center;gap:14px;font-size:42px;font-weight:700;letter-spacing:-.03em}#name img{width:92px;margin:-10px 0 0 -14px}h1{margin:auto 0;font-size:60px;line-height:1.14;letter-spacing:-.05em}p{margin:0;font-size:21px;color:#4ade80;letter-spacing:-.02em;white-space:nowrap}</style>
    <img id="city" src="${photo}"><div id="side"><div id="name"><img src="${logo}">cityhop</div><h1>Try a city<br>before<br>you move</h1><p>Free to play in your browser</p></div>`);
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
