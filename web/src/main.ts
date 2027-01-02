// Wires the parts together and runs the frame loop.
import type { about } from './about.ts';
import type { Config } from './config.ts';
import type { coverage } from './coverage.ts';
import type { debugPanel } from './debug-panel.ts';
import type { filterPanel } from './filterpanel.ts';
import type { PointsSource } from './formats.ts';
import type { homeCard } from './home-card.ts';
import type { hover } from './hover.ts';
import type { garden } from './garden.ts';
import type { savedPanel } from './saved-panel.ts';
import type { horizon } from './horizon.ts';
import type { second } from './second.ts';
import type { layerPanel } from './sourcepanel.ts';
import type { weather } from './weather.ts';
import type { weatherPanel } from './weatherpanel.ts';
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
import { toLatLon, toLocal, zipAt } from './geo.ts';
import { S } from './tile-mesh.ts';
import { landing, nearSpot, closest, wishedStreet } from './cities.ts';
import { sharedSpot, spotLink, shareButton, say } from './share.ts';
import { begin, end, timed, health, frames } from './frames.ts';
import { arriveIn, hopTo, notReady } from './hop.ts';
import { refine } from './buildings/detail.ts';
import { on, onSource, quick } from './sources.ts';
import { rich } from './materials.ts';
import { ui, setConfig, loadConfig, onConfig, FALLBACK } from './config.ts';
import { active } from './filter.ts';
import { sea } from './water.ts';
import { loadPrices } from './prices.ts';
import { sky } from './sky.ts';
import type { Shown } from './sky.ts';
import { showSky } from './skybutton.ts';
import { recheck, forget as forgetSides } from './sold-homes.ts';
import { aim, settle, vouch } from './target.ts';
import { sedan, suv, PAINT } from './cars.ts';
import { $, must } from './page.ts';
// Lights, poles and signs on the street, once they are there. See street-objects.ts.
let furnish: ReturnType<typeof streetObjects> | null = null,
  told: { wordFor: typeof wordFor; photosAt: typeof photosAt } | null = null;
const credits = must($('by'), HTMLDetailsElement, 'by'),
  R = new T.WebGLRenderer({ antialias: true }),
  scene = new T.Scene(),
  cam = new T.PerspectiveCamera(62, 1, 0.3, 2500);
// The debug panel, see debug-panel.ts. While its X-ray view is on, a tap asks where a thing comes from.
let inside: Promise<ReturnType<typeof debugPanel>> | null = null,
  looker: ReturnType<typeof debugPanel> | null = null;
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
    if (looker?.tap(ray)) return;
    const thing = furnish?.hit(ray);
    if (thing && told) {
      say(
        `${told.wordFor(thing.type)}. Mapillary found it in street photos that people took here. It can be a few meters off.`,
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
// What comes right after the first picture, see second.ts.
let rest: ReturnType<typeof second> | null = null;
const light = sky(scene);
// Wet streets, snow and what falls, see weather.ts. Fetched and made ready when the
// panel opens, so that the first choice does not stop the ride, or after the first picture for someone who left in the rain.
let falls: ReturnType<typeof weather> | null = null,
  clouding = false;
function bringWeather() {
  if (falls || clouding) return;
  clouding = true;
  void started
    .then(() => import('./weather.ts'))
    .then((m) => (falls = m.weather(scene, cam, R, light.air, bike)))
    .then((w) => w.prepare())
    .catch((e: unknown) => {
      clouding = false;
      console.warn('The weather did not come', e);
    });
}
let seeThrough = false; // the X-ray view shows its colours without haze, clouds and rain in front of them
// What is on now.
let shown: Shown = { hour: 13, sun: 13, weather: 'clear' };
function show(s: Shown) {
  shown = s;
  light.setTime(s.sun);
  const w = seeThrough ? 'clear' : s.weather;
  light.setWeather(w, !world.firstMs);
  rest?.clock(s.hour, s.sun);
  showSky($('sky'), s.hour, s.weather, s.sun);
  if (w !== 'clear') bringWeather();
}
show(shown);
const plain = (on: boolean) => {
  seeThrough = on;
  show(shown);
};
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
  rest?.ridden();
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
// A short hint shows at first, then gets out of the way. The credits are closed from the start: opened they are long, and closing them would
// move the map. The name of OpenStreetMap always shows.
setTimeout(() => {
  $('help').classList.add('gone');
}, 9000);
// Everything the start needs is asked for at once. Each of these used to wait for the one before it.
const isSpawn = fields({ x: isNumber, y: isNumber, a: maybe(isNumber) });
const soon = <V>(p: Promise<V>) => {
    p.catch(() => {});
    return p;
  },
  opening = soon(open(scene)),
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
$('live').onclick = () => {
  $('live').blur();
  void import('./numbers.ts').then((m) => m.numbers()).catch(late);
};
// The filter panel, see filter.ts and filterpanel.ts. Its button says how many filters are on.
let filters: Promise<ReturnType<typeof filterPanel>> | null = null,
  layered: ReturnType<typeof layerPanel> | null = null;
let skies: Promise<ReturnType<typeof weatherPanel>> | null = null;
// Only one panel is open at a time.
function closeOthers(but: Promise<unknown> | null) {
  for (const other of [layered, filters, skies, inside])
    if (other !== but)
      void other?.then((o) => {
        o.toggle(false);
      });
}
$('filt').onclick = () => {
  void (filters ??= import('./filterpanel.ts').then((m) => m.filterPanel($('filt'))))
    .then((p) => {
      closeOthers(filters);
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
      closeOthers(layered);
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
      closeOthers(saves);
      opened?.close();
      p.toggle();
    })
    .catch((e: unknown) => {
      saves = null;
      late(e);
    });
};
$('dbg').onclick = () => {
  void (inside ??= import('./debug-panel.ts').then(
    (m) => (looker = m.debugPanel($('dbg'), { scene, me, stats, plain })),
  ))
    .then((p) => {
      closeOthers(inside);
      putAway();
      p.toggle();
    })
    .catch((e: unknown) => {
      inside = null;
      late(e);
    });
};
// Time and weather, see weatherpanel.ts.
$('sky').onclick = () => {
  void (skies ??= import('./weatherpanel.ts').then((m) =>
    m.weatherPanel($('sky'), {
      shown: () => shown,
      show,
      traffic: () => rest?.traffic() ?? '',
      there: () => rest?.there(),
    }),
  ))
    .then((p) => {
      closeOthers(skies);
      putAway();
      p.toggle();
      bringWeather();
    })
    .catch((e: unknown) => {
      skies = null;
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
await loadConfig();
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
  t() {
    $('sky').click();
  },
  p() {
    say(quick() ? 'Street details on' : 'Street details off');
  },
  h() {
    document.body.classList.toggle('bare');
  },
  f() {
    rest?.gravity();
  },
  r() {
    rest?.walls();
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
  if (!u.real) show({ hour: u.hour, sun: u.hour, weather: u.weather });
  $('map').classList.toggle('big', u.bigMap);
  document.documentElement.dataset.theme = u.theme;
  document.documentElement.dataset.hud = u.hud;
  $('photo').hidden = !u.photos;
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
  document.documentElement.style.setProperty('--k', String(u.scale));
});
const testing = new URLSearchParams(location.search).has('test');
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
// A town of your own is only on this computer, so there is no link to it.
if (!TOWNS[town].local) shareButton($('share'), () => spotLink(placeNow(), toLatLon(me.x, me.y), me.a, me.z));
if (county) {
  $('credit').textContent = Object.keys(index().shots ?? {}).length
    ? 'Aerials of towns: USGS. Heights: OpenStreetMap where known, else estimated. Hills: AWS Terrain Tiles. Trees, windows and wall colors are estimated.'
    : 'Heights: OpenStreetMap where known, else estimated. Hills: AWS Terrain Tiles. Trees, ground, roof, window and wall colors are estimated.';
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
    'Aerials: USGS. Building heights: OpenStreetMap. Trees, and condo and co-op sales from the last year: NYC Open Data; floors are read from unit numbers. Typical prices: Zillow Research, US Census. Tree sizes, windows and wall colors are estimated.';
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
      '), rounded to whole meters.',
    );
  };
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
// The search box can be used before it is here: then it is done once it is, see second.ts.
$('go').onsubmit = (e) => {
  e.preventDefault();
  $('go').dataset.sent = 'yes';
};
let custom: Promise<() => void> | null = null;
$('cust').onclick = () => {
  $('cust').blur();
  void (custom ??= import('./settings.ts').then((m) => m.settings()))
    .then((open) => {
      open();
    })
    .catch((e: unknown) => {
      custom = null;
      late(e);
    });
};
// Asked for when the first picture stands. Without it the ride still goes on, so it is tried a few times.
const follow = (tries = 3): Promise<void> =>
  import('./second.ts')
    .then((m) => {
      rest = m.second({ scene, cam, gl: R.getContext(), shown: () => shown, show, card: homes3d, arrive, exactFrom });
    })
    .catch(async (e: unknown) => {
      if (tries < 2) {
        late(e);
        return;
      }
      console.warn('The rest of the page did not come, trying again', e);
      await new Promise((ok) => setTimeout(ok, 2000));
      await follow(tries - 1);
    });
void started.then(() => follow());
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
  settle(me);
  $('st').textContent = where(me) || 'Unnamed road or path';
  const [la, lo] = toLatLon(me.x, me.y),
    z = zipAt(me.x, me.y);
  rest?.look(z);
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
  rest?.step(dt);
  sea(scene, tiles, me, now);
  beyond?.(me);
  rest?.over(tick);
  opened?.move();
  light.follow(me, dt);
  falls?.move(dt);
  openGates(me);
  timed('detail on nearby houses', () => {
    refine(tiles, me);
  });
  count(now);
  if (tick++ % 15 === 0 || !world.firstMs) lookAround();
  if (ui.graph) rest?.chip?.start(frames.at);
  extras();
  timed('drawing', () => {
    R.render(scene, cam);
  });
  rest?.chip?.stop();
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
  borders: () => rest?.borders(),
  get planted() {
    return !!plant;
  },
  homes: homes3d,
  readied: () => !!falls?.ready(),
  pointed: () => pointed?.on()?.id || null,
  sight,
  me,
  keys,
  tiles,
  jump,
  stats,
  health,
  frames,
  // The cars of traffic.ts, once they are there.
  get cars() {
    return rest?.cars;
  },
  get parts() {
    return rest?.parts() ?? null;
  },
  // Those of gates.ts near the rider.
  get gates() {
    return rest?.gates() ?? [];
  },
  // What is at a spot: a square that stands, the plain land beyond, or nothing.
  ground: (x: number, y: number) => {
    if (tiles.get(`${Math.floor(x / S)}_${Math.floor(y / S)}`)?.g) return 'square';
    return beyond?.at(x, y) ? 'plain' : null;
  },
};
requestAnimationFrame(frame);
