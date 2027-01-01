// The small map: near you, the town you are in, or the county, with prices, homes sold or places laid over it. North is up.
// Click a spot to go there.
import { isMap } from './formats.ts';
import type { Border, SaleRecord } from './formats.ts';
import type { Point, Tile } from './types.ts';
import type { Box } from './map-labels.ts';
import type { Over } from './config.ts';
import { ui, setConfig, onConfig, OVER } from './config.ts';
import { gz } from './net.ts';
import { around, homes } from './files.ts';
import { DATA, county } from './town.ts';
import { world, tiles } from './world.ts';
import { TYPES, typeOf, isSchool } from './place-types.ts';
import { S } from './tile-mesh.ts';
import { me } from './rider.ts';
import { prices, loadPrices, dollars } from './prices.ts';
import { on as source, onSource } from './sources.ts';
import { mapLabels } from './map-labels.ts';
import { AGES, passes, colourOf, record, records, version } from './filter.ts';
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
export const within = (rings: Point[][], x: number, y: number) =>
  rings.reduce((hit, P) => {
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [a, b] = P[i],
        [c, d] = P[j];
      if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit;
    }
    return hit;
  }, false);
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
// Colours for home values, low to high.
const HUES = ['#2b4a6b', '#2f7f8f', '#4fae7b', '#c9b84a', '#e07b39'];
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
export const toMetres = (v: View, px: number, py: number, w: number, h: number): Point => [
  v.x + (px - w / 2) / v.k,
  v.y - (py - h / 2) / v.k,
];
export const unpack = (a: number[]) => {
  const p: Point[] = [];
  let x = 0,
    y = 0;
  for (let i = 0; i < a.length; i += 2) {
    x += a[i];
    y += a[i + 1];
    p.push([x, y]);
  }
  return p;
};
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
export async function minimap(root: HTMLElement, sales: { x: number; y: number; text?: string }[] = []) {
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
  const data = county ? (await around()).map : await gz(DATA + 'minimap.json.gz', isMap).catch(() => null);
  if (!data) {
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
  const counties = data.counties.map(shape),
    cities = data.cities.map(shape),
    town = data.whole ? undefined : cities.find((q) => q.n === data.town),
    main = path(data.main.map(unpack)),
    side = path(data.side.map(unpack)),
    area = (q: { b: Box }) => (q.b[2] - q.b[0]) * (q.b[3] - q.b[1]);
  const areasNow: { value: number; p: Path2D }[] = [],
    scale: Scale = [];
  const m = { counties, cities, home: town, main, side, areas: areasNow, whole: data.whole, scale };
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
  const mapped = box([...data.main, ...data.side].map(unpack)),
    part = town && !data.whole && area({ b: mapped }) < 0.4 * area(town); // only a piece of this city is built: show that piece
  const big = cities.filter((q) => q !== town).sort((a, b) => area(b) - area(a));
  // Homes sold, as dots. A county's are all known at once; in New York they come with the squares nearby.
  let dots: Dot[] | null = null;
  const fill = () => {
    void homes().then((d) => {
      if (!d.squares) return;
      const all: Dot[] = [];
      for (const [k, list] of Object.entries(d.squares)) {
        records(list);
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
  const byAge = (l: Dot[]) =>
    l.sort(([, , { month: a }], [, , { month: b }]) => (a == null || b == null ? 0 : a < b ? -1 : a > b ? 1 : 0));
  let left: Dot[] = [],
    from: Dot[] | null = null,
    at = -1;
  const soldNow = () => {
    if (!dots)
      return byAge(
        [...tiles.values()].flatMap((t) =>
          (t.sold ?? []).flatMap(({ q, records }): Dot[] => {
            const r = records.find((r) => passes(r));
            return r ? [[t.i * S + (q.x0 + q.x1) / 2, t.j * S + (q.y0 + q.y1) / 2, r]] : [];
          }),
        ),
      );
    if (at !== version() || from !== dots) {
      left = byAge(dots.filter((d) => passes(d[2])));
      from = dots;
      at = version();
    }
    return left;
  };
  // Thousands of dots do not move on the screen while the view stands still, so they are drawn once on a sheet of their own.
  const words = mapLabels(c, tiles),
    css = getComputedStyle(document.documentElement);
  const sheet = { c: document.createElement('canvas'), key: '' },
    dotted = (list: Dot[], size: number) => {
      const key = [version(), view, w, h, v.x, v.y, v.k, list.length].join();
      if (key !== sheet.key) {
        sheet.key = key;
        sheet.c.width = w * r;
        sheet.c.height = h * r;
        const s = sheet.c.getContext('2d');
        if (!s) return;
        for (const [x, y, sale] of list) {
          s.fillStyle = colourOf(sale.month);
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
    m.home = townAt(cities, me.x, me.y);
  };
  const view2 = () =>
    view === 0
      ? { k: w / (w > 300 ? 2200 : 1500), x: me.x, y: me.y }
      : view === 1 && m.home
        ? fit(part ? mapped : m.home.b, w, h, 10)
        : fit(counties[0].b, w, h);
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
  paint = () => {
    if (root.hidden) return;
    if (!colors.brand) readColors();
    if (!colors.brand) return; // the stylesheet may still be loading
    fitCanvas();
    here();
    const over: readonly string[] = ui.over,
      on = (k: string) =>
        over.includes(k) && (k !== 'prices' || m.areas.length > 0) && (k !== 'sold' || source('sold'));
    chips.forEach((b, i) => {
      const far = view > 0 && CLOSE.includes(OVER[i]);
      b.setAttribute('aria-pressed', String(on(OVER[i]) && !far));
      b.hidden =
        (OVER[i] === 'sold' && ((!!m.whole && !dots) || !source('sold'))) || (OVER[i] === 'prices' && !m.areas.length);
      b.title = far ? 'Shows what is near you' : '';
    });
    buttons.forEach((b, i) => {
      b.setAttribute('aria-pressed', String(i === view));
    });
    v = view2();
    const px = (x: number, y: number): Point => [w / 2 + (x - v.x) * v.k, h / 2 - (y - v.y) * v.k],
      world_ = () => {
        g.setTransform(r * v.k, 0, 0, r * v.k, r * (w / 2 - v.x * v.k), r * (h / 2 + v.y * v.k));
      },
      flat = () => {
        g.setTransform(r, 0, 0, r, 0, 0);
      },
      stroke = (p: Path2D, col: string, size: number) => {
        g.strokeStyle = col;
        g.lineWidth = size / v.k;
        g.stroke(p);
      };
    flat();
    g.clearRect(0, 0, w, h);
    world_();
    g.lineJoin = 'round';
    if (view === 2) {
      for (const q of m.counties.slice(1)) stroke(q.p, ink('line-strong'), 1);
      g.fillStyle = ink('line-strong');
      g.globalAlpha = 0.3;
      g.fill(m.counties[0].p);
      g.globalAlpha = 0.55;
      for (const q of m.cities) if (q !== m.home) stroke(q.p, ink('muted'), 0.7);
      g.globalAlpha = 1;
      stroke(m.counties[0].p, ink('muted'), 1.2);
    }
    if (on('prices') && view !== 1) areas(view === 2 ? m.counties[0].p : null);
    if (m.home && view === 2 && !on('prices')) {
      g.fillStyle = ink('brand');
      g.globalAlpha = m.whole ? 0.35 : 0.75;
      g.fill(m.home.p);
      g.globalAlpha = 1;
    }
    if (view === 1 && m.whole)
      for (const q of m.cities)
        if (q !== m.home) {
          g.globalAlpha = 0.4;
          stroke(q.p, ink('muted'), 0.7);
          g.globalAlpha = 1;
        }
    if (m.home && view !== 2) {
      g.fillStyle = ink('text');
      g.globalAlpha = 0.07;
      g.fill(m.home.p);
      g.globalAlpha = 1;
      if (view === 1 && on('prices')) {
        areas(m.home.p);
        g.globalAlpha = 0.45;
        stroke(m.main, ink('panel'), 1.2);
        g.globalAlpha = 1;
      } else {
        const small = view === 1 && w < 300;
        if (!small) {
          g.globalAlpha = view ? 0.35 : 0.6;
          stroke(m.side, ink('muted'), view ? 0.6 : 1.8);
          g.globalAlpha = 1;
        }
        g.globalAlpha = view ? 0.8 : 0.95;
        stroke(m.main, ink('text'), view ? (small ? 1 : 1.4) : 3.2);
        g.globalAlpha = 1;
      }
      g.globalAlpha = view ? 0.8 : 0.45;
      if (view || m.whole) stroke(m.home.p, ink('text'), view ? 1.4 : 1);
      g.globalAlpha = 1;
    }
    // A county's streets come with its squares, so the town shows those around you.
    if (m.whole && view < 2)
      for (const t of tiles.values())
        if (t.lines) {
          const [wide, thin] = lines(t);
          g.globalAlpha = view ? 0.4 : 0.55;
          stroke(thin, ink('muted'), view ? 0.6 : 1.6);
          g.globalAlpha = view ? 0.8 : 0.95;
          stroke(wide, ink('text'), view ? 1.3 : 3);
          g.globalAlpha = 1;
        }
    flat();
    const [X, Y] = px(me.x, me.y);
    if (on('sold')) {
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
      else {
        for (const [x, y, sale] of all) {
          const [a, b] = px(x, y);
          if (a > -3 && b > -3 && a < w + 3 && b < h + 3) {
            g.fillStyle = colourOf(sale.month);
            g.beginPath();
            g.arc(a, b, 3, 0, 7);
            g.fill();
          }
        }
      }
    }
    if (!view)
      for (const t of tiles.values())
        for (const p of t.places ?? []) {
          const k = p.cat && typeOf(p.cat);
          if (!k || !CLOSE.includes(k) || !on(k) || (k === 'civic' && !isSchool(p.cat))) continue;
          const [a, b] = px(p.x, p.y);
          if (a < 0 || b < 0 || a > w || b > h) continue;
          g.beginPath();
          g.arc(a, b, 3.6, 0, 7);
          g.fillStyle = tone(k);
          g.strokeStyle = ink('panel');
          g.lineWidth = 1.5;
          g.stroke();
          g.fill();
        }
    if (ui.listings && view <= 1) {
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
    }
    if (view === 2 || (m.whole && view === 1)) {
      g.font = '600 11px ' + getComputedStyle(root).fontFamily;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const used: Box[] = [[X - 30, Y - 12, X + 30, Y + 12]],
        put = (t: string, x: number, y: number, col: string) => {
          const n = g.measureText(t).width / 2,
            b: Box = [x - n - 3, y - 8, x + n + 3, y + 8];
          if (
            b[0] < 2 ||
            b[2] > w - 2 ||
            b[1] < 2 ||
            b[3] > h - 2 ||
            used.some((u) => b[0] < u[2] && b[2] > u[0] && b[1] < u[3] && b[3] > u[1])
          )
            return;
          used.push(b);
          g.lineWidth = 3;
          g.strokeStyle = ink('panel');
          g.strokeText(t, x, y);
          g.fillStyle = col;
          g.fillText(t, x, y);
        };
      for (const q of big.slice(0, w > 300 ? 40 : 9)) put(q.n, ...px(...q.at), ink('text'));
    }
    words.draw(g, {
      view,
      w,
      h,
      v,
      me,
      on,
      colour: tone,
      ink: (n: string) => css.getPropertyValue(n).trim(),
    });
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
    const county_ = m.whole ? data.town : m.counties[0].n + ' County',
      legend = on('prices') && m.areas.length > 0,
      tag = legend
        ? ''
        : view === 0
          ? '500 m'
          : view === 1 && !m.whole
            ? data.town
            : view === 1 && m.home
              ? m.home.n
              : county_;
    if (name.dataset.t !== `${view}${tag}`) {
      name.dataset.t = `${view}${tag}`;
      name.replaceChildren(tag);
      if (legend)
        m.scale.forEach(([top, c], i) => {
          const e = document.createElement('em');
          e.style.background = c;
          e.title =
            i && m.scale.length > 1
              ? (top === Infinity ? 'over ' : 'under ') + dollars(top === Infinity ? m.scale[i - 1][0] : top)
              : 'under ' + dollars(top);
          name.append(e);
        });
      if (legend) {
        if (m.scale.length > 1) {
          name.prepend('<' + dollars(m.scale[0][0]));
          name.append(dollars(m.scale[m.scale.length - 2][0]) + '+');
        }
      }
    }
    if (view === 0 && !legend) {
      g.fillStyle = ink('text');
      g.globalAlpha = 0.7;
      g.fillRect(12, h - 4, 500 * v.k, 1.5);
      g.globalAlpha = 1;
    }
  };
  c.onclick = (e) => {
    const b = c.getBoundingClientRect(),
      [x, y] = toMetres(v, ((e.clientX - b.left) * w) / b.width, ((e.clientY - b.top) * h) / b.height, w, h);
    if ((view !== 2 || m.whole) && world.idx?.set.has(`${Math.floor(x / S)}_${Math.floor(y / S)}`))
      Object.assign(me, { x, y, v: 0, h: null });
  };
  onConfig(paint);
  return paint;
}
