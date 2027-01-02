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
const CSS = `#home .drives .name{flex:0 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#home .drives .sub{flex:1 0 auto;text-align:right;white-space:nowrap}#home .drives .min{min-width:0;font-variant-numeric:tabular-nums}`;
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
      {},
      el(
        'a',
        {
          href: mapLink(at, p.at),
          target: '_blank',
          rel: 'noopener noreferrer',
          title: `${p.title}, ${p.sub}. Live traffic: opens Google Maps, which then learns this home and ${p.name}`,
        },
        icon('drive'),
        el('span', { className: 'name', textContent: p.name }),
        el('span', { className: 'sub', textContent: more.replace(/ min$/, '') }),
        time,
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
