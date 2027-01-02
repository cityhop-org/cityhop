// Two short lines about floods and wildfire on the card of a home, and below them, after a click, what they mean, which map says so and how
// old that is. As high before the answer as after it, so nothing on the card moves. Words follow FEMA and the Forest Service: see
// docs/flood-and-fire.md.
import type { Point } from './types.ts';
import type { FireMap, FloodMap, Got } from './risk-files.ts';
import { countyAt } from './county.ts';
import { toLatLon } from './geo.ts';
import { away, el, opener } from './home-parts.ts';
import { fire, fireAt, flood, floodAt } from './risk-files.ts';
import { COMPARED, FIRE, MEANS, isHigh } from './risk-kinds.ts';
// The card was full without these lines. So where the window is low, and only then, its parts stand closer together.
const LOW = `@media(max-height:780px) and (min-width:701px){#home .in:has(#homerisk:not([hidden])){& .cost{padding-top:8px}& .facts{padding-top:6px}& .near{margin-top:6px;padding-bottom:2px}& :is(#homeschool,#homerisk)>button{min-height:46px;padding-block:3px}& #homerisk{margin-top:0}}}`;
const CSS = `#home #homerisk{padding:0}#homerisk>button{display:flex;align-items:flex-start;width:100%;min-height:54px;padding:7px 18px;border:0;border-radius:0;background:none;color:var(--text);font:14px/20px var(--ui);letter-spacing:0;text-align:left;text-transform:none}#homerisk>button:hover,#homerisk>[aria-expanded=true]{background:color-mix(in srgb,var(--text) 8%,transparent)}#homerisk>button:focus-visible{outline-offset:-2px}#homerisk .says{flex:1;min-width:0}#homerisk .says>span{display:block;min-height:20px;white-space:nowrap}#homerisk .turn{flex:none;margin:5px 2px 0 8px}#home #homerisk [aria-expanded=true] .turn{margin:9px 2px 0 8px}#home #homeschool:not([hidden])+#homerisk{margin-top:0}#home .more-risk{padding:8px 18px 10px;font-size:13px;color:var(--muted)}#home .more-risk p+p{margin-top:4px}#home .more-risk b{color:var(--text);font-weight:600}`;
let worn = false,
  count = 0;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (d: string) => {
  const [y, m, n] = d.split('-').map(Number);
  return `${MONTHS[m - 1] ?? ''} ${n}, ${y}`;
};
const p = (...k: (Node | string)[]) => el('p', {}, ...k);
// FEMA's own map at this spot.
const official = ([lat, lon]: Point) =>
  away(
    'FEMA\u2019s official map',
    `https://msc.fema.gov/portal/search?AddressQuery=${lat.toFixed(5)}%2C${lon.toFixed(5)}`,
  );
export interface Told {
  line: string; // at most 33 letters, or it does not fit
  more: (Node | string)[][];
}
export function aboutFlood(got: Got<FloodMap>, at: Point, link: Node): Told {
  if (got === 'none')
    return {
      line: 'Flood zone: no data yet',
      more: [['We have no flood map of this county yet. That says nothing about the risk. Look at ', link, '.']],
    };
  if (got === 'lost')
    return {
      line: 'Flood zone: did not load',
      more: [['The flood map did not come. Look at ', link, '.']],
    };
  const { map } = got,
    q = floodAt(map, at),
    [short, long] = MEANS[q.kind],
    none = map.mapped === 'none';
  const other = q.near && q.near.name !== q.name && (isHigh(q.near.kind) || !isHigh(q.kind)) ? q.near : null,
    says = other && isHigh(other.kind) && !isHigh(q.kind) ? `, near ${other.name}` : `: ${short}`;
  return {
    line: q.name ? `Flood zone ${q.name}${says}` : `Flood zone: ${none ? 'no digital map' : short}`,
    more: [
      [
        none
          ? 'FEMA has no digital flood map of this county, at most one on paper. That says nothing about the risk.'
          : long,
      ],
      ...(other
        ? [
            [
              `Zone ${other.name} (${MEANS[other.kind][0]}) starts about ${Math.max(10, Math.round((other.far * 3.281) / 10) * 10)} ft away. Lines on these maps can be off by that much.`,
            ],
          ]
        : []),
      ['Homes outside a flood zone flood too, and a zone says nothing about heavy rain or a blocked drain.'],
      [
        'Source: ',
        away(map.source, map.url),
        `, as of ${day(map.published)}. Newer maps, and the one that counts: `,
        link,
        '.',
      ],
    ],
  };
}
export function aboutFire(got: Got<FireMap>, at: Point): Told {
  const link = away('wildfirerisk.org', 'https://wildfirerisk.org/explore/');
  if (got === 'none')
    return {
      line: 'Wildfire: no data yet',
      more: [['We have no wildfire map of this county yet. That says nothing about the risk. Look at ', link, '.']],
    };
  if (got === 'lost')
    return {
      line: 'Wildfire: did not load',
      more: [['The wildfire map did not come. Look at ', link, '.']],
    };
  const { map } = got,
    q = fireAt(map, at);
  if (!q)
    return {
      line: 'Wildfire: no data here',
      more: [['The map has no number for this spot. That says nothing about the risk. Look at ', link, '.']],
    };
  const word = FIRE[q.level],
    worse = FIRE[q.worst];
  return {
    line: `Wildfire: ${word}${worse === word ? '' : ` to ${worse}`}`,
    more: [
      [COMPARED[q.level], ...(worse === word ? [] : [` Within half a mile it is ${worse}.`])],
      [
        'This is an average of some 800 ft around, for any house that could stand there. The Forest Service says its map is not made for single homes: the building and the plants right around it matter most.',
      ],
      [
        'Source: ',
        away(map.source, map.url),
        ` (${map.made}), for the land as it was at the end of ${map.land}. Look it up: `,
        link,
        '.',
      ],
    ],
  };
}
export function riskPart(at: Point) {
  if (!worn) document.head.append(el('style', { textContent: CSS + LOW }));
  worn = true;
  const flooded = el('span', { textContent: 'Flood and wildfire risk\u2026' }),
    burned = el('span'),
    more = el('div', { className: 'more-risk', id: `risk-of${++count}` }),
    button = el(
      'button',
      { type: 'button', disabled: true },
      el('span', { className: 'says' }, flooded, burned),
      el('span', { className: 'turn' }),
    ),
    root = el('section', { className: 'near', id: 'homerisk', ariaLabel: 'Flood and wildfire risk' }, button, more);
  opener(button, more, (open) => {
    if (!open) return;
    more.scrollIntoView({ block: 'nearest' });
    button.scrollIntoView({ block: 'nearest' });
  })(false);
  const fill = async () => {
    const code = countyAt(...at),
      [water, flames] = await Promise.all([flood(code), fire(code)]);
    if (water === 'none' && flames === 'none') {
      root.hidden = true; // nothing is known of this county: as for other parts of the card, no line
      return;
    }
    const a = aboutFlood(water, at, official(toLatLon(...at))),
      b = aboutFire(flames, at);
    flooded.textContent = a.line;
    burned.textContent = b.line;
    more.append(
      ...[a, b].flatMap((t, i) => [
        p(el('b', { textContent: i ? 'Wildfire' : 'Flood' })),
        ...t.more.map((m) => p(...m)),
      ]),
      p('This is information, not a promise and not advice. Ask the city and an insurer before you decide.'),
    );
    button.disabled = false;
  };
  void fill();
  return root;
}
