// The card about one home, and the light around it in the 3D view. Loaded with the first click. homes.ts decides what it says.
// open(home) takes a building from homes.ts; openAt(x, y) finds the one at a spot, in metres, and says whether there was one.
import type { Home, Point, Rider, Vec3 } from './types.ts';
import * as T from '../vendor/three.module.min.js';
import { homes as homesSold, numbers, numbersOf, originOf } from './files.ts';
import { county, town } from './town.ts';
import { at, tiles } from './world.ts';
import { countyAt } from './county.ts';
import { S, hgt } from './tile-mesh.ts';
import { zipAt, toLatLon, toLocal } from './geo.ts';
import { recheck } from './sold-homes.ts';
import { ui } from './config.ts';
import { prices } from './prices.ts';
import { lookedUp } from './target.ts';
import { numberAt } from './addresses.ts';
import { nearbyPart } from './nearby.ts';
import type { Go } from './nearby.ts';
import { buildings, facts, hit, homeAt, homeOf, nearest, ahead, whatIs } from './homes.ts';
// Children that are empty are left out.
type Child = Node | string | false | null | undefined;
const full = (k: Child[]) => k.flatMap((c) => (c ? [c] : []));
const el = <K extends keyof HTMLElementTagNameMap>(
    t: K,
    p: Partial<HTMLElementTagNameMap[K]> = {},
    ...k: Child[]
  ): HTMLElementTagNameMap[K] => {
    const e = Object.assign(document.createElement(t), p);
    e.append(...full(k));
    return e;
  },
  LIT = '#ffd166';
// A see-through skin around the walls, and a rim along the roof and the ground that shows through what stands in front.
function glow({ t, P, top }: Home) {
  const land = { H: t.H ?? new Float32Array(1089) }, // a home is only known once its square has heights
    skin: number[] = [],
    rim: number[] = [],
    quad = (o: number[], a: Vec3, b: Vec3, c: Vec3, d: Vec3) => {
      o.push(...a, ...b, ...c, ...a, ...c, ...d);
    };
  const way = (a: Point, b: Point) => a.join() + ' ' + b.join(),
    walked = new Set(P.map((a, i) => way(a, P[(i + 1) % P.length])));
  let turn = 0;
  P.forEach(([x, y], i) => {
    const [u, v] = P[(i + 1) % P.length];
    turn += x * v - u * y;
  });
  const s = turn > 0 ? 1 : -1;
  P.forEach(([x, y], i) => {
    const [u, v] = P[(i + 1) % P.length],
      l = Math.hypot(u - x, v - y);
    if (l < 0.05 || walked.has(way([u, v], [x, y]))) return; // the cut to a courtyard is no wall
    const dx = (u - x) / l,
      dy = (v - y) / l,
      nx = dy * s,
      ny = -dx * s,
      g = hgt(land, x, y),
      h = hgt(land, u, v),
      p = (X: number, Y: number, H: number, o: number, e: number): Vec3 => [
        X + nx * o + dx * e,
        H,
        -(Y + ny * o + dy * e),
      ];
    quad(
      skin,
      p(x, y, g - 0.3, 0.2, -0.2),
      p(u, v, h - 0.3, 0.2, 0.2),
      p(u, v, top, 0.2, 0.2),
      p(x, y, top, 0.2, -0.2),
    );
    quad(
      rim,
      p(x, y, top - 0.2, 0.25, -0.25),
      p(u, v, top - 0.2, 0.25, 0.25),
      p(u, v, top + 0.25, 0.25, 0.25),
      p(x, y, top + 0.25, 0.25, -0.25),
    );
    quad(
      rim,
      p(x, y, g + 0.35, 0.2, -0.2),
      p(u, v, h + 0.35, 0.2, 0.2),
      p(u, v, h + 0.35, 1, 1),
      p(x, y, g + 0.35, 1, -1),
    );
  });
  const G = new T.Group();
  const layers: [number[], number, boolean][] = [
    [skin, 0.3, true],
    [rim, 0.85, false],
  ];
  layers.forEach(([p, opacity, depthTest], n) => {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
    const m = new T.Mesh(
      g,
      new T.MeshBasicMaterial({
        color: LIT,
        transparent: true,
        opacity,
        depthTest,
        depthWrite: false,
        side: T.DoubleSide,
      }),
    );
    m.renderOrder = 3 + n;
    G.add(m);
  });
  G.position.set(t.i * S, 0, -t.j * S);
  return G;
}
// The address a home most likely has. New York's own files have no house numbers, so it asks the county map of Manhattan.
const MANHATTAN = '36061';
// It is read off the street the front door faces: at a corner the other street may be just as close.
async function numberOf({ t, n, at: middle }: Home) {
  const door = t.doors?.[n],
    at: Point = door ? [t.i * S + door[0], t.j * S + door[1]] : middle;
  if (county) return numberAt(await numbers(countyAt(...at) ?? county), ...at);
  if (town !== 'nyc') return '';
  const [list, origin] = await Promise.all([numbersOf(MANHATTAN), originOf(MANHATTAN)]);
  return origin ? numberAt(list, ...toLocal(...toLatLon(...at), origin)) : '';
}
interface Ray {
  from: Vec3;
  way: Vec3;
}
// go moves the rider, and says what went wrong, if anything.
export function homeCard(scene: T.Scene, me: Rider, before = () => {}, go: Go = () => undefined) {
  let around: Node | null = null,
    now: Home | { id: string } | null = null, // only an id: the card is about a spot
    lit: T.Group | null = null,
    seen = new Set<string>(),
    turn = 0;
  const title = el('h2', { id: 'homet', tabIndex: -1 }),
    body = el('div', { className: 'in' }),
    box = el(
      'aside',
      { id: 'home', className: 'p', hidden: true },
      el('button', {
        type: 'button',
        className: 'x',
        textContent: '\u00d7',
        title: 'Close',
        ariaLabel: 'Close this card',
        onclick: () => {
          close();
        },
      }),
      title,
      body,
    );
  box.setAttribute('aria-labelledby', 'homet');
  box.onkeydown = box.onkeyup = (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && e.target instanceof Element && e.target.closest('button,a,summary'))
      e.stopPropagation();
  };
  document.getElementById('set')?.before(box); // Space on a button here must not fly the rocket
  addEventListener('keydown', (e) => {
    const typing = e.target instanceof Element && e.target.matches('input,select');
    if (e.key === 'Escape' && now && !typing && !document.querySelector('dialog[open]')) close();
  });
  const dark = () => {
    lit?.removeFromParent();
    lit?.traverse((o) => {
      if (!(o instanceof T.Mesh)) return;
      const g: unknown = o.geometry,
        m: unknown = o.material;
      if (g instanceof T.BufferGeometry) g.dispose();
      if (m instanceof T.Material) m.dispose();
    });
    lit = null;
  };
  function close() {
    turn++;
    now = null;
    dark();
    box.hidden = true;
    const on = document.activeElement;
    if (on instanceof HTMLElement && box.contains(on)) on.blur();
  }
  const from = (source: string, url?: string) =>
      el(
        'small',
        { className: 'src' },
        'Source: ',
        url ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', textContent: source }) : source,
      ),
    mark = (textContent = 'guess') => el('em', { textContent });
  function show(f: ReturnType<typeof facts>) {
    title.textContent = f.title;
    body.replaceChildren(
      ...full([
        f.address &&
          el(
            'p',
            { className: 'src' },
            f.guess ? mark() : f.match && mark('best match'),
            [f.note, `Source: ${f.source}`].filter(Boolean).join('. '),
          ),
        el(
          'div',
          { className: 'fact' },
          el('span', { textContent: 'Kind' }),
          el('b', {}, f.what.word, f.what.guess && mark()),
          f.what.why
            ? el('small', { textContent: `${f.what.source ?? ''}, ${f.what.why}` })
            : from(f.what.source ?? ''),
        ),
        ...f.rows.map((r) =>
          el(
            'div',
            { className: 'fact' },
            el('span', { textContent: r.label }),
            el('b', {}, r.value, r.guess && mark(r.guess)),
            r.more && el('small', { textContent: r.more }),
            from(r.source, r.url),
          ),
        ),
        f.missing && el('p', { textContent: `Not known: ${f.missing}` }),
        f.typical &&
          el(
            'div',
            { className: 'fact typical' },
            el('span', { textContent: f.typical.title }),
            el('b', {
              textContent: [f.typical.value && 'Home ' + f.typical.value, f.typical.rent && 'Rent ' + f.typical.rent]
                .filter(Boolean)
                .join(' · '),
            }),
            el('small', { textContent: 'For the whole zip code, not an estimate for this address' }),
            from(f.typical.source),
          ),
        f.links.length > 0 &&
          el(
            'nav',
            { ariaLabel: 'Listing sites' },
            ...f.links.map(([textContent, href]) =>
              el('a', { textContent, href, target: '_blank', rel: 'noopener noreferrer' }),
            ),
          ),
        around,
        el('p', { className: 'src', textContent: 'Map: \u00a9 OpenStreetMap contributors' }),
      ]),
    );
  }
  async function open(q: Home | null | undefined, focus?: boolean) {
    if (!q || whatIs(q).home === false) {
      close();
      return false;
    }
    const mine = ++turn;
    now = q;
    dark();
    around = nearbyPart(q.at, { me, go });
    scene.add((lit = glow(q)));
    before();
    const zip = zipAt(...q.at),
      found = lookedUp(),
      about = { zip, prices: ui.prices ? prices : null, asked: found?.t === q.t && found.n === q.n ? found.title : '' };
    show(facts(q, about));
    box.hidden = false;
    box.scrollTop = 0;
    if (focus) title.focus();
    // The names of the sources and the house numbers, which may also move a sale to the other side of the street.
    const sold = await homesSold(countyAt(...q.at) ?? '');
    if (sold.source) await recheck(tiles, numbers);
    const number = await numberOf(q);
    if (mine !== turn) return true;
    const same = buildings(q.t).find((b) => b.id === q.id) || q;
    now = same;
    show(facts(same, { ...about, sold, number }));
    return true;
  }
  const under = (ray: Ray) => {
    const q = hit(ray.from, ray.way, at);
    return q && whatIs(q).home !== false ? q : null;
  };
  // Only what is nearby, from where the rider is.
  const spot = () => {
    turn++;
    dark();
    before();
    now = { id: '' };
    title.textContent = 'Around this spot';
    body.replaceChildren(nearbyPart([me.x, me.y], { me, go, open: true }));
    box.hidden = false;
    box.scrollTop = 0;
    title.focus();
  };
  return {
    open,
    spot,
    close,
    shown: () => now,
    under,
    tap: (ray: Ray) => open(under(ray)),
    openOutline: (P: Point[]) => open(homeOf(P)),
    openAt: (x: number, y: number) => open(homeAt(x, y)),
    // The closest home, for the keyboard. Asked again while a card is open, it goes on to the next one. A rider
    // who stands still turns to face it.
    nearest() {
      if (!now) seen = new Set();
      const l = now ? null : lookedUp(),
        sought = l && buildings(l.t).find((b) => b.n === l.n);
      let q =
        sought && ahead(sought, me) && Math.hypot(sought.at[0] - me.x, sought.at[1] - me.y) < 90
          ? sought
          : nearest(me, seen);
      if (!q && seen.size) {
        seen = new Set();
        q = nearest(me, seen);
      }
      if (q) {
        seen.add(q.id);
        if (!ahead(q, me) && Math.abs(me.v) < 1) me.a = Math.atan2(q.at[0] - me.x, q.at[1] - me.y);
      }
      return open(q, true);
    },
  };
}
