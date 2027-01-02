// The schools of a home, as a part of its card: its district, and below that the schools it is zoned for where somebody publishes zones. Two
// lines, and a click opens the rest. It is as high before the answer as after it, so nothing on the card moves when the names come.
import type { Point } from './types.ts';
import type { Districts } from './districts.ts';
import type { Zones } from './school-zones.ts';
import { countyAt } from './county.ts';
import { distance, districts, hasDistricts, served, words } from './districts.ts';
import { away, el, opener } from './home-parts.ts';
import { brief, hasZones, zonedFor, zones } from './school-zones.ts';
const CSS = `#home #homeschool{padding:0}#homeschool>button{display:block;width:100%;min-height:54px;padding:7px 18px;border:0;border-radius:0;background:none;color:var(--text);font:14px/20px var(--ui);letter-spacing:0;text-align:left;text-transform:none}#homeschool>button:hover,#homeschool>[aria-expanded=true]{background:color-mix(in srgb,var(--text) 8%,transparent)}#homeschool>button:focus-visible{outline-offset:-2px}#homeschool .line{display:flex;height:20px}#homeschool .line+.line{font-size:13px;color:var(--muted)}#homeschool .line>:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#homeschool :is(.turn,.close){flex:none}#homeschool .turn{margin:5px 2px 0 auto}#home #homeschool [aria-expanded=true] .turn{margin:9px 2px 0 auto}#homeschool .line+.line>:first-child{margin-right:10px}#homeschool .close{margin-right:12px;text-decoration:underline dotted;text-underline-offset:3px}#home .more-schools{padding:8px 18px 10px;font-size:13px;color:var(--muted)}#home .more-schools p+p{margin-top:4px}#home .more-schools dl{display:grid;grid-auto-flow:row;grid-template-columns:84px minmax(0,1fr);gap:0;margin-bottom:4px}#home .more-schools dt{font:13px/20px var(--ui);letter-spacing:0;text-transform:none}#home .more-schools dd{font:14px/20px var(--ui);letter-spacing:0;color:var(--text)}`;
const UNKNOWN = 'Not known';
let worn = false,
  count = 0;
const p = (textContent: string) => el('p', { textContent });
// What opens below the two lines about the zones. none: what to say where there are none.
function aboutZones(d: Zones | null, [x, y]: Point): Node[] {
  if (!d) return [p('The school zones did not come. Ask the district which schools serve this address.')];
  const z = zonedFor(d, x, y),
    source = el(
      'p',
      {},
      'School zones: ',
      away(d.source, d.url),
      ', ',
      away('terms', d.licence_url),
      '. Borders made simpler by up to 16 ft.',
    );
  if (!z.known) return [p('No school zone on record here: ask the district.'), source];
  return [
    el(
      'dl',
      {},
      ...z.lines.flatMap((l) => [
        el('dt', { textContent: l.level }),
        el('dd', { textContent: l.full ? l.full : UNKNOWN }),
      ]),
    ),
    p(`Zoned schools, ${d.year}. Ask the district to be sure.`),
    ...(z.other
      ? [
          p(
            `The zone of ${z.other.place.name} starts about ${distance(z.other.far)} ${z.other.way}. This close to a border, ask the district.`,
          ),
        ]
      : []),
    p(`A zone is not the whole story. ${d.note}`),
    source,
    ...(d.must_say ? [p(d.must_say)] : []),
  ];
}
function aboutDistrict(d: Districts | null, [x, y]: Point) {
  const s = d && served(d, x, y);
  if (!d || !s?.own.length) return { first: '', second: '', near: false, more: [] };
  const w = words(s, d.year);
  return {
    first: w.lines[0],
    second: w.lines[1],
    near: !!s.other,
    more: [p(w.more), el('p', {}, `${w.title}: `, away(d.source, d.url), `, school year ${d.year}.`)],
  };
}
export function schoolPart(at: Point) {
  if (!worn) document.head.append(el('style', { textContent: CSS }));
  worn = true;
  const first = el('span', { textContent: 'Looking\u2026' }),
    second = el('span', { textContent: '\u00a0' }),
    close = el('span', { className: 'close', textContent: 'near a border', hidden: true }),
    more = el('div', { className: 'more-schools', id: `schools-of${++count}` }),
    button = el(
      'button',
      { type: 'button', disabled: true },
      el('span', { className: 'line' }, first),
      el('span', { className: 'line' }, second, close, el('span', { className: 'turn' })),
    ),
    root = el('section', { className: 'near', id: 'homeschool', ariaLabel: 'Schools of this address' }, button, more);
  opener(button, more, (open) => {
    if (!open) return;
    more.scrollIntoView({ block: 'nearest' });
    button.scrollIntoView({ block: 'nearest' }); // it may be longer than the card, and then its start counts
  })(false);
  const fill = async () => {
    const code = countyAt(...at),
      // Known from the list of files, before the card is painted. What nobody has is left out of a card.
      [some, zoned] = await Promise.all([hasDistricts(code), hasZones(code)]);
    if (!some && !zoned) {
      root.hidden = true;
      return;
    }
    const [all, map] = await Promise.all([districts(code), zoned ? zones(code) : null]),
      d = aboutDistrict(all, at),
      z = map && zonedFor(map, ...at),
      names = z ? brief(z) : '';
    first.textContent = first.title = d.first || 'School district not known';
    second.textContent = second.title = names || d.second || '\u00a0';
    if (names) second.prepend(el('span', { className: 'sr', textContent: 'Zoned for ' }));
    close.hidden = !(names && (z?.other ?? d.near));
    // Where the names need the room, the card's mark for what is not certain.
    if (second.scrollWidth > second.clientWidth)
      close.replaceChildren('~', el('span', { className: 'sr', textContent: ' near a border' }));
    more.append(...(zoned ? aboutZones(map, at) : []), ...d.more);
    button.disabled = !more.childElementCount;
  };
  void fill();
  return root;
}
