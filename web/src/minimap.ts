// The small map: near you, the town you are in, or the county, with prices, homes sold or places laid over it. North is up.
// Click a spot to go there.
import type { Border, MapFile, SaleRecord } from './formats.ts';
import type { Point, Tile } from './types.ts';
import type { Box } from './map-labels.ts';
import type { Over } from './config.ts';
import type { Paint, borderMap } from './border-map.ts';
import { ui, setConfig, onConfig, OVER } from './config.ts';
import { homes, schools, smallMap } from './files.ts';
import { counties, countyAt, now, onEnter, unpack } from './county.ts';
import { world, tiles } from './world.ts';
import { TYPES, typeOf, isSchool } from './place-types.ts';
import { S } from './tile-mesh.ts';
import { me } from './rider.ts';
import { prices, loadPrices, dollars } from './prices.ts';
import { on as source, onSource } from './sources.ts';
import { mapLabels } from './map-labels.ts';
import type * as SchoolDots from './map-schools.ts';
import { AGES, passes, colourOf, record, records, version } from './filter.ts';
// Colours for home values, low to high.
const HUES = ['#2b4a6b', '#2f7f8f', '#4fae7b', '#c9b84a', '#e07b39'];
const VIEWS = ['Near', 'City', 'County'],
  SOLD = AGES[0][1],
  NAMES: Record<Over, string> = {
    prices: 'Prices',
    sold: 'Sold',
    food: 'Food',
    coffee: 'Coffee',
    shop: 'Shops',
    civic: 'Schools',
  },
  CLOSE: readonly string[] = ['food', 'coffee', 'shop', 'civic'],
  KINDS: Record<string, readonly string[] | undefined> = TYPES,
  tone = (k: string) => (k === 'sold' ? SOLD : KINDS[k]?.[1]) || HUES[2];
// Whether a point lies in a town's outline: inside an odd number of its rings, so holes work.
export function within(rings: Point[][], x: number, y: number) {
  let hit = false;
  for (const P of rings)
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [a, b] = P[i],
        [c, d] = P[j];
      if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit;
    }
  return hit;
}
// The smallest town around a point, since some lie inside others. Undefined out in the country.
export const townAt = <Q extends { l: Point[][]; b: Box }>(towns: Q[], x: number, y: number): Q | undefined =>
  towns
    .filter((q) => x >= q.b[0] && x <= q.b[2] && y >= q.b[1] && y <= q.b[3] && within(q.l, x, y))
    .sort((a, b) => (a.b[2] - a.b[0]) * (a.b[3] - a.b[1]) - (b.b[2] - b.b[0]) * (b.b[3] - b.b[1]))[0];
export function saleLabels(
  g: CanvasRenderingContext2D,
  points: [x: number, y: number, text?: string][],
  w: number,
  h: number,
  X: number,
  Y: number,
) {
  const used: Box[] = [
    [X - 7, Y - 7, X + 7, Y + 7],
    [0, h - 24, 90, h],
    ...points.map(([x, y]): Box => [x - 5, y - 5, x + 5, y + 5]),
  ];
  g.font = 'bold 10px monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const [x, y, text] of points) {
    if (!text) continue;
    const a = Math.ceil(g.measureText(text).width / 2) + 3;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, -1],
      [0, 1],
      [1, -1],
      [-1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      const u = Math.round(x + dx * (a + 7)),
        t = Math.round(y + dy * 13);
      if (
        u - a < 1 ||
        u + a > w - 1 ||
        t < 8 ||
        t > h - 8 ||
        used.some(([l, b, r, d]) => u + a + 1 > l && u - a - 1 < r && t + 8 > b && t - 8 < d)
      )
        continue;
      used.push([u - a, t - 7, u + a, t + 7]);
      g.fillStyle = '#102d57';
      g.fillRect(u - a, t - 7, 2 * a, 14);
      g.fillStyle = '#fff';
      g.fillText(text, u, t + 0.5);
      break;
    }
  }
}
type Scale = [below: number, colour: string][];
// Five steps with about as many neighbourhoods in each, so a cheap town and a dear city both show their differences.
export function scaleOf(values: number[]): Scale {
  const s = [...values].sort((a, b) => a - b),
    cuts: number[] = [];
  for (let i = 1; i < 5 && s.length; i++) {
    const c = Math.round(s[Math.min(s.length - 1, Math.floor((s.length * i) / 5))] / 5e4) * 5e4;
    if (c > (cuts.at(-1) ?? 0)) cuts.push(c);
  }
  return [...cuts, Infinity].map((top, i, all) => [
    top,
    HUES[all.length < 2 ? 2 : Math.round((i * 4) / (all.length - 1))],
  ]);
}
export const shade = (v: number, scale: Scale) => (scale.find(([top]) => v < top) ?? scale[scale.length - 1])[1];
// Fit a box of metres into a w x h picture: returns scale and the metres at the middle.
interface View {
  k: number;
  x: number;
  y: number;
}
export function fit([x0, y0, x1, y1]: Box, w: number, h: number, pad = 14): View {
  return { k: Math.min((w - 2 * pad) / (x1 - x0), (h - 2 * pad) / (y1 - y0)), x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
}
// The same box, made larger when a spot lies outside it. So whoever rides off the map stays on it.
export function holding(b: Box, x: number, y: number): Box {
  const room = 0.04 * Math.max(b[2] - b[0], b[3] - b[1]);
  if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) return b;
  return [Math.min(b[0], x - room), Math.min(b[1], y - room), Math.max(b[2], x + room), Math.max(b[3], y + room)];
}
// The City view of a county. Its streets are only known around the rider, so where there is no town, or one much larger than that, it shows
// that part instead of a small patch in an empty map.
const AROUND = 2600, // metres, about as far as the squares around a rider reach
  KEEP = 400; // squares whose streets stay on the map
export function townView(home: Box | undefined, x: number, y: number, w: number, h: number): View {
  const r = AROUND / 2,
    near = fit([x - r, y - r, x + r, y + r], w, h, 0),
    all = home && fit(holding(home, x, y), w, h, 10);
  return all && all.k * 2 >= near.k ? all : near;
}
// The squares that lines run through.
export function squaresOf(lines: Point[][]) {
  const out = new Set<string>();
  for (const l of lines)
    l.forEach(([x, y], i) => {
      const [a, b] = l[i - 1] ?? [x, y],
        n = Math.ceil(Math.hypot(x - a, y - b) / 100) || 1;
      for (let s = 0; s <= n; s++)
        out.add(`${Math.floor((a + ((x - a) * s) / n) / S)}_${Math.floor((b + ((y - b) * s) / n) / S)}`);
    });
  return out;
}
export const toMetres = (v: View, px: number, py: number, w: number, h: number): Point => [
  v.x + (px - w / 2) / v.k,
  v.y - (py - h / 2) / v.k,
];
const box = (lines: Point[][]) => {
  const b: Box = [1e9, 1e9, -1e9, -1e9];
  for (const l of lines)
    for (const [x, y] of l) {
      b[0] = Math.min(b[0], x);
      b[1] = Math.min(b[1], y);
      b[2] = Math.max(b[2], x);
      b[3] = Math.max(b[3], y);
    }
  return b;
};
interface Town {
  n: string;
  at: Point;
  l: Point[][];
  p: Path2D;
  b: Box;
}
type Dot = [x: number, y: number, sale: SaleRecord];
// Oldest first. Those without a month stay where they are.
function byMonth([, , { month: a }]: Dot, [, , { month: b }]: Dot) {
  if (a == null || b == null || a === b) return 0;
  return a < b ? -1 : 1;
}
const overlap = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
// Homes someone saved: where they are, in metres, and how each is drawn. saved-home.ts fills this in once there are any.
export const onMap = {
  homes: (): Point[] => [],
  draw: (_g: CanvasRenderingContext2D, _at: Point[], _ink: (name: string) => string) => {},
  shade: (_g: CanvasRenderingContext2D, _p: Paint) => {}, // flood zones and wildfire, from risk-layer.ts
};
// borders: draws them over the streets, once they are here. See border-map.ts.
export async function minimap(
  root: HTMLElement,
  sales: { x: number; y: number; text?: string }[] = [],
  borders: () => Pick<ReturnType<typeof borderMap>, 'draw'> | undefined = () => undefined,
) {
  const c = root.querySelector('canvas'),
    seg = root.querySelector('.seg'),
    name = root.querySelector('span'),
    row = root.querySelector('.over'),
    g = c?.getContext('2d');
  if (!c || !seg || !name || !row || !g) return () => {};
  const r = Math.min(2, devicePixelRatio || 1);
  let w = 1,
    h = 1;
  const fitCanvas = () => {
    const W = c.clientWidth,
      H = c.clientHeight;
    if (!W || (W === w && H === h)) return;
    w = W;
    h = H;
    c.width = w * r;
    c.height = h * r;
  };
  let view = 1,
    v: View = { k: 0, x: 0, y: 0 }; // no paint yet: a click then leads nowhere
  let paint = () => {}; // until the map is here
  // The list of schools, loaded once they are to be shown.
  let taught: typeof SchoolDots | null = null,
    coming: Promise<void> | null = null;
  const colors: Record<string, string | undefined> = {};
  const buttons = VIEWS.map((t, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = t;
    b.onclick = () => {
      view = i;
      b.blur();
      paint();
    };
    seg.append(b);
    return b;
  });
  const chips = OVER.map((k) => {
    const b = document.createElement('button'),
      dot = document.createElement('i');
    b.type = 'button';
    dot.style.background = tone(k);
    b.append(dot, NAMES[k]);
    b.onclick = () => {
      const far = view > 0 && CLOSE.includes(k),
        on = ui.over.includes(k);
      if (far) view = 0;
      if (!far || !on) setConfig({ over: on ? ui.over.filter((o) => o !== k) : [...ui.over, k] });
      b.blur();
      paint();
    };
    return b;
  });
  row.append(...chips);
  const readColors = () => {
    const s = getComputedStyle(document.documentElement);
    for (const k of ['text', 'muted', 'line-strong', 'brand', 'panel']) colors[k] = s.getPropertyValue('--' + k).trim();
  };
  onConfig((u) => {
    root.hidden = !u.minimap;
    readColors();
  });
  const first = await smallMap();
  if (!first) {
    root.style.display = 'none';
    return () => {};
  }
  const path = (lines: Point[][], closed?: boolean) => {
      const p = new Path2D();
      for (const l of lines) {
        l.forEach(([x, y], i) => {
          if (i) p.lineTo(x, -y);
          else p.moveTo(x, -y);
        });
        if (closed) p.closePath();
      }
      return p;
    },
    shape = ([n, at, rings]: Border): Town => {
      const l = rings.map(unpack);
      return { n, at: [at[0], at[1]], l, p: path(l, true), b: box(l) };
    };
  const area = (q: { b: Box }) => (q.b[2] - q.b[0]) * (q.b[3] - q.b[1]),
    areasNow: { value: number; p: Path2D }[] = [],
    scale: Scale = [];
  // All that is drawn of one county, or of a town of its own.
  const sheetOf = (data: MapFile) => {
    const counties = data.counties.map(shape),
      cities = data.cities.map(shape),
      town = data.whole ? undefined : cities.find((q) => q.n === data.town),
      streets = [...data.main, ...data.side].map(unpack),
      mapped = box(streets);
    return {
      counties,
      cities,
      home: town,
      main: path(data.main.map(unpack)),
      side: path(data.side.map(unpack)),
      areas: areasNow,
      whole: data.whole,
      scale,
      town: data.town,
      mapped,
      squares: squaresOf(streets), // that have their streets in the file
      part: town && !data.whole && area({ b: mapped }) < 0.4 * area(town), // only a piece of this city is built: show that piece
      big: cities.filter((q) => q !== town).sort((a, b) => area(b) - area(a)),
    };
  };
  let m = sheetOf(first);
  const worth = () => {
    const all = (source('prices') && prices?.areas) || [];
    m.areas = all.flatMap((a) => (a.value ? [{ value: a.value, p: path(a.rings, true) }] : []));
    m.scale = scaleOf(m.areas.map((a) => a.value));
  };
  worth();
  const priced = async (yes: boolean) => {
    if (yes) await loadPrices();
    worth();
    paint();
  };
  onSource('prices', (yes) => {
    void priced(yes);
  });
  // Homes sold, as dots. A county's are all known at once; in New York they come with the squares nearby.
  const sheet = { c: document.createElement('canvas'), key: '' };
  let dots: Dot[] | null = null;
  const fill = () => {
    void homes().then((d) => {
      if (!d.squares) {
        dots = null;
        return;
      }
      const all: Dot[] = [];
      for (const [k, list] of Object.entries(d.squares)) {
        records(list, d.newest ?? '');
        const [i, j] = k.split('_').map(Number);
        for (const s of list) all.push([i * S + s[0], j * S + s[1], record(s)]);
      }
      dots = all;
      sheet.key = '';
      paint();
    });
  };
  fill();
  onSource('sold', (yes) => {
    dots = null;
    if (yes) fill();
    else paint();
  });
  // Oldest first, so the newest lie on top. What the filters leave of a county is kept until the next choice.
  let left: Dot[] = [],
    from: Dot[] | null = null,
    at = -1;
  const soldNow = () => {
    if (!dots)
      return [...tiles.values()]
        .flatMap((t) =>
          (t.sold ?? []).flatMap(({ q, records }): Dot[] => {
            const r = records.find((r) => passes(r));
            return r ? [[t.i * S + (q.x0 + q.x1) / 2, t.j * S + (q.y0 + q.y1) / 2, r]] : [];
          }),
        )
        .sort(byMonth);
    if (at !== version() || from !== dots) {
      left = dots.filter((d) => passes(d[2])).sort(byMonth);
      from = dots;
      at = version();
    }
    return left;
  };
  // Thousands of dots do not move on the screen while the view stands still, so they are drawn once on a sheet of their own.
  const words = mapLabels(c, tiles),
    css = getComputedStyle(document.documentElement);
  const dotted = (list: Dot[], size: number) => {
    const key = [version(), view, w, h, v.x, v.y, v.k, list.length].join();
    if (key !== sheet.key) {
      sheet.key = key;
      sheet.c.width = w * r;
      sheet.c.height = h * r;
      const s = sheet.c.getContext('2d');
      if (!s) return;
      for (const [x, y, sale] of list) {
        s.fillStyle = colourOf(sale.month, sale.since.newest);
        s.fillRect(
          r * (w / 2 + (x - v.x) * v.k - size / 2),
          r * (h / 2 - (y - v.y) * v.k - size / 2),
          r * size,
          r * size,
        );
      }
    }
    g.drawImage(sheet.c, 0, 0, w, h);
  };
  const lines = (t: Tile) =>
    (t.plan ??= [true, false].map((wide) =>
      path(
        (t.lines ?? []).filter((l) => l[1] === wide).map(([P]) => P.map(([x, y]): Point => [x + t.i * S, y + t.j * S])),
      ),
    ));
  let last: Point | null = null;
  const here = () => {
    if (!m.whole) return;
    if (last && Math.hypot(last[0] - me.x, last[1] - me.y) < 40) return;
    last = [me.x, me.y];
    m.home = townAt(m.cities, me.x, me.y);
  };
  const viewNow = () => {
    if (view === 0) return { k: w / (w > 300 ? 2200 : 1500), x: me.x, y: me.y };
    if (view === 1 && m.whole) return townView(m.home?.b, me.x, me.y, w, h);
    return view === 1 && m.home
      ? fit(holding(m.part ? m.mapped : m.home.b, me.x, me.y), w, h, 10)
      : fit(holding(m.counties[0].b, me.x, me.y), w, h);
  };
  const ink = (k: string) => colors[k] ?? '';
  const areas = (clip: Path2D | null) => {
    g.save();
    if (clip) g.clip(clip);
    for (const a of m.areas) {
      g.fillStyle = shade(a.value, m.scale);
      g.globalAlpha = view ? 0.8 : 0.45;
      g.fill(a.p);
      g.globalAlpha = 1;
      g.strokeStyle = ink('panel');
      g.lineWidth = 0.8 / v.k;
      g.stroke(a.p);
    }
    g.restore();
  };
  const on = (k: string) => {
    const over: readonly string[] = ui.over;
    if (!over.includes(k)) return false;
    return k === 'prices' ? m.areas.length > 0 : k !== 'sold' || source('sold');
  };
  // Layers that have nothing to show here have no button.
  const empty = (k: Over) => {
    if (k === 'sold') return (!!m.whole && !dots) || !source('sold');
    return k === 'prices' && !m.areas.length;
  };
  const showButtons = () => {
    chips.forEach((b, i) => {
      const far = view > 0 && CLOSE.includes(OVER[i]);
      b.setAttribute('aria-pressed', String(on(OVER[i]) && !far));
      b.hidden = empty(OVER[i]);
      b.title = far ? 'Shows what is near you' : '';
    });
    buttons.forEach((b, i) => {
      b.setAttribute('aria-pressed', String(i === view));
    });
  };
  // Metres to pixels, and the same for everything drawn after world_(), until flat().
  const px = (x: number, y: number): Point => [w / 2 + (x - v.x) * v.k, h / 2 - (y - v.y) * v.k],
    world_ = () => {
      g.setTransform(r * v.k, 0, 0, r * v.k, r * (w / 2 - v.x * v.k), r * (h / 2 + v.y * v.k));
    },
    flat = () => {
      g.setTransform(r, 0, 0, r, 0, 0);
    },
    stroke = (p: Path2D, col: string, size: number, alpha = 1) => {
      g.globalAlpha = alpha;
      g.strokeStyle = col;
      g.lineWidth = size / v.k;
      g.stroke(p);
      g.globalAlpha = 1;
    },
    fill_ = (p: Path2D, col: string, alpha: number) => {
      g.fillStyle = col;
      g.globalAlpha = alpha;
      g.fill(p);
      g.globalAlpha = 1;
    };
  // Whether the borders of cities come from there, with their dashes.
  const drawn = () => source('cities') && !!borders();
  // A county's streets come with its squares. Those you have been near stay on the map. The same for squares that the map of a town lacks.
  const kept = new Map<string, Path2D[]>();
  const shown = (k: string) => {
    const [i, j] = k.split('_').map(Number),
      far = S / 2 + w / 2 / v.k,
      high = S / 2 + h / 2 / v.k;
    return Math.abs((i + 0.5) * S - v.x) < far && Math.abs((j + 0.5) * S - v.y) < high;
  };
  const drawStreets = (small = true) => {
    for (const [k, t] of tiles) if (t.lines && !m.squares.has(k)) kept.set(k, lines(t));
    for (const k of kept.keys()) if (kept.size > KEEP) kept.delete(k);
    for (const [k, [wide, thin]] of kept) {
      if (m.squares.has(k) || !shown(k)) continue;
      if (small) stroke(thin, ink('muted'), view ? 0.6 : 1.6, view ? 0.4 : 0.55);
      stroke(wide, ink('text'), view ? 1.3 : 3, view ? 0.8 : 0.95);
    }
  };
  const drawCounty = () => {
    for (const q of m.counties.slice(1)) stroke(q.p, ink('line-strong'), 1);
    fill_(m.counties[0].p, ink('line-strong'), 0.3);
    if (!drawn()) for (const q of m.cities) if (q !== m.home) stroke(q.p, ink('muted'), 0.7, 0.55);
    stroke(m.counties[0].p, ink('muted'), 1.2);
    const prices = on('prices');
    if (prices) areas(m.counties[0].p);
    else if (m.home) fill_(m.home.p, ink(m.whole ? 'brand' : 'text'), m.whole ? 0.35 : 0.07);
    stroke(m.main, ink(prices ? 'panel' : 'text'), 0.8, prices ? 0.45 : 0.6);
    if (!m.whole) drawStreets(false);
  };
  // The streets of the town you are in, and its border.
  const drawTown = (home: Town) => {
    const town = view === 1;
    fill_(home.p, ink('text'), 0.07);
    if (town && on('prices')) {
      areas(home.p);
      stroke(m.main, ink('panel'), 1.2, 0.45);
    } else if (town) {
      const small = w < 300;
      if (!small) stroke(m.side, ink('muted'), 0.6, 0.35);
      stroke(m.main, ink('text'), small ? 1 : 1.4, 0.8);
    } else {
      stroke(m.side, ink('muted'), 1.8, 0.6);
      stroke(m.main, ink('text'), 3.2, 0.95);
    }
    if (drawn()) return;
    if (town) stroke(home.p, ink('text'), 1.4, 0.8);
    else if (m.whole) stroke(home.p, ink('text'), 1, 0.45);
  };
  const drawSold = () => {
    const all = soldNow();
    if (view === 1 && m.whole && m.home) {
      g.globalAlpha = 0.25;
      dotted(all, 2.4);
      g.globalAlpha = 1;
      g.save();
      world_();
      g.clip(m.home.p);
      flat();
      dotted(all, 2.4);
      g.restore();
    } else if (view) dotted(all, view === 1 ? 2.4 : 1.4);
    else
      for (const [x, y, sale] of all) {
        const [a, b] = px(x, y);
        if (a > -3 && b > -3 && a < w + 3 && b < h + 3) {
          g.fillStyle = colourOf(sale.month, sale.since.newest);
          g.beginPath();
          g.arc(a, b, 3, 0, 7);
          g.fill();
        }
      }
  };
  const drawPlace = (k: string, x: number, y: number) => {
    const [a, b] = px(x, y);
    if (a < 0 || b < 0 || a > w || b > h) return;
    g.beginPath();
    g.arc(a, b, 3.6, 0, 7);
    g.fillStyle = tone(k);
    g.strokeStyle = ink('panel');
    g.lineWidth = 1.5;
    g.stroke();
    g.fill();
  };
  const drawSchools = () => {
    if (taught) {
      taught.askSchools(paint, { schools, counties, countyAt });
      for (const q of taught.mapSchools()) drawPlace('civic', q.x, q.y);
      return;
    }
    coming ??= import('./map-schools.ts').then((m) => {
      taught = m;
      paint();
    });
  };
  const drawPlaces = (t: Tile) => {
    for (const p of t.places ?? []) {
      const k = p.cat && typeOf(p.cat);
      if (!k || !CLOSE.includes(k) || !on(k) || (k === 'civic' && (!isSchool(p.cat) || taught?.inList(p)))) continue;
      drawPlace(k, p.x, p.y);
    }
  };
  // Homes for sale. X, Y: where the rider is on the map.
  const drawHomes = (X: number, Y: number) => {
    const points: [number, number, string?][] = [];
    g.fillStyle = '#1f6feb';
    g.strokeStyle = '#fff';
    g.lineWidth = 1.25;
    for (const home of sales) {
      const [x, y] = px(home.x, home.y);
      if (x < 0 || x > w || y < 0 || y > h) continue;
      points.push([x, y, home.text?.split(',')[0]]);
      g.beginPath();
      g.arc(x, y, w > 300 ? 4 : 3, 0, 2 * Math.PI);
      g.fill();
      g.stroke();
    }
    saleLabels(g, points, w, h, X, Y);
  };
  const drawNames = (X: number, Y: number) => {
    g.font = '600 11px ' + getComputedStyle(root).fontFamily;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const used: Box[] = [[X - 30, Y - 12, X + 30, Y + 12]];
    for (const q of m.big.slice(0, w > 300 ? 40 : 9)) {
      const [x, y] = px(...q.at),
        n = g.measureText(q.n).width / 2,
        b: Box = [x - n - 3, y - 8, x + n + 3, y + 8];
      if (b[0] < 2 || b[2] > w - 2 || b[1] < 2 || b[3] > h - 2 || used.some((u) => overlap(b, u))) continue;
      used.push(b);
      g.lineWidth = 3;
      g.strokeStyle = ink('panel');
      g.strokeText(q.n, x, y);
      g.fillStyle = ink('text');
      g.fillText(q.n, x, y);
    }
  };
  const drawRider = (X: number, Y: number) => {
    g.save();
    g.translate(X, Y);
    g.rotate(me.a);
    const cone = g.createLinearGradient(0, 0, 0, -24);
    cone.addColorStop(0, ink('brand'));
    cone.addColorStop(1, 'transparent');
    g.globalAlpha = 0.7;
    g.fillStyle = cone;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(-10, -24);
    g.lineTo(10, -24);
    g.closePath();
    g.fill();
    g.globalAlpha = 1;
    g.beginPath();
    g.arc(0, 0, 4.5, 0, 7);
    g.fillStyle = ink('brand');
    g.strokeStyle = ink('panel');
    g.lineWidth = 2.5;
    g.stroke();
    g.fill();
    g.restore();
  };
  // What the map shows, in a word.
  const placeName = () => {
    const whole = m.whole ? m.town : m.counties[0].n + ' County';
    if (view === 0) return '500 m';
    if (view === 2) return whole;
    return m.whole ? (m.home?.n ?? whole) : m.town;
  };
  // The colours of the home values, with the lowest and the highest limit beside them.
  const showScale = () => {
    m.scale.forEach(([top, c], i) => {
      const e = document.createElement('em'),
        most = top === Infinity && i > 0;
      e.style.background = c;
      e.title = most ? 'over ' + dollars(m.scale[i - 1][0]) : 'under ' + dollars(top);
      name.append(e);
    });
    if (m.scale.length < 2) return;
    name.prepend('<' + dollars(m.scale[0][0]));
    name.append(dollars(m.scale[m.scale.length - 2][0]) + '+');
  };
  const caption = () => {
    const legend = on('prices'),
      tag = legend ? '' : placeName();
    if (name.dataset.t !== `${view}${tag}`) {
      name.dataset.t = `${view}${tag}`;
      name.replaceChildren(tag);
      if (legend) showScale();
    }
    if (view || legend) return;
    g.fillStyle = ink('text');
    g.globalAlpha = 0.7;
    g.fillRect(12, h - 4, 500 * v.k, 1.5);
    g.globalAlpha = 1;
  };
  // In metres: areas, borders and streets.
  const drawGround = () => {
    world_();
    g.lineJoin = 'round';
    if (view === 2) {
      drawCounty();
      return;
    }
    if (!view && on('prices')) areas(null);
    if (view && m.whole && !drawn()) for (const q of m.cities) if (q !== m.home) stroke(q.p, ink('muted'), 0.7, 0.4);
    if (m.home) drawTown(m.home);
    // No town is known here, or there is none: then the county has to do.
    else if (view) stroke(m.counties[0].p, ink('text'), 1.4, 0.8);
    drawStreets();
  };
  // In pixels: dots and words.
  const drawDots = (X: number, Y: number) => {
    if (on('sold')) drawSold();
    if (!view) for (const t of tiles.values()) drawPlaces(t);
    if (!view && on('civic')) drawSchools();
    if (ui.listings && view <= 1) drawHomes(X, Y);
    if (view === 2 || (m.whole && view === 1)) drawNames(X, Y);
  };
  paint = () => {
    if (root.hidden) return;
    if (!colors.brand) readColors();
    if (!colors.brand) return; // the stylesheet may still be loading
    fitCanvas();
    here();
    showButtons();
    v = viewNow();
    flat();
    g.clearRect(0, 0, w, h);
    drawGround();
    flat();
    onMap.shade(g, { w, h, r, v });
    borders()?.draw(g, { w, h, r, v });
    const [X, Y] = px(me.x, me.y);
    drawDots(X, Y);
    const homesAt = onMap.homes().map((q) => px(...q));
    words.draw(g, {
      taught,
      busy: homesAt.map(([x, y]): Box => [x - 7, y - 8, x + 7, y + 8]),
      view,
      w,
      h,
      v,
      me,
      on,
      colour: tone,
      ink: (n: string) => css.getPropertyValue(n).trim(),
    });
    onMap.draw(g, homesAt, ink);
    drawRider(X, Y);
    caption();
  };
  c.onclick = (e) => {
    const b = c.getBoundingClientRect(),
      [x, y] = toMetres(v, ((e.clientX - b.left) * w) / b.width, ((e.clientY - b.top) * h) / b.height, w, h);
    if ((view !== 2 || m.whole) && world.idx?.set.has(`${Math.floor(x / S)}_${Math.floor(y / S)}`))
      Object.assign(me, { x, y, v: 0, h: null });
  };
  onConfig(paint);
  // Over a county line: the map of the county the rider is in now. The old one stays until it is here.
  onEnter(() => {
    const code = now.county;
    void Promise.all([smallMap(), loadPrices()]).then(([data]) => {
      if (!data || code !== now.county) return;
      m = sheetOf(data);
      last = null;
      worth();
      fill();
      paint();
    });
  });
  return paint;
}
