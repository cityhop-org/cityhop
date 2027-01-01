// The "Finding an address" tab of the "How it works" window: how house numbers are collected and stored, and a lookup you can watch.
import type { Houses } from './formats.ts';
import { isUsPlaces } from './formats.ts';
import { figure, part } from './howdata.ts';
import { addressIndex, exactHits, parse, start, streetKey } from './addresses.ts';
import type { Asked } from './addresses.ts';
import type { Found } from './search.ts';
import { suggest } from './streets.ts';
import { gz, net } from './net.ts';
import { exactOf, numbersOf, streetPiece } from './files.ts';
const el = <K extends keyof HTMLElementTagNameMap>(
  t: K,
  p: Partial<HTMLElementTagNameMap[K]> = {},
  ...k: (Node | string)[]
): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(t), p);
  e.append(...k);
  return e;
};
// The piece of street that holds a number: {low, high, share, right}, share being how far along it the house stands.
export function blockOf(list: Houses[], number: number, street: string, zip: string) {
  for (const [name, z, p] of list) {
    if (z !== zip || streetKey(name) !== streetKey(street)) continue;
    for (let i = 0; i < p.length; i += 7) {
      const a = p[i],
        step = p[i + 1],
        b = a + step;
      if (number < Math.min(a, b) || number > Math.max(a, b) || ((number - a) % 2 && step % 2 === 0)) continue;
      return { low: Math.min(a, b), high: Math.max(a, b), share: step ? (number - a) / step : 0.5, right: !!p[i + 2] };
    }
  }
  return null;
}
const kb = (n: number) => (n ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : 'already in your browser');
function live() {
  const out = el('ol', { className: 'find' }),
    box = el('input', { value: '3003 Caminito Arenoso', autocomplete: 'off', maxLength: 80 }),
    form = el(
      'form',
      { className: 'try' },
      el('label', {}, 'An address, without the town ', box),
      el('button', { type: 'submit', textContent: 'Look it up' }),
    );
  box.onkeydown = (e) => {
    e.stopPropagation();
  };
  const step = (title: string, text: string) => {
      out.append(el('li', {}, el('b', { textContent: title }), ' ', text));
    },
    cost = async <R>(f: () => Promise<R>): Promise<[R, string]> => {
      const b = net.bytes,
        t = performance.now(),
        r = await f();
      return [r, `${kb(net.bytes - b)}, ${Math.max(1, Math.round(performance.now() - t))} ms`];
    };
  let turn = 0;
  // The last two steps: the block in the list of the county, and the spot along it.
  const showBlock = (list: Houses[], number: number, r: Found, ask: string) => {
    const b = blockOf(list, number, r.title.replace(/^\d+ /, ''), r.sub.slice(0, 5));
    if (!b || !addressIndex(list)(ask, { x: 0, y: 0 })[0]) {
      step('That number falls in a gap.', 'The street is there, but none of its blocks has this number.');
      return;
    }
    step(
      `Find the block, ${b.low} to ${b.high}.`,
      `${number} is ${Math.round(b.share * 100)}% of the way along, on the ${b.right ? 'right' : 'left'}. That is where you land.`,
    );
  };
  // The last steps where the county publishes its addresses: no working out needed. Whether the number was there.
  const showExact = async (county: string, name: string, ask: string) => {
    const [points, c] = await cost(() => exactOf(county, streetKey(ask.replace(/^\d+ /, '').split(',')[0]))),
      hit = points && exactHits(points.streets, ask, { x: 0, y: 0 }).find((h) => h.fit === 2 && ask.endsWith(h.zip));
    if (!hit) return false;
    step(
      `Open the exact addresses of ${name}.`,
      `${points.source.name} publishes where each house is (${points.source.licence}). Only the streets with the same first letters come. ${c}.`,
    );
    step('The number is there.', 'So nothing has to be worked out. The spot is exact.');
    return true;
  };
  // Every step for one question. current() says whether it is still the last one asked.
  const look = async (q: string, a: Asked, current: () => boolean) => {
    const us = await gz('us-places.json.gz', isUsPlaces),
      mark = us.streets ?? '',
      [found, c1] = await cost(() => suggest(q, us, (s) => streetPiece(mark, s)));
    if (!current()) return;
    const r = found?.rows[0];
    step(
      `Open the piece \u201c${start(a.street, 3)}\u201d.`,
      `The first letters of the street name say which file to get, out of tens of thousands. ${c1}.`,
    );
    if (!r?.county || !r.ask) {
      step(
        found?.more ? 'Type a little more of the street.' : 'Nothing fits.',
        'No street with that name has this number.',
      );
      return;
    }
    const { county, ask } = r;
    step(`Keep the streets that have a number ${a.number}.`, `Best match: ${r.title}, ${r.sub}.`);
    if (!us.counties) throw Error('No names of counties');
    if (await showExact(county, us.counties[county], ask)) return;
    const [list, c2] = await cost(() => numbersOf(county));
    if (!current()) return;
    step(`Open the house numbers of ${us.counties[county]}.`, `${list.length.toLocaleString('en')} streets. ${c2}.`);
    showBlock(list, a.number, r, ask);
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const mine = ++turn,
      q = box.value.trim(),
      a = parse(q);
    out.replaceChildren();
    out.setAttribute('aria-live', 'polite');
    if (!a) {
      step('Start with a house number.', 'Such as 12 Main St.');
      return;
    }
    try {
      await look(q, a, () => mine === turn);
    } catch {
      step('Could not load the list.', 'Check your connection and try again.');
    }
  };
  return el('div', {}, form, out);
}
export function finding() {
  return el(
    'div',
    {},
    part(
      'Collecting them',
      'Every house number in the US would be a list of well over 100 million rows. We do not keep that. The US Census publishes, for each block and each side of the street, the first and the last number. We store those two, and work out the rest.',
      figure(
        'Census files are read county by county, reduced to number ranges, and then listed a second time by street name.',
        122,
        [
          [14, 30, 210, 'US Census files', 'one a county, public domain'],
          [284, 30, 200, 'Keep the ranges', '101 to 199, left side'],
          [544, 30, 190, 'One file a county', 'to land on the spot'],
          [794, 30, 190, 'One list by name', 'to search the whole US'],
        ],
        [
          ['M224 61H280', '', 0, 0],
          ['M484 61H540', '', 0, 0],
          ['M734 61H790', '', 0, 0],
        ],
      ),
    ),
    part(
      'Finding one fast',
      'There is no database and no search server. The list of streets is cut into small files named after the first letters, like the tabs in a phone book. Your browser opens the right one and does the searching itself.',
      figure(
        'The letters typed choose one small file, which names the county, whose file holds the block, which gives the spot.',
        122,
        [
          [14, 30, 210, 'You type', '3003 caminito'],
          [284, 30, 200, 'File \u201ccam\u201d', 'streets starting with cam'],
          [544, 30, 190, 'File of the county', 'San Diego'],
          [794, 30, 190, 'The spot', 'share of the block'],
        ],
        [
          ['M224 61H280', '', 0, 0],
          ['M484 61H540', '', 0, 0],
          ['M734 61H790', '', 0, 0],
        ],
      ),
    ),
    part(
      'Exact where a county says so',
      'Some counties publish the exact place of every address. Where the licence allows it, we use that first, and say \u201cexact\u201d and who published it. Everywhere else the spot is worked out from the range, and we say \u201cabout here\u201d.',
    ),
    part(
      'Why it is quick',
      '',
      el(
        'ul',
        {},
        ...[
          'The name of the file is worked out from what you type, so nothing has to be looked up to find it.',
          'Where a file would get too big, as with \u201cmain street\u201d, it is cut again by more letters.',
          'Your browser keeps every file it has opened, so the next letters cost nothing.',
          'The price of all this: where only ranges are known, a house can be off by a few doors, because it is placed by its share of the block.',
        ].map((t) => el('li', { textContent: t })),
      ),
    ),
    part('Try it', 'This runs the real search and shows each step.', live()),
  );
}
