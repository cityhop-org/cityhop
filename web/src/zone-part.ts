// Which schools a home is zoned for, as a part of its card. Only where somebody publishes zones, which is known from the list of files. Then it has
// three lines and a note from the start, so nothing on the card moves when the names come.
import type { Point } from './types.ts';
import { countyAt } from './county.ts';
import { distance } from './districts.ts';
import { away, opener } from './home-parts.ts';
import { el } from './element.ts';
import { LEVELS, hasZones, zonedFor, zones } from './school-zones.ts';
const CSS = `#home .zones{grid-auto-flow:row;grid-template-columns:84px minmax(0,1fr);margin:0;padding:0 18px;gap:0}#home .zones dt{font:13px/20px var(--ui);letter-spacing:0;text-transform:none}#home .zones dd{font:14px/20px var(--ui);letter-spacing:0;height:20px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#home #homedistrict:has(+#homezone:not([hidden])){padding-bottom:0}#home #homezone{margin-top:0;border:0}#home .zone-note .district{font-size:13px;color:var(--muted)}`;
const UNKNOWN = 'Not known';
let worn = false,
  count = 0;
export function zonePart([x, y]: Point) {
  if (!worn) document.head.append(el('style', { textContent: CSS }));
  worn = true;
  const cells = LEVELS.map(() => el('dd', { textContent: '\u2026' })),
    note = el('p', { className: 'district', textContent: '\u00a0' }),
    button = el('button', { type: 'button', className: 'beside', hidden: true }),
    more = el('div', { className: 'more-district', id: `zone${++count}` }),
    rows = el('dl', { className: 'zones' }, ...LEVELS.flatMap((l, n) => [el('dt', { textContent: l }), cells[n]])),
    root = el(
      'section',
      { className: 'near', id: 'homezone', hidden: true },
      el('div', { className: 'top' }, el('h3', { textContent: 'Zoned for' }), button),
      rows,
      el('div', { className: 'zone-note' }, note),
      more,
    );
  opener(button, more)(false);
  const fill = async () => {
    const code = countyAt(x, y);
    // Known before the card is painted.
    if (!(await hasZones(code))) return;
    root.hidden = false;
    const d = await zones(code),
      z = d && zonedFor(d, x, y);
    if (!d || !z?.known) {
      for (const c of cells) c.textContent = UNKNOWN;
      note.textContent = d ? 'No zone on record here: ask the district' : 'The zones did not come. Ask the district';
      return;
    }
    z.lines.forEach(({ text, full }, n) => {
      cells[n].textContent = text || UNKNOWN;
      cells[n].title = full || UNKNOWN;
    });
    note.textContent = `${d.year}. Ask the district to be sure`;
    button.textContent = z.other ? `Another ${distance(z.other.far)} ${z.other.way}` : 'About';
    button.hidden = false;
    more.append(
      el('p', { textContent: z.lines.flatMap((l) => (l.full ? [`${l.level}: ${l.full}.`] : [])).join(' ') }),
      ...(z.other
        ? [
            el('p', {
              textContent: `The zone of ${z.other.place.name} starts about ${distance(z.other.far)} ${z.other.way}. This close to a border, ask the district.`,
            }),
          ]
        : []),
      el('p', {
        textContent: `A zone is not the whole story. ${d.note} Zones change, and this map is from the school year ${d.year}.`,
      }),
      el(
        'p',
        {},
        'Source: ',
        away(d.source, d.url),
        ', ',
        away('terms', d.licence_url),
        '. Borders made simpler by up to 16 ft.',
      ),
      ...(d.must_say ? [el('p', { textContent: d.must_say })] : []),
    );
  };
  void fill();
  return root;
}
