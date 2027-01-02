// Where saved homes meet the game: the button on the home card, the count in the top bar, the marks on the small map, and going back to one.
// Loaded with the first card, or soon after the start for someone who has saved homes.
import { TAX, WORTH } from './homes.ts';
import type { Facts } from './homes.ts';
import type { Home, Point, Spot } from './types.ts';
import type { SavedFacts, SavedHome } from './saved.ts';
import { add, KEY, onSaved, refresh, remove, removed, reread, restore, savedHomes } from './saved.ts';
import { lookAround, onStreet, shownOf } from './nearby.ts';
import type { Go } from './nearby.ts';
import { homes as homesSold, listOf, sales } from './files.ts';
import { counties, countyAt } from './county.ts';
import { inside } from './buildings/footprint.ts';
import { FIRST, town, TOWNS } from './town.ts';
import { toLatLon, toLocal, zipAt } from './geo.ts';
import { tiles } from './world.ts';
import { S } from './tile-mesh.ts';
import { loadPrices } from './prices.ts';
import { onMap } from './minimap.ts';
import { el } from './home-parts.ts';
import { dress } from './saved-look.ts';
import { words } from './home-words.ts';
const DEG = 180 / Math.PI,
  SAME = 3, // metres the middle of a building may move when its map is built again
  FAST = 15000; // how long to wait for the map around a home
const fixed = (v: number) => +v.toFixed(6);
// walked: wait for the real walks. Without it they are in only when they are here already.
async function factsOf(q: Home, f: Facts, walked: boolean): Promise<SavedFacts> {
  const { title } = words(f),
    deal = f.rows.find((r) => r.deal)?.deal,
    row = (label: string) => f.rows.find((r) => r.label === label)?.value ?? '',
    money = (label: string) => {
      const r = f.rows.find((r) => r.label === label && r.year);
      return r ? `${r.value}, ${r.year}` : '';
    },
    look = await lookAround(...q.at);
  if (walked) await look.walked;
  const shown = shownOf(look);
  return {
    title: f.title ? title.text : '', // else it only says what it is
    about: !!f.address && !!title.why,
    kind: f.what.word ?? '',
    guess: !!f.what.guess,
    sale: deal ? { price: deal.price, month: deal.month, unit: deal.unit, doubt: !!deal.doubt } : null,
    typical: f.typical?.value ?? '',
    rent: f.typical?.rent ?? '',
    built: row('Year built'),
    beds: row('Bedrooms'),
    baths: row('Bathrooms'),
    size: row('Size'),
    lot: row('Lot'),
    worth: money(WORTH),
    tax: money(TAX),
    zip: zipAt(...q.at),
    near: shown.length ? Object.fromEntries(shown.map(([kind, far]) => [kind, Math.round(far)])) : null,
    walks:
      look.walks &&
      Object.fromEntries(
        shown.flatMap(([kind, , w]) =>
          w === undefined ? [] : [[kind, w && [Math.round(w.seconds), Math.round(w.metres)]]],
        ),
      ),
  };
}
// The county a home stands in, which need not be the one this page was opened with, or the one the rider is in. Else a town of its own.
async function placeOfHome(q: Home) {
  const code = countyAt(...q.at);
  if (!code || code === town) return { town, county: TOWNS[town].name };
  const county = await listOf(code)
    .then((i) => `${i.name}, ${i.state}`)
    .catch(() => '');
  return { town: code, county };
}
// Whether its map is part of this page now, so that going there is a ride.
export const isHere = (h: SavedHome) => (/^\d/.test(h.town) ? counties().includes(h.town) : h.town === town);
// Whether this is the building that was saved, and the same flat in it.
const isIt = (q: Home, h: SavedHome) => {
  if ((q.flat?.key ?? '') !== h.flat) return false;
  const [x, y] = toLocal(...h.at);
  return Math.hypot(x - q.at[0], y - q.at[1]) < SAME || inside(q.P, x - q.t.i * S, y - q.t.j * S);
};
export const savedOf = (q: Home) => savedHomes().find((h) => isIt(q, h));
const ICON =
  'M12 20.500C7 16.500 3.500 13.300 3.500 9.500A4.500 4.500 0 0 1 12 7.300A4.500 4.500 0 0 1 20.500 9.500C20.500 13.300 17 16.500 12 20.500z';
function heart() {
  const NS = 'http://www.w3.org/2000/svg',
    s = document.createElementNS(NS, 'svg'),
    p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', ICON);
  s.append(p);
  return s;
}
// The button on the card. know() hands it the facts once the card has all of them, which also brings a saved home up to date.
export function saveButton(q: Home) {
  let facts: Facts | null = null;
  const text = el('span'),
    button = el('button', { type: 'button', className: 'save', disabled: true }, heart(), text),
    list = el('button', {
      type: 'button',
      className: 'list',
      hidden: true,
      onclick: () => {
        document.getElementById('saves')?.click();
      },
    }),
    note = el('p', { className: 'say' }),
    rest = el('div', { className: 'keep' }, list, note);
  note.setAttribute('role', 'status');
  const draw = () => {
    const is = !!savedOf(q),
      n = savedHomes().length;
    text.textContent = is ? 'Saved' : 'Save';
    button.setAttribute('aria-label', is ? 'Saved. Take this home off your list' : 'Save this home');
    button.title = is ? 'Take it off your list' : 'Keep it in this browser, to compare later';
    button.classList.toggle('on', is);
    list.hidden = !is;
    list.textContent = n > 1 ? `Compare ${n} saved homes` : 'See your list';
  };
  const bring = (id: string, f: Facts) => {
    void factsOf(q, f, true).then((now) => refresh(id, now));
  };
  async function save(f: Facts) {
    const last = removed();
    if (last && isIt(q, last) && restore()) {
      note.textContent = 'Saved again, with your note.';
      dispatchEvent(new Event('cityhop-saved')); // for sound/live.ts
      return;
    }
    const s = onStreet(...q.at),
      [lat, lon] = toLatLon(...q.at),
      [a, b] = s ? toLatLon(s[0], s[1]) : [0, 0];
    const bad = add({
      at: [fixed(lat), fixed(lon)],
      flat: q.flat?.key ?? '',
      stand: s && [fixed(a), fixed(b), Math.round(s[2] * DEG)],
      ...(await placeOfHome(q)),
      facts: await factsOf(q, f, false),
    });
    note.textContent = bad || 'Saved in this browser only.';
    if (!bad) dispatchEvent(new Event('cityhop-saved'));
    const h = savedOf(q);
    if (h) bring(h.id, f); // the streets may still be on their way
  }
  button.onclick = () => {
    const h = savedOf(q);
    if (h) {
      remove(h.id);
      note.textContent = 'Removed. Press again to undo.';
      draw();
    } else if (facts) {
      button.disabled = true;
      void save(facts).then(() => {
        button.disabled = false;
        draw();
      });
    }
  };
  draw();
  return {
    button,
    rest,
    draw,
    know(f: Facts) {
      facts = f;
      button.disabled = false;
      const h = savedOf(q);
      if (h) bring(h.id, f);
    },
  };
}
// The link to a saved home. It names only the place in this list and not the address, and what follows # is never sent.
export const linkTo = ({ town: id, id: n }: SavedHome) => `${id === FIRST ? './' : `?town=${id}`}#saved=${n}`;
export const linked = (hash: string) => savedHomes().find((h) => h.id === /^#saved=([a-z0-9]{1,20})$/.exec(hash)?.[1]);
export function standAt({ at, stand }: SavedHome): Spot {
  return stand ? [...toLocal(stand[0], stand[1]), stand[2] / DEG] : toLocal(...at);
}
const until = async (ready: () => boolean) => {
  const end = performance.now() + FAST;
  while (!ready() && performance.now() < end) await new Promise((r) => setTimeout(r, 100));
};
let trip = 0;
interface Card {
  openAt: (x: number, y: number, flat?: string) => Promise<boolean>;
}
// Opens the card of a saved home once its square, the prices and the sales are there. Says whether a home stands there.
export async function openSaved(h: SavedHome, go: Go, card: Card) {
  const mine = ++trip,
    [x, y] = toLocal(...h.at),
    k = `${Math.floor(x / S)}_${Math.floor(y / S)}`;
  await until(() => !!tiles.get(k)?.g);
  await Promise.all([homesSold(countyAt(x, y)), loadPrices()]);
  if (sales(k)) await until(() => !!tiles.get(k)?.homes);
  if (h.flat) await until(() => !!tiles.get(k)?.soldMesh);
  if (mine !== trip) return true;
  const street = h.stand ? null : onStreet(x, y);
  if (street) go(street);
  return card.openAt(x, y, h.flat);
}
// On the small map: a small heart, like the button that saves a home. The prices there keep clear of it.
function hearts(g: CanvasRenderingContext2D, at: Point[], ink: (name: string) => string) {
  g.fillStyle = ink('text');
  g.strokeStyle = ink('panel');
  g.lineWidth = 4;
  const heart = new Path2D(ICON);
  for (const [x, y] of at) {
    g.save();
    g.translate(x - 7.5, y - 7.5);
    g.scale(0.625, 0.625);
    g.stroke(heart);
    g.fill(heart);
    g.restore();
  }
}
// Keeps the count in the top bar and the marks on the small map right.
let shown = false;
export function showSaved() {
  if (shown) return;
  shown = true;
  dress();
  const button = document.getElementById('saves'),
    count = button?.querySelector('b');
  const tell = () => {
    const n = savedHomes().length;
    if (!count) return;
    count.hidden = !n;
    count.textContent = String(n);
    // Without a saved home it would be a sign nobody knows, with an empty list behind it. index.html hides it before the first paint. Once
    // it is there it stays for this visit, so that taking the last one off the list can be undone.
    if (n && button) button.hidden = false;
    button?.setAttribute('aria-label', n ? `Saved homes, ${n}` : 'Saved homes');
  };
  onMap.draw = hearts;
  onMap.homes = () => savedHomes().map((h): Point => toLocal(...h.at));
  onSaved(tell);
  addEventListener('storage', (e) => {
    if (e.key === KEY || e.key === null) reread();
  });
  tell();
}
