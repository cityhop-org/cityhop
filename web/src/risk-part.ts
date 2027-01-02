// One line about floods and wildfire on the card of a home, and below it, after a click, what they mean, which map says so and how old that
// is. As high before the answer as after it, so nothing on the card moves. Words follow FEMA and the Forest Service: see
// docs/flood-and-fire.md.
import type { Point } from './types.ts';
import type { FireMap, FloodMap, Got } from './risk-files.ts';
import { countyAt } from './county.ts';
import { toLatLon } from './geo.ts';
import { away, el, opener } from './home-parts.ts';
import { fire, fireAt, flood, floodAt } from './risk-files.ts';
import { COMPARED, FIRE, MEANS, isHigh } from './risk-kinds.ts';
import { riskLines } from './risk-words.ts';
// The same line as "Around here" in people-part.ts, which comes after it: its button ends before the X of the card, its arrow stands in front.
// The card was full before. So where the window is low, and only then, its other parts stand closer together.
const CSS = `#home #homerisk{margin:0;padding:0;border:0}#homerisk>button{position:relative;isolation:isolate;display:flex;align-items:center;width:calc(100% - 44px);min-height:26px;padding:3px 0 3px 18px;border:0;border-radius:0;background:none;color:var(--text);font:13px/20px var(--ui);letter-spacing:0;text-align:left;text-transform:none}#home #homerisk:not([hidden])+#homepeople[hidden]+.near{margin-top:3px}#homerisk>button::before{content:"";position:absolute;inset:0 -44px 0 0;z-index:-1;pointer-events:none}#homerisk>:is(button:hover,[aria-expanded=true])::before{background:color-mix(in srgb,var(--text) 8%,transparent)}#homerisk>button:focus-visible{outline-offset:-2px}#homerisk .says{flex:1;min-width:0;height:20px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#homerisk .turn{position:absolute;left:6px;top:calc(50% - 6px);width:6px;height:6px;margin:0}#home #homerisk [aria-expanded=true] .turn{top:calc(50% - 2px);margin:0}#home .more-risk{padding:8px 18px 10px;font-size:13px;color:var(--muted)}#home .more-risk p+p{margin-top:4px}#home .more-risk b{color:var(--text);font-weight:600}@media(max-width:700px){#homerisk>button{min-height:40px}}@media(max-height:780px) and (min-width:701px){#home .in:has(#homerisk:not([hidden])){& header{padding-top:9px}& .cost{padding-top:8px}& .facts{padding-top:4px}& #homeschool{margin-top:6px}& #homeschool>button{min-height:44px;padding-block:2px}}}`;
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
type More = (Node | string)[][];
function aboutFlood(got: Got<FloodMap>, at: Point, link: Node): More {
  if (got === 'none')
    return [['We have no flood map of this county yet. That says nothing about the risk. Look at ', link, '.']];
  if (got === 'lost') return [['The flood map did not come. Look at ', link, '.']];
  const { map } = got,
    q = floodAt(map, at),
    [, long] = MEANS[q.kind],
    none = map.mapped === 'none';
  const other = q.near && q.near.name !== q.name && (isHigh(q.near.kind) || !isHigh(q.kind)) ? q.near : null;
  return [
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
  ];
}
function aboutFire(got: Got<FireMap>, at: Point): More {
  const link = away('wildfirerisk.org', 'https://wildfirerisk.org/explore/');
  if (got === 'none')
    return [['We have no wildfire map of this county yet. That says nothing about the risk. Look at ', link, '.']];
  if (got === 'lost') return [['The wildfire map did not come. Look at ', link, '.']];
  const { map } = got,
    q = fireAt(map, at);
  if (!q) return [['The map has no number for this spot. That says nothing about the risk. Look at ', link, '.']];
  const word = FIRE[q.level],
    worse = FIRE[q.worst];
  return [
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
  ];
}
const zoneAt = (d: FloodMap, at: Point) => (d.mapped === 'none' ? 'no map' : floodAt(d, at));
export function riskPart(at: Point) {
  if (!worn) document.head.append(el('style', { textContent: CSS }));
  worn = true;
  const says = el('span', { className: 'says', textContent: 'Flood and wildfire\u2026' }),
    more = el('div', { className: 'more-risk', id: `risk-of${++count}` }),
    button = el('button', { type: 'button', disabled: true }, el('span', { className: 'turn' }), says),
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
    const zone = typeof water === 'string' ? water : zoneAt(water.map, at),
      burns = typeof flames === 'string' ? flames : fireAt(flames.map, at);
    for (const words of riskLines(zone, burns)) {
      says.textContent = words;
      if (says.scrollWidth <= says.clientWidth) break;
    }
    more.append(
      p(el('b', { textContent: 'Flood' })),
      ...aboutFlood(water, at, official(toLatLon(...at))).map((m) => p(...m)),
      p(el('b', { textContent: 'Wildfire' })),
      ...aboutFire(flames, at).map((m) => p(...m)),
      p('This is information, not a promise and not advice. Ask the city and an insurer before you decide.'),
    );
    button.disabled = false;
  };
  void fill();
  return root;
}
