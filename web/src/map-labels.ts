// Words on the small map: what the homes nearest to you sold for and what places are called. Any other dot says so when the mouse is on it.
import type { Sale, SaleRecord } from './formats.ts';
import { onEnter } from './county.ts';
import type { Label, Point, Rect, Rider, Tile } from './types.ts';
import { homes } from './files.ts';
import { onSource } from './sources.ts';
import { S } from './tile-mesh.ts';
import { money, when, alike, MANY } from './sold.ts';
import { typeOf, isSchool } from './place-types.ts';
import type * as SchoolDots from './map-schools.ts';
import { passes, records, version } from './filter.ts';
export const MOST = 12,
  FEW = 4,
  SAME = 60,
  GRAB = 9; // labels on the large and the small map, metres within which one price for many is one deal, pixels from a dot that still count
// Two corners, in pixels.
export type Box = [x0: number, y0: number, x1: number, y1: number];
const OVER_KEY = ['sold', 'food', 'coffee', 'shop', 'civic'];
const LONG = 18,
  HIGH = 15,
  GAP = 5,
  SIDES: Point[] = [
    [1, 0],
    [-1, 0],
    [0, -1],
    [0, 1],
    [1, -1],
    [-1, -1],
    [1, 1],
    [-1, 1],
  ];
// A name cut at a word where that leaves enough of it.
export function shorten(name: string, most = LONG) {
  const s = name.trim();
  if (s.length <= most) return s;
  const cut = s.slice(0, most - 1),
    at = cut.lastIndexOf(' ');
  return (at > most * 0.55 ? cut.slice(0, at) : cut).replace(/[\s,&-]+$/, '') + '\u2026';
}
// A building in New York with its sales of the last year. middle is 0 when one price on many homes may be one deal.
// With a filter on, only the sales it leaves count; null when it leaves none.
interface Sold {
  q: Rect;
  count?: number;
  middle?: number;
  records?: SaleRecord[];
  floors: Map<number, { month?: string | null }[]>;
}
function inFull(price: string, n: number, last: string) {
  if (!price) return `${n} sold, price not clear`;
  return n > 1 ? `${price} middle price, ${n} sold` : `${price}, ${when(last)}`;
}
function counted(all: SaleRecord[]) {
  const of = all
    .map((r) => r.price)
    .filter((p) => p != null)
    .sort((a, b) => a - b);
  return { n: all.length, middle: of.length ? of[of.length >> 1] : 0, all };
}
export function building(t: { i: number; j: number }, b: Sold): Label | null {
  const left = b.records?.filter((r) => passes(r));
  if (left && !left.length) return null;
  const { n, middle, all } = left
      ? counted(left)
      : { n: b.count ?? 0, middle: b.middle ?? 0, all: [...b.floors.values()].flat() },
    last = all.reduce((m, s) => (s.month && s.month > m ? s.month : m), ''),
    price = middle ? money(middle) : '';
  return {
    kind: 'sold',
    x: t.i * S + (b.q.x0 + b.q.x1) / 2,
    y: t.j * S + (b.q.y0 + b.q.y1) / 2,
    text: price,
    full: inFull(price, n, last),
  };
}
// Sales of one square of a county: rows of [x, y, price in $1000, month, kind, address].
export function rows(k: string, list: Sale[], newest: string): (Label & { sale: SaleRecord })[] {
  const [i, j] = k.split('_').map(Number),
    all = records(list, newest);
  return list.map((s, n) => {
    const one =
      alike(list.filter((o) => Math.hypot(o[0] - s[0], o[1] - s[1]) < SAME).map((o) => ({ price: o[2], month: o[3] })))(
        { price: s[2], month: s[3] },
      ) < MANY;
    return {
      kind: 'sold',
      sale: all[n],
      x: i * S + s[0],
      y: j * S + s[1],
      text: one ? money(s[2]) : '',
      full: `${one ? money(s[2]) : 'Sold, price not clear'}, ${when(s[3])}`,
    };
  });
}
// Where labels go, nearest dot first: beside it, never on a dot that has one, clear of each other, the edges and what is in `taken`. A label stays on the side it was on.
interface Dot {
  x: number;
  y: number;
  text: string;
  q: { side?: Point };
}
export function arrange<D extends Dot>(
  points: D[],
  wide: (text: string) => number,
  w: number,
  h: number,
  taken: Box[],
  most: number,
) {
  const used = [...taken],
    out: (D & { box: Box })[] = [],
    clear = (b: Box, o: Box, g: number) => b[0] >= o[2] + g || b[2] <= o[0] - g || b[1] >= o[3] + g || b[3] <= o[1] - g;
  for (const p of points) {
    if (out.length >= most) break;
    const dot: Box = [p.x - 4, p.y - 4, p.x + 4, p.y + 4];
    if (used.some((o) => !clear(dot, o, 0))) continue;
    const a = Math.ceil(wide(p.text) / 2) + 5,
      order = p.q.side ? [p.q.side, ...SIDES] : SIDES;
    for (const side of order) {
      const u = Math.round(p.x + side[0] * (a + 6)),
        t = Math.round(p.y + side[1] * (HIGH / 2 + 6)),
        b: Box = [u - a, t - HIGH / 2, u + a, t + HIGH / 2];
      if (b[0] < 2 || b[2] > w - 2 || b[1] < 2 || b[3] > h - 2 || used.some((o) => !clear(b, o, GAP))) continue;
      used.push(b, dot);
      p.q.side = side;
      out.push({ ...p, box: b });
      break;
    }
  }
  return out;
}
// The box for the full text of a dot, n pixels wide: above it, or below when it would leave the map there or cover the rider in the middle.
function besideDot(p: { x: number; y: number }, n: number, w: number, h: number): Box {
  const a = Math.max(2, Math.min(w - n - 2, p.x - n / 2)),
    onRider = (y: number) => a < w / 2 + 9 && a + n > w / 2 - 9 && y < h / 2 + 9 && y + HIGH + 2 > h / 2 - 9,
    up = p.y - HIGH - 9,
    b = up < 2 || up + HIGH + 2 > h - 2 || onRider(up) ? p.y + 8 : up;
  return [a, b, a + n, b + HIGH + 2];
}
export const closest = <P extends { x: number; y: number }>(points: P[], x: number, y: number, far: number) => {
  let best: P | null = null,
    d = far;
  for (const p of points) {
    const e = Math.hypot(p.x - x, p.y - y);
    if (e <= d) {
      d = e;
      best = p;
    }
  }
  return best;
};
// The layer on a map: draw() once per paint. Only the squares on view are looked at, and the nearest dots are sorted again only after a move.
// What a paint of the map says about itself. view: 0 near, 1 the town, 2 the county.
interface Paint {
  taught?: Pick<typeof SchoolDots, 'inList' | 'mapSchools'> | null; // the list of schools, when it is here
  view: number;
  w: number;
  h: number;
  v: { k: number; x: number; y: number };
  me: Rider;
  on: (layer: string) => boolean;
  colour: (layer: string) => string;
  ink: (name: string) => string;
  busy?: Box[]; // in pixels, where no label may go
}
type Canvas = Pick<HTMLCanvasElement, 'getBoundingClientRect'> & Partial<Pick<HTMLCanvasElement, 'addEventListener'>>;
const schoolLabel = ({ x, y, name, grades }: SchoolDots.Dot): Label => ({
  kind: 'civic',
  x,
  y,
  text: shorten(name),
  full: shorten(name, 40) + (grades && `, ${grades}`),
});
export function mapLabels(canvas: Canvas, tiles: Map<string, Tile>) {
  let squares: Record<string, Sale[] | undefined> = {},
    newest = '',
    mouse: Point | null = null,
    taught: Paint['taught'] = null,
    near: Label[] = [],
    spot: { key: string; x: number; y: number; at: number } | null = null;
  const made = new Map<string, ReturnType<typeof rows>>();
  const fill = () => {
    void homes().then((d) => {
      squares = d.squares ?? {};
      newest = d.newest ?? '';
      spot = null;
      made.clear();
    });
  };
  fill();
  onSource('sold', fill);
  onEnter(fill);
  canvas.addEventListener?.('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const b = canvas.getBoundingClientRect();
    mouse = [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height];
  });
  canvas.addEventListener?.('pointerleave', () => (mouse = null));
  const county = (k: string, list: Sale[]) => {
    let l = made.get(k);
    if (!l) made.set(k, (l = rows(k, list, newest)));
    return l;
  };
  type Add = (q: Label) => void;
  // Homes sold in the squares of a county, in a box of metres.
  const addCounty = (add: Add, x0: number, y0: number, x1: number, y1: number) => {
    for (let i = Math.floor(x0 / S); i <= Math.floor(x1 / S); i++)
      for (let j = Math.floor(y0 / S); j <= Math.floor(y1 / S); j++) {
        const k = `${i}_${j}`,
          list = squares[k];
        for (const q of list ? county(k, list) : []) if (passes(q.sale)) add(q);
      }
  };
  const addSold = (add: Add, t: Tile) => {
    for (const b of t.sold || []) {
      if (b.labelled !== version()) {
        b.labelled = version();
        b.label = building(t, b);
      }
      if (b.label) add(b.label);
    }
  };
  const addPlaces = (add: Add, t: Tile, on: (layer: string) => boolean) => {
    for (const p of t.places || []) {
      const k = p.cat && typeOf(p.cat);
      if (k && p.name && on(k) && (k !== 'civic' || (isSchool(p.cat) && !taught?.inList(p))))
        add((p.label ??= { kind: k, x: p.x, y: p.y, text: shorten(p.name), full: shorten(p.name, 40) }));
    }
  };
  // Every dot of the layers that are on, within a box of metres.
  const dots = (x0: number, y0: number, x1: number, y1: number, on: (layer: string) => boolean, far?: boolean) => {
    const out: Label[] = [],
      add: Add = (q) => {
        if (q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1) out.push(q);
      };
    if (on('sold')) addCounty(add, x0, y0, x1, y1);
    if (!far && on('civic'))
      taught?.mapSchools().forEach((s) => {
        if (s.x >= x0 && s.x <= x1 && s.y >= y0 && s.y <= y1) add(schoolLabel(s));
      });
    for (const t of tiles.values()) {
      const X = t.i * S,
        Y = t.j * S;
      if (X > x1 + 60 || X + S < x0 - 60 || Y > y1 + 60 || Y + S < y0 - 60) continue;
      if (on('sold')) addSold(add, t);
      if (!far) addPlaces(add, t, on);
    }
    return out;
  };
  const shownOf = (on: (layer: string) => boolean) => (k: string) => OVER_KEY.includes(k) && on(k);
  // The dot under the mouse, if there is one.
  const pointed = ({ view, w, h, v, on }: Paint) => {
    if (!mouse) return null;
    const x = v.x + (mouse[0] * w - w / 2) / v.k,
      y = v.y - (mouse[1] * h - h / 2) / v.k,
      r = GRAB / v.k;
    return closest(dots(x - r, y - r, x + r, y + r, shownOf(on), view > 0), x, y, r);
  };
  // Sorts the nearest dots again when that is due.
  const sort = ({ w, h, v, me, on }: Paint) => {
    const shown = shownOf(on),
      key = OVER_KEY.filter(shown).join() + String(version()),
      now = performance.now();
    if (spot && key === spot.key && Math.hypot(me.x - spot.x, me.y - spot.y) <= 15 && now - spot.at <= 1000) return;
    spot = { key, x: me.x, y: me.y, at: now };
    const r = (Math.min(w, h) / 2 / v.k) * 1.3;
    near = OVER_KEY.some(shown)
      ? dots(me.x - r, me.y - r, me.x + r, me.y + r, shown)
          .filter((q) => q.text)
          .map((q): [Label, number] => [q, Math.hypot(q.x - me.x, q.y - me.y)])
          .sort((a, b) => a[1] - b[1])
          .slice(0, 150)
          .map((q) => q[0])
      : [];
  };
  return {
    draw(g: CanvasRenderingContext2D, now: Paint) {
      const { view, w, h, v, colour, ink } = now;
      taught = now.taught;
      if (view > 1) return;
      const px = (q: Label) => ({ x: w / 2 + (q.x - v.x) * v.k, y: h / 2 - (q.y - v.y) * v.k, text: q.text, q });
      g.font = '600 11px ' + ink('--ui');
      g.textBaseline = 'middle';
      const wide = (t: string) => g.measureText(t).width;
      const put = ({ box: [a, b, c, d], q }: { box: Box; q: Label }, text: string, strong?: boolean) => {
        g.textAlign = 'left';
        g.globalAlpha = strong ? 1 : 0.88;
        g.fillStyle = ink('--bg');
        g.fillRect(a, b, c - a, d - b);
        g.globalAlpha = 1;
        g.fillStyle = colour(q.kind);
        g.fillRect(a, b, 2, d - b);
        if (strong) {
          g.strokeStyle = colour(q.kind);
          g.lineWidth = 1;
          g.strokeRect(a + 0.5, b + 0.5, c - a - 1, d - b - 1);
        }
        g.fillStyle = ink('--text');
        g.fillText(text, a + 6, (b + d) / 2 + 0.5);
      };
      const ring = ({ x, y }: { x: number; y: number }, size: number, line: number) => {
        g.beginPath();
        g.arc(x, y, size, 0, 7);
        g.strokeStyle = ink('--text');
        g.lineWidth = line;
        g.stroke();
      };
      const under = pointed(now),
        hot = under && { q: under, p: px(under), box: besideDot(px(under), Math.ceil(wide(under.full)) + 12, w, h) },
        taken: Box[] = [[w / 2 - 9, h / 2 - 9, w / 2 + 9, h / 2 + 9], ...(now.busy ?? [])];
      if (hot) taken.push(hot.box);
      if (!view) {
        sort(now);
        const free = near.filter((q) => q !== under).map(px);
        for (const l of near.length ? arrange(free, wide, w, h, taken, w > 300 ? MOST : FEW) : []) {
          ring(l, 4.5, 1.2);
          put(l, l.text);
        }
      }
      if (hot) {
        ring(hot.p, 5, 1.5);
        put(hot, hot.q.full, true);
      }
    },
  };
}
