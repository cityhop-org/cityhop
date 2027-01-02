// Where you are, in words: the line at the bottom (place-line.ts), and a large message when you come into a city, a county or a state
// (arrival.ts). where.ts decides where that is, crossing.ts when it is worth a message. Loaded some seconds after the first picture.
import type { Rider } from './types.ts';
import { arrival } from './arrival.ts';
import { ui } from './config.ts';
import { crossing } from './crossing.ts';
import { el } from './element.ts';
import { CSS } from './place-look.ts';
import { placeLine } from './place-line.ts';
import { namesOf, partsOf } from './place-words.ts';
import { dollars, prices } from './prices.ts';
import { on } from './sources.ts';
import { whereabouts } from './where.ts';
const FAST = 90, // metres a second. Above it zip codes and schools would fly by, so the line leaves them out
  SLOW = 65,
  CALM = 1000; // ms below that before they are back
// What homes cost where the rider is. A zip code is the smallest area whose price we have from one source everywhere.
export function typical(zip: string | undefined) {
  if (!zip || !prices || !ui.prices || !on('prices') || !Object.hasOwn(prices.zips, zip)) return '';
  const { value, rent } = prices.zips[zip],
    all = [value ? `homes ~${dollars(value)}` : '', rent ? `rent ~${dollars(rent)}/mo` : ''].filter(Boolean);
  return all.length ? `Zip ${zip}: ${all.join(', ')}` : '';
}
export function newPlace() {
  document.head.append(el('style', { textContent: CSS }));
  const heard = el('div', { id: 'heard', role: 'status' });
  document.body.append(heard);
  const line = placeLine(),
    big = arrival(),
    where = whereabouts(),
    news = crossing();
  let calm = 0;
  // A few times a second.
  return (me: Rider) => {
    const t = performance.now(),
      speed = Math.abs(me.v),
      here = where(me, line.has('school')),
      fact = typical(here.zip?.name);
    if (speed > FAST || (speed > SLOW && t < calm)) calm = t + CALM;
    const slow = t >= calm;
    line.show(partsOf(here, fact, slow));
    const m = news(namesOf(here, slow), here.short, here.jumped);
    if (here.jumped) big.hide();
    if (!m || ui.entering === 'none') return;
    heard.textContent = [m.text, m.large ? fact : ''].filter(Boolean).join('. ');
    if (m.large && ui.entering !== 'line') big.show(m, fact);
  };
}
