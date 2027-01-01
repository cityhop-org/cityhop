// Wires the parts together and runs the frame loop.
import type { about } from './about.ts';
import type { borderLines } from './border-lines.ts';
import type { Config } from './config.ts';
import type { coverage } from './coverage.ts';
import type { filterPanel } from './filterpanel.ts';
import type { PointsSource, ZipPrice } from './formats.ts';
import type { homeCard } from './home-card.ts';
import type { hover } from './hover.ts';
import type { Found } from './search.ts';
import type { garden } from './garden.ts';
import type { savedPanel } from './saved-panel.ts';
import type { horizon } from './horizon.ts';
import type { layerPanel } from './sourcepanel.ts';
import type { photosAt, streetObjects, wordFor } from './street-objects.ts';
import type { Spot, Vec3 } from './types.ts';
import { fields, isNumber, maybe } from './read.ts';
import * as T from '../vendor/three.module.min.js';
import { typing } from './keys.ts';
import { ask, net, latency } from './net.ts';
import { objects, homes as homesSold, numbers, findable, pointsOf, started } from './files.ts';
import { DATA, TOWNS, FIRST, town, county } from './town.ts';
import { now, onEnter, onJoin, placeNow } from './county.ts';
import { border } from './border.ts';
import { ends, missing, open, stream, where, openGates, tiles, world, index } from './world.ts';
import { me, keys, bike, controls, jump, step, press, topSpeed, pick, RIDES, DEFAULT } from './rider.ts';
import { loadListings, showListings, saleMarkers, pins, isListed } from './listings.ts';
import { toLatLon, toLocal, zipAt } from './geo.ts';
import { S } from './tile-mesh.ts';
import { loadLayers, layerSwitches } from './layers.ts';
import { projectLinks, cornerLinks } from './project.ts';
import { searchBox } from './searchbox.ts';
import { landing, nearSpot, closest, wishedStreet } from './cities.ts';
import { sharedSpot, spotLink, shareButton, say } from './share.ts';
import { begin, end, timed, health, frames } from './frames.ts';
import { arriveIn, hopTo, notReady } from './hop.ts';
import { refine } from './buildings/detail.ts';
import { levelAt, showQuality, LEVELS } from './quality.ts';
import { showLinks } from './links.ts';
import { LINES, on, onSource, quick } from './sources.ts';
import { frameStrip, chipClock } from './framestrip.ts';
import { rich } from './materials.ts';
import { ui, setConfig, loadConfig, onConfig, FALLBACK } from './config.ts';
import { markers } from './markers.ts';
import { settings } from './settings.ts';
import { active } from './filter.ts';
import { flight, BUNNY } from './flight.ts';
import { minimap } from './minimap.ts';
import { compass } from './compass.ts';
import { sea } from './water.ts';
import { prices, loadPrices, areaAt, dollars } from './prices.ts';
import { sky } from './sky.ts';
import { recheck, forget as forgetSides } from './sold-homes.ts';
import { aim, settle, vouch } from './target.ts';
import { pedestrians } from './pedestrians.ts';
import { traffic, sedan, suv, PAINT } from './traffic.ts';
// Lights, poles and signs on the street, once they are there. See street-objects.ts.
let furnish: ReturnType<typeof streetObjects> | null = null,
  told: { wordFor: typeof wordFor; photosAt: typeof photosAt } | null = null;
// A part of the page, and what kind of element it has to be.
const must = <E extends Element>(e: Element | null, kind: new () => E, name: string): E => {
    if (e instanceof kind) return e;
    throw Error(`The page has no ${name}`);
  },
  $ = (id: string) => must(document.getElementById(id), HTMLElement, id),
  time = must($('time'), HTMLInputElement, 'time'),
  credits = must($('by'), HTMLDetailsElement, 'by'),
  R = new T.WebGLRenderer({ antialias: true }),
  scene = new T.Scene(),
  cam = new T.PerspectiveCamera(62, 1, 0.3, 2500);
// Saved homes, see saved-panel.ts. It takes the place of the card, and a card takes its place.
let saves: Promise<ReturnType<typeof savedPanel>> | null = null;
const putAway = () =>
  void saves?.then((s) => {
    s.toggle(false);
  });
// The card about a home, fetched when first wanted. A tap on the 3D view hands it the line of sight from the eye through that point.
let card: Promise<ReturnType<typeof homeCard>> | null = null,
  opened: ReturnType<typeof homeCard> | null = null;
const homes3d = () =>
  (card ??= import('./home-card.ts')
    .then(
      (m) =>
        (opened = m.homeCard(
          scene,
          cam,
          me,
          () => {
            menu(false);
            putAway();
          },
          arrive,
        )),
    )
    .catch((e: unknown) => {
      card = null;
      late(e);
      throw e;
    }));
// A window that is fetched on its first click did not open. Mostly its file is gone, because a new version is out. Anything else is a fault of
// ours, so the real reason always goes to the console, where the tests look.
function late(e: unknown) {
  console.error(e);
  const gone = e instanceof TypeError && /import|module/i.test(e.message);
  say(gone ? 'A new version is out. Reload the page to go on.' : 'That did not open. Reload the page and try again.');
}
const sight = (x: number, y: number): { from: Vec3; way: Vec3 } => {
    const p = cam.position,
      v = new T.Vector3((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2, 0.5).unproject(cam).sub(p).normalize();
    return { from: [p.x, -p.z, p.y], way: [v.x, -v.z, v.y] };
  },
  tapped = (ray: ReturnType<typeof sight>) => {
    const thing = furnish?.hit(ray);
    if (thing && told) {
      say(
        `${told.wordFor(thing.type)}. Mapillary found it in street photos that people took here. It can be a few metres off.`,
        told.photosAt(toLatLon(thing.x, thing.y)),
        'See the real photos',
      );
      return;
    }
    if (world.firstMs) void homes3d().then((c) => c.tap(ray));
  };
R.setPixelRatio(Math.min(devicePixelRatio, 1.75));
document.body.append(R.domElement);
controls(R.domElement, sight, tapped);
// The outline of the home under the mouse, see hover.ts. Nothing is loaded for it on a phone.
let pointed: ReturnType<typeof hover> | null = null;
R.domElement.addEventListener('pointermove', function first(e) {
  if (e.pointerType !== 'mouse' || !world.firstMs) return;
  R.domElement.removeEventListener('pointermove', first);
  void homes3d()
    .then(async (card) => {
      const { hover } = await import('./hover.ts');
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
    const h = +time.value;
    light.setTime(h);
    $('tr').textContent = cars.setHour(h);
    $('tl').textContent =
      `${((Math.floor(h) + 11) % 12) + 1}:${String(Math.round((h % 1) * 60)).padStart(2, '0')} ${h % 24 < 12 ? 'am' : 'pm'}`;
  };
time.oninput = clock;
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
function ride(i: number) {
  pick(i);
  $('fly').hidden = !['rocket', 'bunny', 'bird'].includes(RIDES[i].kind);
  $('flight').hidden = RIDES[i].kind !== 'rocket';
  $('float').hidden = RIDES[i].kind !== 'bunny';
  rides.forEach(({ b }, j) => {
    b.setAttribute('aria-checked', String(i === j));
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
  b.onpointerup = b.onpointercancel = () => {
    press(k, false);
  };
}
$('ride').append(...rides.map((r) => r.b));
$('ride').onkeydown = (e) => {
  const steps: Record<string, number | undefined> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 },
    d = steps[e.key];
  if (!d) return;
  e.preventDefault();
  e.stopPropagation();
  const i = (rides.findIndex((r) => r.b === document.activeElement) + d + rides.length) % rides.length;
  ride(i);
  rides[i].b.focus();
};
ride(DEFAULT);
// Move the rider to a spot; returns what went wrong, if anything.
function arrive([x, y, a = me.a]: Spot): string | undefined {
  if (!index().set.has(`${Math.floor(x / S)}_${Math.floor(y / S)}`)) return 'That spot is outside this town';
  Object.assign(me, { x, y, a, v: 0, z: 0, vz: 0, h: null });
  return undefined;
}
// A zip code or "lat, lon" typed into the search box becomes a row of its own.
function special(q: string): Found[] {
  const ll = /^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/.exec(q);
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
      here: Object.hasOwn(index().zips, q) && Object.values(index().streets).some((p) => zipAt(p[0], p[1]) === q),
      go() {
        const p = Object.values(index().streets).filter((s) => zipAt(s[0], s[1]) === q);
        if (!p.length) return 'That zip code is outside this town';
        const m = [p.reduce((t, s) => t + s[0], 0) / p.length, p.reduce((t, s) => t + s[1], 0) / p.length];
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
let fps = 0;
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
  missing: missing(),
});
let explain: Promise<ReturnType<typeof about>> | undefined;
const details = (i: number) =>
  (explain ??= import('./about.ts').then((m) =>
    m.about($('how'), stats, () => world.idx?.tiles.length || 0, scene),
  )).then((show) => {
    show(i);
  });
$('how').onclick = () => {
  void details(0);
};
$('data').onclick = () => {
  $('data').blur();
  void details(5);
};
function menu(open = !$('set').classList.contains('open')) {
  $('set').classList.toggle('open', open);
  $('menu').setAttribute('aria-expanded', String(open));
  $('menu').textContent = open ? 'Close' : 'Menu';
}
$('menu').onclick = () => {
  menu();
  $('menu').blur();
};
// A short hint and the full credits show at first, then get out of the way.
// Opened, the credits are long: on a screen of usual height they would push the map over the readout. The name of OpenStreetMap always shows.
if (innerHeight < 1050) credits.open = false;
setTimeout(() => {
  $('help').classList.add('gone');
  credits.open = false;
}, 9000);
// Everything the start needs is asked for at once. Each of these used to wait for the one before it.
const isSpawn = fields({ x: isNumber, y: isNumber, a: maybe(isNumber) });
const soon = <V>(p: Promise<V>) => {
    p.catch(() => {});
    return p;
  },
  opening = soon(open(scene)),
  listed = soon(loadListings(scene)),
  spawn = soon(
    ask(DATA + 'spawn.json')
      .then((r): unknown => (r.ok ? r.json() : null))
      .then((x) => (isSpawn(x) ? x : null))
      .catch(() => null),
  ),
  wishing = county && nearSpot(location.search) ? soon(findable(county)) : null;
// What each source covers here, loaded when asked for.
let covers: Awaited<ReturnType<typeof coverage>> | null = null;
const showCovers = async () => {
  if (covers && !covers.failed()) {
    covers.open();
    return;
  }
  covers?.remove();
  covers = await import('./coverage.ts')
    .then((m) => m.coverage())
    .catch((e: unknown) => {
      late(e);
      return null;
    });
};
$('cover').onclick = $('cover2').onclick = (e) => {
  if (e.target instanceof HTMLElement) e.target.blur();
  void showCovers();
};
// The filter panel, see filter.ts and filterpanel.ts. Its button says how many filters are on.
let filters: Promise<ReturnType<typeof filterPanel>> | null = null,
  layered: ReturnType<typeof layerPanel> | null = null;
$('filt').onclick = () => {
  void (filters ??= import('./filterpanel.ts').then((m) => m.filterPanel($('filt'))))
    .then((p) => {
      void layered?.then((l) => {
        l.toggle(false);
      });
      putAway();
      p.toggle();
    })
    .catch((e: unknown) => {
      filters = null;
      late(e);
    });
};
// Map layers: every source on or off while riding, see sourcepanel.ts. Its button says how many are off.
$('lay').onclick = () => {
  void (layered ??= import('./sourcepanel.ts').then((m) => m.layerPanel($('lay'))))
    .then((p) => {
      void filters?.then((f) => {
        f.toggle(false);
      });
      putAway();
      p.toggle();
    })
    .catch((e: unknown) => {
      layered = null;
      late(e);
    });
};
$('saves').onclick = () => {
  void (saves ??= import('./saved-panel.ts').then((m) => m.savedPanel($('saves'), { go: arrive, card: homes3d })))
    .then((p) => {
      for (const other of [layered, filters])
        void other?.then((o) => {
          o.toggle(false);
        });
      opened?.close();
      p.toggle();
    })
    .catch((e: unknown) => {
      saves = null;
      late(e);
    });
};
onConfig(offCount);
function offCount() {
  const n = ui.off.filter((id) => !FALLBACK.off.includes(id)).length,
    b = must($('lay').querySelector('b'), HTMLElement, 'count of layers that are off');
  b.hidden = !n;
  b.textContent = String(n);
}
offCount();
onConfig((u) => {
  const n = active(u.filter).length,
    b = must($('filt').lastElementChild, HTMLElement, 'count of filters');
  b.hidden = !n;
  b.textContent = String(n);
  $('filt').setAttribute('aria-label', n ? `Filter homes, ${n} on` : 'Filter homes');
});
// The graph is part of the readout, so it cannot show while that is off.
const readout = (): Partial<Config> => (ui.hud === 'off' ? { hud: 'compact' } : {});
settings($('cust'));
await loadConfig();
flight($('flight'));
flight($('float'), BUNNY);
// What each letter does. The digits choose a ride.
const closestHome = () => void homes3d().then((c) => c.nearest());
const KEYS: Record<string, (e: KeyboardEvent) => void> = {
  m() {
    menu();
  },
  '/'(e) {
    e.preventDefault();
    $('q').focus();
  },
  i: () => void details(0),
  n: closestHome,
  e: closestHome,
  b: () =>
    void homes3d().then((c) => {
      c.spot();
    }),
  g() {
    setConfig({ graph: !ui.graph, ...(!ui.graph && readout()) });
  },
  l() {
    $('lay').click();
  },
  p() {
    say(quick() ? 'Street details on' : 'Street details off');
  },
  h() {
    document.body.classList.toggle('bare');
  },
  f() {
    if (!$('flight').hidden) setConfig({ hover: !ui.hover });
    if ($('float').hidden) return;
    setConfig({ float: !ui.float });
    say(ui.float ? 'Gravity off' : 'Gravity on');
  },
};
addEventListener('keydown', (e) => {
  if (typing(e) || e.metaKey || e.ctrlKey || e.repeat || document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase(),
    n = Number(k) - 1;
  if (rides[n]) ride(n);
  else if (Object.hasOwn(KEYS, k)) KEYS[k](e);
});
await opening.catch((e: unknown) => {
  notReady();
  throw e;
});
const homes = await listed;
// The + and - in the corner of the readout and the map.
const expand = (id: string, name: string, isOpen: (u: Config) => boolean, toggle: () => void) => {
  const b = $(id);
  b.onclick = () => {
    toggle();
    b.blur();
  };
  onConfig((u) => {
    const o = isOpen(u);
    b.textContent = o ? '\u2013' : '+';
    b.setAttribute('aria-expanded', String(o));
    b.setAttribute('aria-label', (o ? 'Shrink ' : 'Expand ') + name);
    b.title = o ? 'Shrink' : 'Expand';
  });
};
expand(
  'hudx',
  'the readout',
  (u) => u.hud === 'full',
  () => {
    setConfig({ hud: ui.hud === 'full' ? 'compact' : 'full' });
  },
);
expand(
  'mapx',
  'the map',
  (u) => u.bigMap,
  () => {
    setConfig({ bigMap: !ui.bigMap });
  },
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
  document.documentElement.style.setProperty('--k', String(u.scale));
  carParts.forEach((o) => (o.visible = u.traffic));
  if (u.traffic) clock();
});
const testing = new URLSearchParams(location.search).has('test'),
  extra: Record<string, Spot> = {};
$('spot').onclick = () => {
  $('spot').blur();
  void homes3d().then((c) => {
    c.spot();
  });
};
// Cities to switch between, and which credits apply.
document.title = 'Cityhop: ' + TOWNS[town].name;
onEnter(() => {
  document.title = 'Cityhop: ' + now.name;
  void loadPrices();
  if (!document.querySelector('dialog[open]')) {
    covers?.remove();
    covers = null;
  }
});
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
  c.getContext('2d')?.drawImage(R.domElement, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
});
projectLinks($('links2'));
cornerLinks($('corner'));
// A town of your own is only on this computer, so there is no link to it.
if (!TOWNS[town].local) shareButton($('share'), () => spotLink(placeNow(), toLatLon(me.x, me.y), me.a, me.z));
if (county) {
  $('credit').textContent = Object.keys(index().shots ?? {}).length
    ? 'Aerials of towns: USGS. Heights: OpenStreetMap where known, else estimated. Hills: AWS Terrain Tiles. Trees, windows and wall colours are estimated.'
    : 'Heights: OpenStreetMap where known, else estimated. Hills: AWS Terrain Tiles. Trees, ground, roof, window and wall colours are estimated.';
  $('tagnote').hidden = true;
  const named = new Set<string>();
  const credit = () => {
    void homesSold().then((h) => {
      if (!h.source) return;
      if (!named.has(h.source)) $('credit').append(` Homes sold: ${h.source}.`);
      named.add(h.source);
      const later = () => {
        if (world.firstMs) void recheck(tiles, numbers);
        else setTimeout(later, 500);
      };
      later();
    });
  };
  if (on('sold')) credit();
  onSource('sold', (yes) => {
    if (yes) credit();
  });
  // Another county has sales, and house numbers, of its own.
  onEnter(() => {
    forgetSides();
    if (on('sold')) credit();
  });
} else if (town !== 'local') {
  $('credit').textContent =
    'Aerials: USGS. Building heights: OpenStreetMap. Trees, and condo and co-op sales from the last year: NYC Open Data; floors are read from unit numbers. Typical prices: Zillow Research, US Census. Tree sizes, windows and wall colours are estimated.';
  $('tagnote').hidden = true;
}
// Exact house numbers may be shown when their publisher is named, with the licence and that we changed them.
const thanked = new Set<string>(),
  exactFrom = (s: PointsSource) => {
    vouch(s.name);
    if (thanked.has(s.name)) return;
    thanked.add(s.name);
    const out = (href: string, textContent: string) =>
      Object.assign(document.createElement('a'), { href, textContent, target: '_blank', rel: 'noopener noreferrer' });
    $('credit').append(
      ' Exact house numbers: ',
      out(s.url, s.name),
      ' (',
      out(s.licence_url, s.licence),
      '), rounded to whole metres.',
    );
  };
searchBox(must($('go'), HTMLFormElement, 'go'), {
  streets: index().streets,
  extra,
  me,
  special,
  go: (p, home, from) => {
    const bad = arrive(p);
    if (bad || !home) return bad;
    aim(home, p, !!from);
    if (from) exactFrom(from);
    settle(me);
    return undefined;
  },
  metric: () => ui.units !== 'mph',
});
// Optional private start point: data/spawn.json = {"x":..,"y":..,"a":..} in metres and radians. Git ignores web/data.
const home = await spawn;
const asked = new URLSearchParams(location.search).has('spot'),
  shared = sharedSpot(location.search);
// A link to a saved home names its place in the list, see saved-home.ts.
const saved = location.hash.startsWith('#saved=') ? await import('./saved-home.ts').catch(() => null) : null,
  back = saved?.linked(location.hash);
let spot: Spot | null = shared ? [...toLocal(shared.lat, shared.lon), shared.a] : landing(location.search);
if (saved && back) spot = saved.standAt(back);
const onStreet = wishedStreet(location.search),
  looked = !shared && new URLSearchParams(location.search).get('home');
if (spot && looked) {
  const exact = county && new URLSearchParams(location.search).get('exact') === '1' ? county : null;
  aim(looked, spot, !!exact);
  // Whom to credit is in the county's own file, and the start does not wait for it.
  if (exact)
    void started
      .then(() => pointsOf(exact))
      .then((p) => {
        if (p) exactFrom(p.source);
        else vouch(null);
      });
}
const wish = !shared && county && nearSpot(location.search);
if (wish && wishing)
  spot = await wishing
    .then((f) =>
      closest(
        f.streets,
        toLocal(...wish),
        (p) => index().set.has(`${Math.floor(p[0] / S)}_${Math.floor(p[1] / S)}`),
        onStreet,
      ),
    )
    .catch(() => null);
if (spot || asked || saved) history.replaceState(null, '', location.pathname + (town === FIRST ? '' : '?town=' + town));
const { start } = index();
const landed = spot && !arrive(spot);
if (asked && !(shared && landed)) say('That link does not lead to a spot on this map.');
if (saved && landed && back) void homes3d().then((c) => saved.openSaved(back, arrive, c));
else if (saved) say('That home is not in your list any more.');
if (landed) {
  if (shared?.z) Object.assign(me, { z: shared.z, held: true });
} else if (home) Object.assign(me, { x: home.x, y: home.y, a: home.a ?? 0 });
else if (start) arrive(start);
else if (!jump('Mount Vernon Road')) jump(Object.keys(index().streets)[0]);
// Read before the address is tidied up, see testride.ts.
const test = testing ? (await import('./testride.ts')).testRide(me, world, say) : null;
if (test) {
  ride(RIDES.findIndex((r) => r.kind === 'bunny'));
  credits.open = false;
  setConfig({ graph: true, ...readout() });
}
let last = performance.now(),
  tick = 0,
  fr = 0,
  ft = last;
// Speed, height, distance and direction, in the units chosen in Customize.
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const bar = must($('bar').firstElementChild, HTMLElement, 'bar');
function gauges() {
  const mi = ui.units === 'mph',
    set = (id: string, v: string | number, u: string) => {
      $(id).textContent = String(v);
      $(id + 'u').textContent = u;
    },
    deg = ((((me.a * 180) / Math.PI) % 360) + 360) % 360;
  set('v', Math.round(Math.abs(me.v) * (mi ? 2.237 : 3.6)), (me.v < -0.3 ? 'reverse ' : '') + ui.units);
  set('alt', Math.round(me.z * (mi ? 3.281 : 1)), mi ? 'ft' : 'm');
  set('trip', (me.dist / (mi ? 1609 : 1000)).toFixed(2), mi ? 'mi' : 'km');
  set('dir', POINTS[Math.round(deg / 45) % 8], `${Math.round(deg) % 360}\u00b0`);
  bar.style.transform = `scaleX(${Math.min(1, Math.abs(me.v) / topSpeed())})`;
}
// Typical prices: the zip's from Zillow, the immediate area's from the Census.
function cost(z: string) {
  const show = prices && ui.prices && on('prices');
  $('cost').hidden = !show;
  if (!prices || !show) return;
  const zips: Record<string, ZipPrice | undefined> = prices.zips,
    q = zips[z] ?? {},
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
const bring = async () => {
    const d = await objects();
    thinging = false;
    if (!d) return;
    const made = await import('./street-objects.ts').catch(() => null);
    if (!made) return;
    told = made;
    if (furnish) {
      furnish.show(d);
      return;
    }
    furnish = made.streetObjects(scene, d);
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
  },
  things = (wait = LATER) => {
    if (!on('objects') || furnish || thinging) return;
    if (world.firstMs) {
      thinging = true;
      setTimeout(() => void bring(), wait);
    } else setTimeout(things, 500);
  };
things();
onSource('objects', (yes) => {
  if (yes) things(0);
  else furnish?.clear();
});
// A county next door has things of its own.
onJoin(() => {
  if (on('objects') && !thinging) void bring();
});
// What we estimate close by, see garden.ts. It comes as late, and not at all while both are off.
let plant: ReturnType<typeof garden> | null = null,
  sowing = false;
const estimated = () => on('plants') || on('surfaces'),
  sow = async () => {
    const m = await import('./garden.ts').catch(() => null);
    sowing = false;
    if (m) plant = m.garden(scene, tiles, objects, { sedan, suv, PAINT });
  },
  planting = (wait = LATER) => {
    if (!estimated() || plant || sowing) return;
    if (world.firstMs) {
      sowing = true;
      setTimeout(() => void sow(), wait);
    } else setTimeout(planting, 500);
  };
planting();
for (const id of ['plants', 'surfaces'])
  onSource(id, (yes) => {
    if (yes) planting(0);
  });
onConfig(() => (rich.value = on('surfaces') ? 1 : 0));
// The land where the map has no square, see horizon.ts. Fetched once such a place is in view.
let beyond: ReturnType<typeof horizon> | null = null,
  looking = false;
function lookFar() {
  if (looking || !world.firstMs || !ends(me)) return;
  looking = true;
  import('./beyond.ts')
    .then((m) => (beyond = m.horizon(scene, tiles)))
    .catch((e: unknown) => {
      console.warn('The land ends where the map does', e);
      setTimeout(() => (looking = false), 5000);
    });
}
// Where counties, cities and zip codes end, see border-lines.ts. Fetched once a switch for one of them is on.
let borders: ReturnType<typeof borderLines> | null = null,
  marking = false;
const mark = () => {
  if (marking || !world.firstMs || performance.now() < world.firstMs + LATER || !LINES.some(on)) return;
  marking = true;
  import('./border-lines.ts')
    .then((m) => (borders = m.borderLines(scene, cam, tiles, say)))
    .catch((e: unknown) => {
      console.warn('No lines for now', e);
      setTimeout(() => (marking = false), 5000);
    });
};
let drawMap = () => {};
const turnCompass = compass(must($('compass').firstElementChild, HTMLCanvasElement, 'compass'));
// Frames a second, worked out once a second.
function count(now: number) {
  fr++;
  if (now - ft <= 1000) return;
  fps = Math.round((fr * 1000) / (now - ft));
  fr = 0;
  ft = now;
}
// What only needs doing a few times a second: squares to load, labels and pins, and the readout.
function lookAround() {
  stream(me);
  border(me);
  lookFar();
  mark();
  settle(me);
  timed('traffic for new streets', () => {
    cars.sync();
  });
  walkers.sync(me);
  showListings(me, ui.listings);
  places.pick(me, ui, prices3d.pick(me, ui), isListed);
  showQuality(ui.photos);
  $('ql').textContent = levelAt(me.x, me.y)?.name || 'Loading';
  $('st').textContent = where(me) || 'Unnamed road or path';
  const [la, lo] = toLatLon(me.x, me.y),
    z = zipAt(me.x, me.y);
  showLinks($('links'), z);
  cost(z);
  $('ll').textContent = `${la.toFixed(5)}, ${lo.toFixed(5)}${z ? `  zip ${z}` : ''}`;
  gauges();
  $('net').textContent = `${(net.bytes / 1e6).toFixed(2)} MB  ${latency() ?? 0} ms  ${fps} fps`;
}
// What came after the start, as far as it is here. Each has a frame of its own.
function extras() {
  const dress = furnish,
    sown = plant,
    under = pointed;
  if (dress && on('objects') && tick % 15 === 7)
    timed('things on the street', () => {
      dress(me);
    });
  if (sown && tick % 15 === 11)
    timed('hedges, trees and parked cars', () => {
      sown(me);
    });
  if (under)
    timed('the home under the mouse', () => {
      under.frame();
    });
}
function frame(now: number) {
  const gap = now - last,
    dt = Math.min(0.05, gap / 1000);
  last = now;
  begin(now, net.files);
  const from = performance.now();
  test?.(dt, gap);
  step(dt, cam);
  if (ui.traffic) cars.step(dt, me);
  walkers.step(dt, me, +time.value, ui.pedestrians);
  sea(scene, tiles, me, now);
  beyond?.(me);
  places.move();
  prices3d.move();
  opened?.move();
  borders?.frame(me);
  light.follow(me);
  openGates(me);
  timed('detail on nearby houses', () => {
    refine(tiles, me);
  });
  count(now);
  turnCompass(me.a);
  if (tick % 8 === 0) drawMap();
  if (ui.graph && tick % 6 === 3) drawPace();
  if (tick++ % 15 === 0 || !world.firstMs) lookAround();
  if (ui.graph) chip?.start(frames.at);
  extras();
  timed('drawing', () => {
    R.render(scene, cam);
  });
  chip?.stop();
  end(from);
  requestAnimationFrame(frame);
}
// For measuring: ride.stats()
try {
  sessionStorage.removeItem('city-ride-retry');
} catch {
  // storage may be switched off
}
window.ride = {
  borders: () => borders?.count(),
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
  // What is at a spot: a square that stands, the plain land beyond, or nothing.
  ground: (x: number, y: number) => {
    if (tiles.get(`${Math.floor(x / S)}_${Math.floor(y / S)}`)?.g) return 'square';
    return beyond?.at(x, y) ? 'plain' : null;
  },
};
requestAnimationFrame(frame);
let listing = false;
const moreLayers = () => {
  void loadLayers().then((l) => {
    if (l.length && !listing) {
      listing = true;
      onConfig(layerSwitches($('layers')));
    }
  });
};
if (on('layers')) moreLayers();
else $('layers').hidden = true;
onSource('layers', (yes) => {
  if (yes) moreLayers();
  else $('layers').hidden = true;
});
void loadPrices()
  .then(() => minimap($('map'), saleMarkers(), () => borders?.map))
  .then((f) => (drawMap = f)) // after the first frame, so it never delays the start
  .then(() => {
    if (localStorage.getItem('cityhop-homes'))
      return import('./saved-home.ts').then((m) => {
        m.showSaved();
      });
    return undefined;
  })
  .catch(() => {}); // storage may be switched off
