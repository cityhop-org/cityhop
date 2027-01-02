// What nobody needs for the first picture, as one file that comes right after it: cars and people on the street, names and prices over
// places, the land where no square is yet, the flats that sold, the search box, the small map and the compass. main.ts runs without it until then.
// tests/js/start.test.mjs fails when something of this gets back into the start.
import type * as T from '../vendor/three.module.min.js';
import type { borderLines } from './border-lines.ts';
import type { Crossed } from './both-sides.ts';
import type { sidesPanel } from './sides-panel.ts';
import type { homeCard } from './home-card.ts';
import type { PointsSource, ZipPrice } from './formats.ts';
import type { fountains } from './fountains.ts';
import type { gateways } from './gates.ts';
import type { landmarks } from './landmarks.ts';
import type { riskLayer } from './risk-layer.ts';
import type { Found } from './search.ts';
import type { Shown, sky } from './sky.ts';
import type { there } from './there.ts';
import type { Spot, Vec3 } from './types.ts';
import { $, must } from './page.ts';
import { ui, onConfig } from './config.ts';
import { now, onEnter, onJoin } from './county.ts';
import { gates, scans } from './files.ts';
import { LINES, SHADES, on, onSource } from './sources.ts';
import { index, tiles, world } from './world.ts';
import { bike, gait, kind, me, topMph } from './rider.ts';
import { timed } from './frames.ts';
import { toLocal, zipAt } from './geo.ts';
import { areaAt, dollars, loadPrices, prices } from './prices.ts';
import { aim, settle } from './target.ts';
import { compass } from './compass.ts';
import { appear } from './appear.ts';
import { lamps } from './flat-mesh.ts';
import { lightWith } from './sold.ts';
import { flight, BUNNY, WALLS } from './flight.ts';
import { graphics } from './graphics.ts';
import { LANDMARKS } from './landmark-list.ts';
import { frameStrip, chipClock } from './framestrip.ts';
import { horizon } from './horizon.ts';
import { layerSwitches, loadLayers } from './layers.ts';
import { showLinks } from './links.ts';
import { isListed, loadListings, pins, saleMarkers, showListings } from './listings.ts';
import { markers } from './markers.ts';
import { minimap } from './minimap.ts';
import { buildingParts } from './parts.ts';
import { activity, pedestrians } from './pedestrians.ts';
import { cornerLinks, projectLinks } from './project.ts';
import { levelAt, showQuality, LEVELS } from './quality.ts';
import { searchBox } from './searchbox.ts';
import { roofTrees } from './roof-trees.ts';
import { say } from './share.ts';
import type { overHomes } from './over-homes.ts';
import { lensNeeded } from './over-need.ts';
import { soundSwitch } from './sound-switch.ts';
import { switches } from './switches.ts';
import { tips } from './tips.ts';
import { traffic } from './traffic.ts';
import { darkness } from './traffic-model.ts';
// What main.ts hands over.
export interface Hands {
  scene: T.Scene;
  cam: T.PerspectiveCamera;
  R: T.WebGLRenderer;
  light: ReturnType<typeof sky>;
  shown: () => Shown;
  show: (s: Shown) => void;
  card: () => Promise<ReturnType<typeof homeCard>>;
  arrive: (spot: Spot) => string | undefined; // what went wrong, if anything
  exactFrom: (source: PointsSource) => void;
}
// A zip code or "lat, lon" typed into the search box becomes a row of its own.
const special =
  (arrive: Hands['arrive']) =>
  (q: string): Found[] => {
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
    const inside = () => Object.values(index().streets).filter((s) => zipAt(s[0], s[1]) === q);
    return [
      {
        name: q,
        title: q,
        sub: 'Zip code',
        kind: 'area',
        here: Object.hasOwn(index().zips, q) && inside().length > 0,
        go() {
          const p = inside();
          if (!p.length) return 'That zip code is outside this town';
          const m = [p.reduce((t, s) => t + s[0], 0) / p.length, p.reduce((t, s) => t + s[1], 0) / p.length],
            far = (s: Spot) => Math.hypot(s[0] - m[0], s[1] - m[1]);
          return arrive(p.sort((a, b) => far(a) - far(b))[0]);
        },
      },
    ];
  };
// Typical prices: the zip's from Zillow, the immediate area's from the Census.
// known: whether we have looked. Until then its row stays, so that nothing on the screen jumps.
function cost(z: string, known: boolean) {
  const wanted = ui.prices && on('prices'),
    show = prices && wanted;
  $('cost').hidden = !show && (known || !wanted);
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
// Where counties, cities and zip codes end, see border-lines.ts. Fetched once a switch for one of them is on, and some seconds after the start:
// the squares around the rider need the connection more.
function lines(scene: T.Scene, cam: T.PerspectiveCamera) {
  const LATER = 3000;
  let here: ReturnType<typeof borderLines> | null = null,
    compare: Promise<ReturnType<typeof sidesPanel>> | null = null,
    asked = false;
  // What is known about both sides of a line, see sides-panel.ts. Fetched with the first click on one.
  const open = (c: Crossed) => {
    (compare ??= import('./sides-panel.ts').then((m) => m.sidesPanel()))
      .then((p) => p.show(c))
      .catch((e: unknown) => {
        compare = null;
        console.error(e);
        say('That did not open. Reload the page and try again.');
      });
  };
  return {
    get: () => here,
    look() {
      if (asked || performance.now() < world.firstMs + LATER || !LINES.some(on)) return;
      asked = true;
      import('./border-lines.ts')
        .then((m) => (here = m.borderLines(scene, cam, tiles, say, open)))
        .catch((e: unknown) => {
          console.warn('No lines for now', e);
          setTimeout(() => (asked = false), 5000);
        });
    },
  };
}
// Flood zones and wildfire, see risk-layer.ts. As with the lines, fetched once a switch for one of them is on.
function shades(scene: T.Scene) {
  const LATER = 3000;
  let here: ReturnType<typeof riskLayer> | null = null,
    asked = false;
  return {
    get: () => here,
    look() {
      if (asked || performance.now() < world.firstMs + LATER || !SHADES.some(on)) return;
      asked = true;
      import('./risk-layer.ts')
        .then((m) => (here = m.riskLayer(scene, tiles)))
        .catch((e: unknown) => {
          console.warn('No flood zones or wildfire for now', e);
          setTimeout(() => (asked = false), 5000);
        });
    },
  };
}
function layerList() {
  let listing = false;
  const more = () => {
    void loadLayers().then((l) => {
      if (l.length && !listing) {
        listing = true;
        onConfig(layerSwitches($('layers')));
      }
    });
  };
  if (on('layers')) more();
  else $('layers').hidden = true;
  onSource('layers', (yes) => {
    if (yes) more();
    else $('layers').hidden = true;
  });
}
function legend() {
  LEVELS.forEach((l) => {
    const d = document.createElement('div'),
      i = document.createElement('i');
    i.style.background = l.color;
    d.append(i, l.name);
    $('dk').append(d);
  });
}
// What someone did with it while it was still on its way is done now.
function search({ arrive, exactFrom }: Hands) {
  const form = must($('go'), HTMLFormElement, 'go'),
    sent = form.dataset.sent;
  searchBox(form, {
    streets: index().streets,
    extra: {},
    me,
    special: special(arrive),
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
  const q = $('q');
  if (document.activeElement === q) q.dispatchEvent(new Event('focus'));
  if (sent) form.requestSubmit();
}
// Gates, see gates.ts. Most places have a few of them, New York has none, and there the code is never fetched.
function gated(scene: T.Scene) {
  const all: { now: ReturnType<typeof gateways> | null } = { now: null },
    make = (m: { gateways: typeof gateways }) => {
      if (all.now) return; // asked twice at once
      all.now = m.gateways(scene);
      $('credit').append(' Gates: OpenStreetMap. What they look like is mostly a guess.');
    },
    bring = async () => {
      const d = await gates();
      if (d && !all.now) make(await import('./gates.ts'));
      all.now?.show(d);
    },
    again = () => {
      bring().catch((e: unknown) => {
        console.warn('The gates did not come', e);
      });
    };
  again();
  onSource('gates', again);
  onJoin(again);
  return all;
}
// Fountains, see fountains.ts. They are part of the water, and most places have none nearby: then the code is never fetched.
function jets(scene: T.Scene) {
  let here: ReturnType<typeof fountains> | null = null,
    asked = false;
  return {
    get: () => here,
    look() {
      here?.look(me, on('water'));
      if (asked || ![...tiles.values()].some((t) => t.jets?.length && t.g)) return;
      asked = true;
      import('./fountains.ts')
        .then((m) => (here = m.fountains(scene)))
        .catch((e: unknown) => {
          console.warn('No fountains for now', e);
          setTimeout(() => (asked = false), 5000);
        });
    },
  };
}
// Landmarks made by hand, see landmarks.ts. Their list is small and comes along here, what draws them only near one.
function famous(parts: ReturnType<typeof buildingParts>) {
  const LATER = 1200,
    NEAR = 4000; // metres, farther than anyone sees
  let here: ReturnType<typeof landmarks> | null = null,
    busy = false;
  const ask = async () => {
    const near = LANDMARKS.some((l) => {
      const [x, y] = toLocal(...l.at);
      return Math.hypot(x - me.x, y - me.y) < NEAR;
    });
    if (near) here = (await import('./landmarks.ts')).landmarks(parts);
  };
  return {
    step(dt: number) {
      here?.step(dt);
    },
    look() {
      if (here || busy || !on('landmarks') || performance.now() < world.firstMs + LATER) return;
      busy = true;
      ask().then(
        () => (busy = false),
        (e: unknown) => {
          console.warn('No landmarks for now', e);
          setTimeout(() => (busy = false), 5000);
        },
      );
    },
  };
}
// What shows over homes other than what they sold for, see over-homes.ts. Fetched with the first choice that needs it.
function over() {
  const all: { now: ReturnType<typeof overHomes> | null } = { now: null };
  let asked = false;
  return {
    all,
    look() {
      all.now?.look(me);
      if (asked || !lensNeeded()) return;
      asked = true;
      import('./over-homes.ts')
        .then((m) => (all.now = m.overHomes()))
        .catch((e: unknown) => {
          console.warn('What shows over homes did not come', e);
          setTimeout(() => (asked = false), 5000);
        });
    },
  };
}
// What the trees of a laser scan are, where there are any.
function scanCredit() {
  let told = false;
  const look = () =>
    void scans(now.county ?? '').then((d) => {
      if (!d || told) return;
      told = true;
      $('credit').append(
        ` Real trees: ${d.source} laser scan of ${d.flown}, in a test area. Their place, height and width are measured, their kind is a guess.`,
      );
    });
  look();
  onSource('scan', look);
  onEnter(look);
}
export function second(hands: Hands) {
  let level = ''; // how much traffic there is, in words
  const { scene, cam, R, light, card, shown } = hands,
    before = scene.children.length,
    cars = traffic(scene, tiles),
    parts = scene.children.slice(before),
    walkers = pedestrians(scene, tiles),
    places = markers($('marks'), tiles, cam),
    prices3d = pins($('marks'), cam, (P, spot, flat) =>
      card().then((c) => (P ? c.openOutline(P, flat) : c.openAt(...spot))),
    ),
    turnCompass = compass(must($('compass').firstElementChild, HTMLCanvasElement, 'compass')),
    chip = chipClock(R.getContext()),
    drawPace = frameStrip($('pace'), !!chip),
    borders = lines(scene, cam),
    risks = shades(scene),
    doors = gated(scene),
    domes = buildingParts(),
    picture = graphics({ scene, cam, R, light, own: bike }),
    marks = famous(domes),
    spouts = jets(scene),
    land = horizon(scene, tiles),
    lens = over(),
    rising = appear(),
    clock = (h: number, sun: number) => {
      level = cars.setHour(h, sun);
    };
  // The real time and weather there. Without them it stays one in the afternoon.
  let real: ReturnType<typeof there> | null = null;
  void import('./there.ts').then((m) => (real = m.there(hands))).catch(() => {});
  // Counts this page as one more person here, without knowing who. Nothing waits for it, and the squares around the rider go first.
  setTimeout(() => {
    import('./here.ts')
      .then((m) => {
        m.countMe();
      })
      .catch(() => {});
  }, 8000);
  let drawMap = () => {},
    homes = 0,
    priced = false;
  flight($('flight'));
  flight($('float'), BUNNY);
  flight($('solid'), WALLS);
  const pull = switches(hands.arrive),
    parked: typeof cars.sim.cars = [],
    sound = soundSwitch({
      me,
      tiles,
      kind,
      gait,
      mph: topMph,
      cars: () => (ui.traffic ? cars.sim.cars : parked),
      shown,
      dark: () => darkness(shown().sun),
      people: () => (ui.pedestrians ? activity(shown().hour) : 0),
      city: () => !!index().city,
    });
  tips();
  legend();
  projectLinks($('links2'));
  cornerLinks($('corner'));
  roofTrees();
  clock(shown().hour, shown().sun);
  lightWith(lamps);
  const forSale = () => {
    $('homes').hidden = !ui.links && (!homes || !ui.listings);
    $('key').hidden = !homes || !ui.listings;
  };
  onConfig((u) => {
    forSale();
    $('pace').hidden = !u.graph;
    parts.forEach((o) => (o.visible = u.traffic));
    if (u.traffic) clock(shown().hour, shown().sun);
  });
  search(hands);
  layerList();
  scanCredit();
  const listed = loadListings(scene).then(
    (n) => {
      homes = n;
      forSale();
    },
    (e: unknown) => {
      console.error(e);
    },
  );
  void Promise.all([loadPrices(), listed])
    .then(() => {
      priced = true;
      return minimap($('map'), saleMarkers(), () => borders.get()?.map);
    })
    .then((f) => (drawMap = f))
    .then(() => {
      if (localStorage.getItem('cityhop-homes'))
        return import('./saved-home.ts').then((m) => {
          m.showSaved();
        });
      return undefined;
    })
    .catch(() => {}); // storage may be switched off
  return {
    gravity: pull.gravity,
    walls: pull.walls,
    sound: sound.toggle,
    heard: sound.state, // for the tests
    ridden: pull.draw,
    cars: cars.sim,
    chip,
    picture,
    clock,
    there: () => real,
    borders: () => borders.get()?.count(), // for the tests
    risks: () => risks.get()?.count(),
    parts: () => domes,
    tap: (ray: { from: Vec3; way: Vec3 }) => borders.get()?.tap(ray, me),
    gates: () => doors.now?.all ?? [],
    fountains: () => spouts.get()?.count() ?? 0, // for the tests
    traffic: () => (ui.traffic ? level : ''),
    // Each frame, before the picture.
    step(dt: number) {
      if (ui.traffic) cars.step(dt, me);
      domes.step(dt);
      marks.step(dt);
      spouts.get()?.step(dt);
      timed('land still to come', () => {
        land(me);
      });
      rising(dt);
      walkers.step(dt, me, shown().hour, ui.pedestrians);
      doors.now?.step(dt, me, ui.traffic ? cars.sim.cars : []);
      sound.step(dt);
    },
    // And what lies over the picture. tick: which frame it is.
    over(tick: number) {
      places.move();
      prices3d.move();
      borders.get()?.frame(me);
      risks.get()?.frame(me, scene.fog);
      turnCompass(me.a);
      if (tick % 8 === 0) drawMap();
      if (ui.graph && tick % 6 === 3) drawPace();
    },
    // A few times a second. zip: of the rider.
    look(zip: string) {
      borders.look();
      risks.look();
      marks.look();
      spouts.look();
      timed('traffic for new streets', () => {
        cars.sync();
      });
      walkers.sync(me);
      pull.look();
      doors.now?.look(me);
      showListings(me, ui.listings);
      lens.look();
      places.pick(me, ui, prices3d.pick(me, ui, lens.all.now?.near(me)), isListed);
      showQuality(ui.photos);
      $('ql').textContent = levelAt(me.x, me.y)?.name || 'Loading';
      showLinks($('links'), zip);
      cost(zip, priced);
    },
  };
}
