// The part of the home card that says how long it takes by car to someone's own places. Loaded with the first card for someone who has
// entered one, else with the click that wants to. my-places.ts keeps them, trips.ts works the times out.
import type { Place } from './drive.ts';
import { el, estimate } from './home-parts.ts';
import { icon } from './home-icons.ts';
import { myPlaces } from './my-places.ts';
import type { MyPlace } from './my-places.ts';
import { tripNow, tripTo } from './trips.ts';
import type { Trip } from './drive-words.ts';
import { ABOUT, aboutRush, mapLink, PRIVATE, wordsOf } from './drive-words.ts';
const CSS = `#home .near .drives li{display:grid;grid-template-columns:18px minmax(0,1fr) auto;gap:0 12px;padding:7px 18px}#home .near .drives svg{grid-row:1/3}#home .drives .min{font-variant-numeric:tabular-nums}#home .drives .sub{grid-column:2/-1;display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 12px;min-height:20px}#home .drives .sub a{color:inherit;text-underline-offset:3px;position:relative}#home .drives .sub a::after{content:'';position:absolute;inset:-12px -6px}`;
let worn = false;
const spoken = (min: string) => min.replace(/ min$/, ' minutes').replace(/ h\b/, ' hours');
// home: where it stands. open: the button that opens the panel for the places.
export function driveParts(home: Place, open: HTMLElement): Node[] {
  if (!worn) document.head.append(el('style', { textContent: CSS }));
  worn = true;
  const { at } = home,
    list = el('ul', { className: 'drives' }),
    rush = el('span'),
    [mark, note] = estimate('Time by car', `${ABOUT} `, 'without traffic');
  note?.append(rush, PRIVATE);
  const row = (p: MyPlace, trip: Trip) => {
    const { big, more } = wordsOf(trip),
      time = el('span', { className: 'min', textContent: big });
    if (/\d/.test(big)) {
      time.setAttribute('role', 'img');
      time.setAttribute('aria-label', `${spoken(big)} by car without traffic`);
    }
    return el(
      'li',
      { title: `${p.title}, ${p.sub}` },
      icon('drive'),
      el('span', { className: 'name', textContent: p.name }),
      time,
      el(
        'span',
        { className: 'sub' },
        el('span', { textContent: more }),
        el('a', {
          href: mapLink(at, p.at),
          target: '_blank',
          rel: 'noopener noreferrer',
          textContent: 'Live traffic',
          title: `Opens Google Maps, which then learns this home and ${p.name}`,
        }),
      ),
    );
  };
  const draw = () => {
    const trips = myPlaces().map((p) => tripNow(home, p)),
      area = trips.find((t) => t.rush)?.rush;
    rush.textContent = area ? `${aboutRush(area)} ` : '';
    list.replaceChildren(...myPlaces().map((p, n) => row(p, trips[n])));
  };
  draw();
  for (const p of myPlaces()) void tripTo(home, p).then(draw);
  const parts = [el('div', { className: 'top' }, el('h3', { textContent: 'By car' }), mark), note, list, open];
  return parts.flatMap((p) => p ?? []);
}
