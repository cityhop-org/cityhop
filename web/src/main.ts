// Wires the parts together and runs the frame loop.
import * as T from '../vendor/three.module.min.js';
import { ask, net, latency } from './net.js';
import { objects, homes as homesSold, numbers, findable } from './files.js';
import { DATA, TOWNS, FIRST, town, county } from './town.js';
import { open, stream, where, openGates, tiles, world } from './world.js';
import { me, keys, bike, controls, jump, step, press, topSpeed, pick, RIDES, DEFAULT } from './rider.js';
import { loadListings, showListings, saleMarkers, pins, isListed } from './listings.js';
import { toLatLon, toLocal, zipAt } from './geo.js';
import { S } from './tile-mesh.js';
import { loadLayers, layerSwitches } from './layers.js';
import { projectLinks, cornerLinks } from './project.js';
import { searchBox } from './searchbox.js';
import { landing, nearSpot, closest, wishedStreet } from './cities.js';
import { sharedSpot, spotLink, shareButton, say } from './share.js';
import { begin, end, timed, health, frames } from './frames.js';
import { arriveIn, hopTo, notReady } from './hop.js';
import { refine } from './buildings/detail.js';
import { levelAt, showQuality, LEVELS } from './quality.js';
import { showLinks } from './links.js';
import { on, onSource, quick } from './sources.js';
import { frameStrip, chipClock } from './framestrip.js';
import { rich } from './materials.js';
import { ui, setConfig, loadConfig, onConfig } from './config.js';
import { markers } from './markers.js';
import { settings } from './settings.js';
import { active } from './filter.js';
import { flight, BUNNY } from './flight.js';
import { minimap } from './minimap.js';
import { compass } from './compass.js';
import { sea } from './water.js';
import { prices, loadPrices, areaAt, dollars } from './prices.js';
import { sky } from './sky.js';
import { recheck } from './sold-homes.js';
import { aim } from './target.js';
import { pedestrians } from './pedestrians.js';
import { traffic, sedan, suv, PAINT } from './traffic.js';
// Lights, poles and signs on the street, once they are there. See street-objects.js.
let furnish = null,
  wordFor,
  photosAt;
// The card about a home, fetched when first wanted. A tap on the 3D view hands it the line of sight from the eye through that point.
let card;
const homes3d = () =>
  (card ??= import('./home-card.js')
    .then((m) => m.homeCard(scene, me, () => menu(false), arrive))
    .catch((e) => {
      card = null;
      say('A new version is out. Reload the page to go on.');
      throw e;
    }));
const sight = (x, y) => {
    const p = cam.position,
      v = new T.Vector3((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2, 0.5).unproject(cam).sub(p).normalize();
    return { from: [p.x, -p.z, p.y], way: [v.x, -v.z, v.y] };
  },
  tapped = (ray) => {
    const thing = furnish?.hit(ray);
    if (thing)
      return say(
        `${wordFor(thing.type)}. Mapillary found it in street photos that people took here. It can be a few metres off.`,
        photosAt(toLatLon(thing.x, thing.y)),
        'See the real photos',
      );
    if (world.firstMs) homes3d().then((c) => c.tap(ray));
  };
const $ = (i) => document.getElementById(i),
  R = new T.WebGLRenderer({ antialias: true }),
  scene = new T.Scene(),
  cam = new T.PerspectiveCamera(62, 1, 0.3, 2500);
R.setPixelRatio(Math.min(devicePixelRatio, 1.75));
document.body.append(R.domElement);
controls(R.domElement, sight, tapped);
// The outline of the home under the mouse, see hover.js. Nothing is loaded for it on a phone.
let pointed = null;
R.domElement.addEventListener('pointermove', function first(e) {
  if (e.pointerType !== 'mouse' || !world.firstMs) return;
  R.domElement.removeEventListener('pointermove', first);
  homes3d()
    .then(async (card) => {
      const { hover } = await import('./hover.js');
      pointed = hover({ canvas: R.domElement, scene, sight, card });
      pointed.move(e.clientX, e.clientY);
    })
    .catch(() => {});
});
scene.add(bike);
const size = () => {
  R.setSize(innerWidth, innerHeight);
  cam.aspect = innerWidth / innerHeight;
  cam.updateProjectionMatrix();
};
addEventListener('resize', size);
size();
const light = sky(scene),
  before = scene.children.length,
  cars = traffic(scene, tiles),
  carParts = scene.children.slice(before),
  walkers = pedestrians(scene, tiles),
  places = markers($('marks'), tiles, cam),
  prices3d = pins($('marks'), cam, (P, spot) => homes3d().then((c) => (P ? c.openOutline(P) : c.openAt(...spot)))),
  clock = () => {
    const h = +$('time').value;
    light.setTime(h);
    $('tr').textContent = cars.setHour(h);
    $('tl').textContent =
      `${((Math.floor(h) + 11) % 12) + 1}:${String(Math.round((h % 1) * 60)).padStart(2, '0')} ${h % 24 < 12 ? 'am' : 'pm'}`;
  };
$('time').oninput = clock;
clock();
// Ride picker: four buttons that act as one radio group.
const rides = RIDES.map((r, i) => {
  const b = document.createElement('button'),
    m = document.createElement('small');
  b.type = 'button';
  b.setAttribute('role', 'radio');
  b.append(r.name, m);
  b.onclick = () => {
    ride(i);
    b.blur();
  };
  return { b, m, r };
});
function ride(i) {
  pick(i);
  $('fly').hidden = !['rocket', 'bunny', 'bird'].includes(RIDES[i].kind);
  $('flight').hidden = RIDES[i].kind !== 'rocket';
  $('float').hidden = RIDES[i].kind !== 'bunny';
  rides.forEach(({ b }, j) => {
    b.setAttribute('aria-checked', i === j);
    b.tabIndex = i === j ? 0 : -1;
  });
}
for (const [id, k] of [
  ['up', 'u'],
  ['down', 'n'],
]) {
  const b = $(id);
  b.onpointerdown = (e) => {
    e.preventDefault();
    b.setPointerCapture(e.pointerId);
    press(k, true);
  };
  b.onpointerup = b.onpointercancel = () => press(k, false);
}
$('ride').append(...rides.map((r) => r.b));
$('ride').onkeydown = (e) => {
  const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!d) return;
  e.preventDefault();
  e.stopPropagation();
  const i = (rides.findIndex((r) => r.b === document.activeElement) + d + rides.length) % rides.length;
  ride(i);
  rides[i].b.focus();
};
ride(DEFAULT);
// Move the rider to a spot; returns what went wrong, if anything.
const arrive = ([x, y, a = me.a]) => {
  if (!world.idx.set.has(Math.floor(x / S) + '_' + Math.floor(y / S))) return 'That spot is outside this town';
  Object.assign(me, { x, y, a, v: 0, z: 0, vz: 0, h: null });
};
// A zip code or "lat, lon" typed into the search box becomes a row of its own.
function special(q) {
  const ll = q.match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/);
  if (ll && Math.abs(+ll[1]) <= 90 && Math.abs(+ll[2]) <= 180 && /[.,]/.test(q))
    return [
      {
        name: q,
        title: `${ll[1]}, ${ll[2]}`,
        sub: 'Coordinates',
        kind: 'place',
        go: () => arrive(toLocal(+ll[1], +ll[2])),
      },
    ];
  if (!/^\d{5}$/.test(q)) return [];
  return [
    {
      name: q,
      title: q,
      sub: 'Zip code',
      kind: 'area',
      here:
        Object.hasOwn(world.idx.zips || {}, q) && Object.values(world.idx.streets).some((p) => zipAt(p[0], p[1]) === q),
      go() {
        const p = Object.values(world.idx.streets).filter((s) => zipAt(s[0], s[1]) === q);
        if (!p.length) return 'That zip code is outside this town';
        const m = [0, 1].map((i) => p.reduce((t, s) => t + s[i], 0) / p.length);
        return arrive(p.sort((a, b) => Math.hypot(a[0] - m[0], a[1] - m[1]) - Math.hypot(b[0] - m[0], b[1] - m[1]))[0]);
      },
    },
  ];
}

LEVELS.forEach((l) => {
  const d = document.createElement('div'),
    i = document.createElement('i');
  i.style.background = l.color;
  d.append(i, l.name);
  $('dk').append(d);
});
const stats = () => ({
  ...net,
  firstMs: world.firstMs,
  firstBytes: world.firstBytes,
  fps,
  calls: R.info.render.calls,
  tris: R.info.render.triangles,
  shapes: R.info.memory.geometries,
  pictures: R.info.memory.textures,
  dist: me.dist,
  loaded: tiles.size,
});
let fps = 0;
let explain;
const details = (i) =>
  (explain ??= import('./about.js').then((m) =>
    m.about($('how'), stats, () => world.idx?.tiles.length || 0, scene),
  )).then((show) => show(i));
$('how').onclick = () => details(0);
$('data').onclick = () => {
  $('data').blur();
  details(5);
};
const menu = (open = !$('set').classList.contains('open')) => {
  $('set').classList.toggle('open', open);
  $('menu').setAttribute('aria-expanded', open);
  $('menu').textContent = open ? 'Close' : 'Menu';
};
$('menu').onclick = () => {
  menu();
  $('menu').blur();
};
// A short hint and the full credits show at first, then get out of the way.
// Opened, the credits are long: on a screen of usual height they would push the map over the readout. The name of OpenStreetMap always shows.
if (innerHeight < 1050) $('by').open = false;
setTimeout(() => {
  $('help').classList.add('gone');
  $('by').open = false;
}, 9000);
// Everything the start needs is asked for at once. Each of these used to wait for the one before it.
const soon = (p) => {
    p.catch(() => {});
    return p;
  },
  opening = soon(open(scene)),
  listed = soon(loadListings(scene)),
  spawn = soon(
    ask(DATA + 'spawn.json')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
  ),
  wishing = county && nearSpot(location.search) ? soon(findable(county)) : null;
// What each source covers here, loaded when asked for.
let covers = null;
$('cover').onclick = $('cover2').onclick = async (e) => {
  e.target.blur();
  if (covers && !covers.failed()) return covers.open();
  covers?.remove();
  covers = await import('./coverage.js')
    .then((m) => m.coverage())
    .catch(() => {
      say('A new version is out. Reload the page to go on.');
      return null;
    });
};
// The filter panel, see filter.js and filterpanel.js. Its button says how many filters are on.
let filters, layered;
$('filt').onclick = () =>
  (filters ??= import('./filterpanel.js').then((m) => m.filterPanel($('filt'))))
    .then((p) => {
      layered?.then((l) => l.toggle(false));
      p.toggle();
    })
    .catch(() => {
      filters = null;
      say('A new version is out. Reload the page to go on.');
    });
// Map layers: every source on or off while riding, see sourcepanel.js. Its button says how many are off.
$('lay').onclick = () =>
  (layered ??= import('./sourcepanel.js').then((m) => m.layerPanel($('lay'))))
    .then((p) => {
      filters?.then((f) => f.toggle(false));
      p.toggle();
    })
    .catch(() => {
      layered = null;
      say('A new version is out. Reload the page to go on.');
    });
onConfig(offCount);
function offCount() {
  const n = ui.off.length,
    b = $('lay').querySelector('b');
  b.hidden = !n;
  b.textContent = n;
}
offCount();
onConfig((u) => {
  const n = active(u.filter).length,
    b = $('filt').lastElementChild;
  b.hidden = !n;
  b.textContent = n;
  $('filt').setAttribute('aria-label', n ? `Filter homes, ${n} on` : 'Filter homes');
});
settings($('cust'));
await loadConfig();
flight($('flight'));
flight($('float'), BUNNY);
addEventListener('keydown', (e) => {
  if (
    e.target.matches?.('input,select') ||
    e.metaKey ||
    e.ctrlKey ||
    e.repeat ||
    document.querySelector('dialog[open]')
  )
    return;
  const k = e.key.toLowerCase();
  if (k === 'm') menu();
  if (k === '/') {
    e.preventDefault();
    $('q').focus();
  }
  if (rides[k - 1]) ride(k - 1);
  if (k === 'i') details(0);
  if (k === 'n' || k === 'e') homes3d().then((c) => c.nearest());
  if (k === 'b') homes3d().then((c) => c.spot());
  if (k === 'g') setConfig({ graph: !ui.graph, ...(!ui.graph && ui.hud === 'off' && { hud: 'compact' }) });
  if (k === 'l') $('lay').click();
  if (k === 'p') say(quick() ? 'Street details on' : 'Street details off');
  if (k === 'h') document.body.classList.toggle('bare');
  if (k === 'f' && !$('flight').hidden) setConfig({ hover: !ui.hover });
  if (k === 'f' && !$('float').hidden) {
    setConfig({ float: !ui.float });
    say(ui.float ? 'Gravity off' : 'Gravity on');
  }
});
await opening.catch((e) => {
  notReady();
  throw e;
});
const homes = await listed;
// The + and - in the corner of the readout and the map.
const expand = (id, name, isOpen, toggle) => {
  const b = $(id);
  b.onclick = () => {
    toggle();
    b.blur();
  };
  onConfig((u) => {
    const o = isOpen(u);
    b.textContent = o ? '\u2013' : '+';
    b.setAttribute('aria-expanded', o);
    b.setAttribute('aria-label', (o ? 'Shrink ' : 'Expand ') + name);
    b.title = o ? 'Shrink' : 'Expand';
  });
};
expand(
  'hudx',
  'the readout',
  (u) => u.hud === 'full',
  () => setConfig({ hud: ui.hud === 'full' ? 'compact' : 'full' }),
);
expand(
  'mapx',
  'the map',
  (u) => u.bigMap,
  () => setConfig({ bigMap: !ui.bigMap }),
);
onConfig((u) => {
  $('map').classList.toggle('big', u.bigMap);
  document.documentElement.dataset.theme = u.theme;
  document.documentElement.dataset.hud = u.hud;
  $('photo').hidden = !u.photos;
  $('homes').hidden = !u.links && (!homes || !u.listings);
  rides.forEach(({ m, r }) => {
    const mph = r.kind === 'bunny' ? Math.round(u.fast * 2.237) : r.mph;
    m.textContent =
      u.units === 'mph'
        ? mph.toLocaleString('en-US') + ' mph'
        : Math.round(mph * 1.609).toLocaleString('en-US') + ' km/h';
  });
  $('ll').hidden = !u.position;
  $('compass').hidden = !u.compass;
  $('sp').hidden = !u.speed;
  $('data').hidden = !u.data;
  $('links').hidden = !u.links;
  $('key').hidden = !homes || !u.listings;
  $('tr').hidden = !u.traffic;
  document.documentElement.style.setProperty('--k', u.scale);
  carParts.forEach((o) => (o.visible = u.traffic));
  if (u.traffic) clock();
});
const testing = new URLSearchParams(location.search).has('test'),
  extra = {};
$('spot').onclick = () => {
  $('spot').blur();
  homes3d().then((c) => c.spot());
};
// Cities to switch between, and which credits apply.
document.title = 'Cityhop: ' + TOWNS[town].name;
for (const [k, t] of Object.entries(TOWNS)) {
  const a = document.createElement('a');
  a.href = k === FIRST ? './' : '?town=' + k;
  a.textContent = t.name;
  if (k === town) a.setAttribute('aria-current', 'page');
  a.onclick = (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    if (k !== town) hopTo(a.href);
  };
  $('towns').append(a);
}
arriveIn(() => {
  R.render(scene, cam);
  const c = document.createElement('canvas'),
    k = Math.min(1, 1100 / R.domElement.width);
  c.width = R.domElement.width * k;
  c.height = R.domElement.height * k;
  c.getContext('2d').drawImage(R.domElement, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
});
projectLinks($('links2'));
cornerLinks($('corner'));
// A town of your own is only on this computer, so there is no link to it.
if (!TOWNS[town].local) shareButton($('share'), () => spotLink(town, toLatLon(me.x, me.y), me.a, me.z));
if (county) {
  $('credit').textContent = Object.keys(world.idx.shots || {}).length
    ? 'Aerials of towns: USGS. Heights: OpenStreetMap where known, else estimated. Hills: AWS Terrain Tiles. Trees, windows and wall colours are estimated.'
    : 'Heights: OpenStreetMap where known, else estimated. Hills: AWS Terrain Tiles. Trees, ground, roof, window and wall colours are estimated.';
  $('tagnote').hidden = true;
  const credit = () =>
    homesSold().then((h) => {
      if (!h.source) return;
      $('credit').textContent += ` Homes sold: ${h.source}.`;
      const later = () => (world.firstMs ? recheck(tiles, numbers) : setTimeout(later, 500));
      later();
    });
  if (on('sold')) credit();
  else {
    let once = 0;
    onSource('sold', (yes) => yes && !once++ && credit());
  }
} else if (town !== 'local') {
  $('credit').textContent =
    'Aerials: USGS. Building heights: OpenStreetMap. Trees, and condo and co-op sales from the last year: NYC Open Data; floors are read from unit numbers. Typical prices: Zillow Research, US Census. Tree sizes, windows and wall colours are estimated.';
  $('tagnote').hidden = true;
}
searchBox($('go'), {
  streets: world.idx.streets,
  extra,
  me,
  special,
  go: (p, home) => {
    const bad = arrive(p);
    if (!bad && home) aim(home, p);
    return bad;
  },
  metric: () => ui.units !== 'mph',
});
// Optional private start point: data/spawn.json = {"x":..,"y":..,"a":..} in metres and radians. Git ignores web/data.
const home = await spawn;
const asked = new URLSearchParams(location.search).has('spot'),
  shared = sharedSpot(location.search);
let spot = shared ? [...toLocal(shared.lat, shared.lon), shared.a] : landing(location.search);
const onStreet = wishedStreet(location.search),
  looked = !shared && new URLSearchParams(location.search).get('home');
if (spot && looked) aim(looked, spot);
const wish = !shared && county && nearSpot(location.search);
if (wish)
  spot = await wishing
    .then((f) =>
      closest(
        f.streets,
        toLocal(...wish),
        (p) => world.idx.set.has(Math.floor(p[0] / S) + '_' + Math.floor(p[1] / S)),
        onStreet,
      ),
    )
    .catch(() => null);
if (spot || asked) history.replaceState(null, '', location.pathname + (town === FIRST ? '' : '?town=' + town));
const landed = spot && !arrive(spot);
if (asked && !(shared && landed)) say('That link does not lead to a spot on this map.');
if (landed) {
  if (shared?.z) Object.assign(me, { z: shared.z, held: true });
} else if (home) Object.assign(me, { x: home.x, y: home.y, a: home.a });
else if (world.idx.start) arrive(world.idx.start);
else jump('Mount Vernon Road') || jump(Object.keys(world.idx.streets)[0]);
// Read before the address is tidied up, see testride.js.
const test = testing ? (await import('./testride.js')).testRide(me, world, say) : null;
if (test) {
  ride(RIDES.findIndex((r) => r.kind === 'bunny'));
  $('by').open = false;
  setConfig({ graph: true, ...(ui.hud === 'off' && { hud: 'compact' }) });
}
let last = performance.now(),
  tick = 0,
  fr = 0,
  ft = last;
// Speed, height, distance and direction, in the units chosen in Customize.
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
function gauges() {
  const mi = ui.units === 'mph',
    set = (id, v, u) => {
      $(id).textContent = v;
      $(id + 'u').textContent = u;
    },
    deg = ((((me.a * 180) / Math.PI) % 360) + 360) % 360;
  set('v', Math.round(Math.abs(me.v) * (mi ? 2.237 : 3.6)), (me.v < -0.3 ? 'reverse ' : '') + ui.units);
  set('alt', Math.round(me.z * (mi ? 3.281 : 1)), mi ? 'ft' : 'm');
  set('trip', (me.dist / (mi ? 1609 : 1000)).toFixed(2), mi ? 'mi' : 'km');
  set('dir', POINTS[Math.round(deg / 45) % 8], (Math.round(deg) % 360) + '\u00b0');
  $('bar').firstChild.style.transform = `scaleX(${Math.min(1, Math.abs(me.v) / topSpeed())})`;
}
// Typical prices: the zip's from Zillow, the immediate area's from the Census.
function cost(z) {
  const show = prices && ui.prices && on('prices');
  $('cost').hidden = !show;
  if (!show) return;
  const q = prices.zips[z] || {},
    a = areaAt(me.x, me.y);
  $('ph').textContent = dollars(q.value);
  $('pr').textContent = q.rent ? dollars(q.rent) + '/mo' : '\u2013';
  $('pa').textContent = dollars(a?.value);
  $('ph').title = $('pr').title = `Typical for zip ${z}, Zillow Research, ${prices.month}`;
  $('pa').title = `Typical home value in this neighbourhood, US Census, ${prices.years}`;
}
const chip = chipClock(R.getContext()),
  drawPace = frameStrip($('pace'), !!chip);
onConfig((u) => ($('pace').hidden = !u.graph));
// Lights, poles and signs come well after the first picture: the squares around the rider need the connection more.
const LATER = 3000;
let thinging = false;
const things = (wait = LATER) =>
  !on('objects') || furnish || thinging
    ? 0
    : world.firstMs
      ? ((thinging = true),
        setTimeout(async () => {
          const d = await objects();
          thinging = false;
          if (!d) return;
          const made = await import('./street-objects.js').catch(() => null);
          if (!made) return;
          const { streetObjects } = made;
          ({ wordFor, photosAt } = made);
          furnish = streetObjects(scene, d);
          $('credit').append(
            ' Street lights, signs and bins: ',
            Object.assign(document.createElement('a'), {
              href: d.url,
              textContent: d.source,
              target: '_blank',
              rel: 'noopener noreferrer',
            }),
            ` (${d.licence}).`,
          );
        }, wait))
      : setTimeout(things, 500);
things();
onSource('objects', (yes) => (yes ? things(0) : furnish?.clear()));
// What we estimate close by, see garden.js. It comes as late, and not at all while both are off.
let plant = null,
  sowing = false;
const estimated = () => on('plants') || on('surfaces'),
  planting = (wait = LATER) =>
    !estimated() || plant || sowing
      ? 0
      : world.firstMs
        ? ((sowing = true),
          setTimeout(async () => {
            const m = await import('./garden.js').catch(() => null);
            sowing = false;
            if (m) plant = m.garden(scene, tiles, objects, { sedan, suv, PAINT });
          }, wait))
        : setTimeout(planting, 500);
planting();
for (const id of ['plants', 'surfaces']) onSource(id, (yes) => yes && planting(0));
onConfig(() => (rich.value = on('surfaces') ? 1 : 0));
let drawMap = () => {};
const turnCompass = compass($('compass').firstChild);
function frame(now) {
  const gap = now - last,
    dt = Math.min(0.05, gap / 1000);
  last = now;
  begin(now, net.files);
  const from = performance.now();
  test?.(dt, gap);
  step(dt, cam);
  if (ui.traffic) cars.step(dt, me);
  walkers.step(dt, me, +$('time').value, ui.pedestrians);
  sea(scene, tiles, me, now);
  places.move();
  prices3d.move();
  light.follow(me);
  openGates(me);
  timed('detail on nearby houses', () => refine(tiles, me));
  fr++;
  if (now - ft > 1000) {
    fps = Math.round((fr * 1000) / (now - ft));
    fr = 0;
    ft = now;
  }
  turnCompass(me.a);
  if (tick % 8 === 0) drawMap();
  if (ui.graph && tick % 6 === 3) drawPace();
  if (tick++ % 15 === 0 || !world.firstMs) {
    stream(me);
    timed('traffic for new streets', () => cars.sync());
    walkers.sync(me);
    showListings(me, ui.listings);
    places.pick(me, ui, prices3d.pick(me, ui), isListed);
    showQuality(ui.photos);
    $('ql').textContent = levelAt(me.x, me.y)?.name || 'Loading';
    $('st').textContent = where(me) || 'Unnamed road or path';
    {
      const [la, lo] = toLatLon(me.x, me.y),
        z = zipAt(me.x, me.y);
      showLinks($('links'), z);
      cost(z);
      $('ll').textContent = `${la.toFixed(5)}, ${lo.toFixed(5)}${z ? `  zip ${z}` : ''}`;
    }
    gauges();
    $('net').textContent = `${(net.bytes / 1e6).toFixed(2)} MB  ${latency() ?? 0} ms  ${fps} fps`;
  }
  if (ui.graph) chip?.start(frames.at);
  if (furnish && on('objects') && tick % 15 === 7) timed('things on the street', () => furnish(me));
  if (plant && tick % 15 === 11) timed('hedges, trees and parked cars', () => plant(me));
  if (pointed) timed('the home under the mouse', () => pointed.frame());
  timed('drawing', () => R.render(scene, cam));
  chip?.stop();
  end(from);
  requestAnimationFrame(frame);
}
// For measuring: ride.stats()
try {
  sessionStorage.removeItem('city-ride-retry');
} catch {}
window.ride = {
  get planted() {
    return !!plant;
  },
  homes: homes3d,
  pointed: () => pointed?.on()?.id || null,
  sight,
  me,
  keys,
  tiles,
  jump,
  stats,
  health,
  frames,
  cars: cars.sim,
};
requestAnimationFrame(frame);
let listing = false;
const moreLayers = () =>
  loadLayers().then((l) => {
    if (l.length && !listing) {
      listing = true;
      onConfig(layerSwitches($('layers')));
    }
  });
if (on('layers')) moreLayers();
else $('layers').hidden = true;
onSource('layers', (yes) => (yes ? moreLayers() : ($('layers').hidden = true)));
loadPrices()
  .then(() => minimap($('map'), saleMarkers()))
  .then((f) => (drawMap = f)); // after the first frame, so it never delays the start
