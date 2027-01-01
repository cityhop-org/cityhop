// Words on the small map: what the homes nearest to you sold for and what places are called. Any other dot says so when the mouse is on it.
import { homes } from './files.ts';
import { onSource } from './sources.ts';
import { S } from './tile-mesh.ts';
import { money, when, alike, MANY } from './sold.ts';
import { typeOf, isSchool } from './place-types.ts';
import { passes, record, version } from './filter.ts';
export const MOST = 12,
  FEW = 4,
  SAME = 60,
  GRAB = 9; // labels on the large and the small map, metres within which one price for many is one deal, pixels from a dot that still count
const LONG = 18,
  HIGH = 15,
  GAP = 5,
  SIDES = [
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
export function shorten(name, most = LONG) {
  const s = String(name).trim();
  if (s.length <= most) return s;
  const cut = s.slice(0, most - 1),
    at = cut.lastIndexOf(' ');
  return (at > most * 0.55 ? cut.slice(0, at) : cut).replace(/[\s,&-]+$/, '') + '\u2026';
}
// A building in New York with its sales of the last year. middle is 0 when one price on many homes may be one deal.
// With a filter on, only the sales it leaves count; null when it leaves none.
export function building(t, b) {
  const left = b.records?.filter((r) => passes(r));
  if (left) {
    if (!left.length) return null;
    const of = left
      .map((r) => r.price)
      .filter((p) => p != null)
      .sort((a, b) => a - b);
    b = { q: b.q, count: left.length, middle: of.length ? of[of.length >> 1] : 0, floors: new Map([[0, left]]) };
  }
  const all = [...b.floors.values()].flat(),
    n = b.count,
    last = all.reduce((m, s) => (s.month > m ? s.month : m), ''),
    price = b.middle ? money(b.middle) : '';
  return {
    kind: 'sold',
    x: t.i * S + (b.q.x0 + b.q.x1) / 2,
    y: t.j * S + (b.q.y0 + b.q.y1) / 2,
    text: price,
    full: price
      ? n > 1
        ? `${price} middle price, ${n} sold`
        : `${price}, ${when(last)}`
      : `${n} sold, price not clear`,
  };
}
// Sales of one square of a county: rows of [x, y, price in $1000, month, kind, address].
export function rows(k, list) {
  const [i, j] = k.split('_').map(Number);
  return list.map((s) => {
    const one =
      alike(list.filter((o) => Math.hypot(o[0] - s[0], o[1] - s[1]) < SAME).map((o) => ({ price: o[2], month: o[3] })))(
        { price: s[2], month: s[3] },
      ) < MANY;
    return {
      kind: 'sold',
      sale: record(s),
      x: i * S + s[0],
      y: j * S + s[1],
      text: one ? money(s[2]) : '',
      full: `${one ? money(s[2]) : 'Sold, price not clear'}, ${when(s[3])}`,
    };
  });
}
// Where labels go, nearest dot first: beside it, never on a dot that has one, clear of each other, the edges and what is in `taken`. A label stays on the side it was on.
export function arrange(points, wide, w, h, taken, most) {
  const used = [...taken],
    out = [],
    clear = (b, o, g) => b[0] >= o[2] + g || b[2] <= o[0] - g || b[1] >= o[3] + g || b[3] <= o[1] - g;
  for (const p of points) {
    if (out.length >= most) break;
    const dot = [p.x - 4, p.y - 4, p.x + 4, p.y + 4];
    if (used.some((o) => !clear(dot, o, 0))) continue;
    const a = Math.ceil(wide(p.text) / 2) + 5,
      order = p.q.side ? [p.q.side, ...SIDES] : SIDES;
    for (const side of order) {
      const u = Math.round(p.x + side[0] * (a + 6)),
        t = Math.round(p.y + side[1] * (HIGH / 2 + 6)),
        b = [u - a, t - HIGH / 2, u + a, t + HIGH / 2];
      if (b[0] < 2 || b[2] > w - 2 || b[1] < 2 || b[3] > h - 2 || used.some((o) => !clear(b, o, GAP))) continue;
      used.push(b, dot);
      p.q.side = side;
      out.push({ ...p, box: b });
      break;
    }
  }
  return out;
}
export const closest = (points, x, y, far) => {
  let best = null,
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
export function mapLabels(canvas, tiles) {
  let squares = {},
    mouse = null,
    near = [],
    spot = null;
  const made = new Map();
  const fill = () =>
    homes().then((d) => {
      squares = d.squares || {};
      spot = null;
      made.clear();
    });
  fill();
  onSource('sold', fill);
  canvas.addEventListener?.('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const b = canvas.getBoundingClientRect();
    mouse = [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height];
  });
  canvas.addEventListener?.('pointerleave', () => (mouse = null));
  const county = (k) => {
    if (!made.has(k)) made.set(k, rows(k, squares[k]));
    return made.get(k);
  };
  // Every dot of the layers that are on, within a box of metres.
  const dots = (x0, y0, x1, y1, on, far) => {
    const out = [],
      add = (q) => {
        if (q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1) out.push(q);
      };
    if (on('sold'))
      for (let i = Math.floor(x0 / S); i <= Math.floor(x1 / S); i++)
        for (let j = Math.floor(y0 / S); j <= Math.floor(y1 / S); j++)
          if (squares[i + '_' + j]) county(i + '_' + j).forEach((q) => passes(q.sale) && add(q));
    for (const t of tiles.values()) {
      const X = t.i * S,
        Y = t.j * S;
      if (X > x1 + 60 || X + S < x0 - 60 || Y > y1 + 60 || Y + S < y0 - 60) continue;
      if (on('sold'))
        for (const b of t.sold || []) {
          if (b.labelled !== version()) {
            b.labelled = version();
            b.label = building(t, b);
          }
          if (b.label) add(b.label);
        }
      if (!far)
        for (const p of t.places || []) {
          const k = p.cat && typeOf(p.cat);
          if (k && p.name && on(k) && (k !== 'civic' || isSchool(p.cat)))
            add((p.label ??= { kind: k, x: p.x, y: p.y, text: shorten(p.name), full: shorten(p.name, 40) }));
        }
    }
    return out;
  };
  return {
    draw(g, { view, w, h, v, me, on, colour, ink }) {
      if (view > 1) return;
      const px = (q) => ({ x: w / 2 + (q.x - v.x) * v.k, y: h / 2 - (q.y - v.y) * v.k, text: q.text, q }),
        shownNow = (k) => ['food', 'coffee', 'shop', 'civic', 'sold'].includes(k) && on(k);
      g.font = '600 11px ' + ink('--ui');
      g.textBaseline = 'middle';
      const wide = (t) => g.measureText(t).width;
      const put = ({ box: [a, b, c, d], q }, text, strong) => {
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
      let hot = null;
      if (mouse) {
        const x = v.x + (mouse[0] * w - w / 2) / v.k,
          y = v.y - (mouse[1] * h - h / 2) / v.k,
          r = GRAB / v.k;
        hot = closest(dots(x - r, y - r, x + r, y + r, shownNow, view > 0), x, y, r);
      }
      const taken = [[w / 2 - 9, h / 2 - 9, w / 2 + 9, h / 2 + 9]];
      if (hot) {
        const p = px(hot),
          n = Math.ceil(wide(hot.full)) + 12,
          a = Math.max(2, Math.min(w - n - 2, p.x - n / 2)),
          bad = (y) =>
            y < 2 ||
            y + HIGH + 2 > h - 2 ||
            (a < w / 2 + 9 && a + n > w / 2 - 9 && y < h / 2 + 9 && y + HIGH + 2 > h / 2 - 9),
          up = p.y - HIGH - 9,
          b = bad(up) ? p.y + 8 : up;
        hot = { q: hot, p, box: [a, b, a + n, b + HIGH + 2] };
        taken.push(hot.box);
      }
      if (!view) {
        const key = OVER_KEY.filter(shownNow).join() + version(),
          now = performance.now();
        if (!spot || key !== spot.key || Math.hypot(me.x - spot.x, me.y - spot.y) > 15 || now - spot.at > 1000) {
          spot = { key, x: me.x, y: me.y, at: now };
          const r = (Math.min(w, h) / 2 / v.k) * 1.3;
          near = OVER_KEY.some(shownNow)
            ? dots(me.x - r, me.y - r, me.x + r, me.y + r, shownNow)
                .filter((q) => q.text)
                .map((q) => [q, Math.hypot(q.x - me.x, q.y - me.y)])
                .sort((a, b) => a[1] - b[1])
                .slice(0, 150)
                .map((q) => q[0])
            : [];
        }
        if (near.length)
          for (const l of arrange(near.filter((q) => q !== hot?.q).map(px), wide, w, h, taken, w > 300 ? MOST : FEW)) {
            g.beginPath();
            g.arc(l.x, l.y, 4.5, 0, 7);
            g.strokeStyle = ink('--text');
            g.lineWidth = 1.2;
            g.stroke();
            put(l, l.text);
          }
      }
      if (hot) {
        g.beginPath();
        g.arc(hot.p.x, hot.p.y, 5, 0, 7);
        g.strokeStyle = ink('--text');
        g.lineWidth = 1.5;
        g.stroke();
        put(hot, hot.q.full, true);
      }
    },
  };
}
const OVER_KEY = ['sold', 'food', 'coffee', 'shop', 'civic'];
