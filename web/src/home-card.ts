// The card about one home, and the light around it in the 3D view. Loaded with the first click. homes.js decides what it says.
// open(home) takes a building from homes.js; openAt(x, y) finds the one at a spot, in metres, and says whether there was one.
import * as T from '../vendor/three.module.min.js';
import { homes as homesSold, numbers, numbersOf, originOf } from './files.js';
import { county, town } from './town.js';
import { at, tiles } from './world.js';
import { S, hgt } from './tile-mesh.js';
import { zipAt, toLatLon, toLocal } from './geo.js';
import { recheck } from './sold-homes.js';
import { ui } from './config.js';
import { prices } from './prices.js';
import { lookedUp } from './target.js';
import { numberAt } from './addresses.js';
import { nearbyPart } from './nearby.js';
import { buildings, facts, hit, homeAt, homeOf, nearest, ahead, whatIs } from './homes.js';
const el = (t, p = {}, ...k) => {
    const e = Object.assign(document.createElement(t), p);
    e.append(...k.filter(Boolean));
    return e;
  },
  LIT = '#ffd166';
// A see-through skin around the walls, and a rim along the roof and the ground that shows through what stands in front.
function glow({ t, P, top }) {
  const skin = [],
    rim = [],
    quad = (o, a, b, c, d) => o.push(...a, ...b, ...c, ...a, ...c, ...d);
  const way = (a, b) => a.join() + ' ' + b.join(),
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
      g = hgt(t, x, y),
      h = hgt(t, u, v),
      p = (X, Y, H, o, e) => [X + nx * o + dx * e, H, -(Y + ny * o + dy * e)];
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
  [
    [skin, 0.3, true],
    [rim, 0.85, false],
  ].forEach(([p, opacity, depthTest], n) => {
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
async function numberOf({ t, n, at: middle }) {
  const door = t.doors?.[n],
    at = door ? [t.i * S + door[0], t.j * S + door[1]] : middle;
  if (county) return numberAt(await numbers(), ...at);
  if (town !== 'nyc') return '';
  const [list, origin] = await Promise.all([numbersOf(MANHATTAN), originOf(MANHATTAN)]);
  return origin ? numberAt(list, ...toLocal(...toLatLon(...at), origin)) : '';
}
export function homeCard(scene, me, before = () => {}, go = () => {}) {
  let around = null,
    now = null,
    lit = null,
    seen = new Set(),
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
        onclick: () => close(),
      }),
      title,
      body,
    );
  box.setAttribute('aria-labelledby', 'homet');
  box.onkeydown = box.onkeyup = (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && e.target.closest('button,a,summary')) e.stopPropagation();
  };
  document.getElementById('set').before(box); // Space on a button here must not fly the rocket
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && now && !e.target.matches?.('input,select') && !document.querySelector('dialog[open]'))
      close();
  });
  const dark = () => {
    lit?.removeFromParent();
    lit?.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    lit = null;
  };
  function close() {
    turn++;
    now = null;
    dark();
    box.hidden = true;
    if (box.contains(document.activeElement)) document.activeElement.blur();
  }
  const from = (source, url) =>
      el(
        'small',
        { className: 'src' },
        'Source: ',
        url ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', textContent: source }) : source,
      ),
    mark = (textContent = 'guess') => el('em', { textContent });
  function show(f) {
    title.textContent = f.title;
    body.replaceChildren(
      ...[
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
          f.what.why ? el('small', { textContent: `${f.what.source}, ${f.what.why}` }) : from(f.what.source),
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
        f.links.length &&
          el(
            'nav',
            { ariaLabel: 'Listing sites' },
            ...f.links.map(([textContent, href]) =>
              el('a', { textContent, href, target: '_blank', rel: 'noopener noreferrer' }),
            ),
          ),
        around,
        el('p', { className: 'src', textContent: 'Map: \u00a9 OpenStreetMap contributors' }),
      ].filter(Boolean),
    );
  }
  async function open(q, focus) {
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
    const sold = await homesSold();
    if (sold.source) await recheck(tiles, numbers);
    const number = await numberOf(q);
    if (mine !== turn) return true;
    now = buildings(q.t).find((b) => b.id === q.id) || q;
    show(facts(now, { ...about, sold, number }));
    return true;
  }
  const under = (ray) => {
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
    tap: (ray) => open(under(ray)),
    openOutline: (P) => open(homeOf(P)),
    openAt: (x, y) => open(homeAt(x, y)),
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
