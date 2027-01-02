// The thin line at the bottom that always says where you are: city, county with its state, zip code, and the school: the
// assigned one where that is published, else the district. That is how an address goes, and what is known last or not at all comes last, so that the others never move. When one changes, only that part rolls.
import { el } from './element.ts';
import { onConfig, ui } from './config.ts';
export const PARTS = ['city', 'county', 'zip', 'school'] as const;
export type PartId = (typeof PARTS)[number];
export interface Part {
  text: string; // '' leaves it out
  tip: string;
}
// How wide each wants to be, and the least it can do with, in pixels. Fixed, whatever stands in it.
const WIDE: Record<PartId, [wish: number, least: number]> = {
  city: [150, 92],
  county: [190, 150],
  zip: [60, 60],
  school: [250, 150],
};
const GAP = 14, // pixels to what stands beside it
  ROLL = 420, // ms, as in place-look.ts
  NEXT = 130; // ms between two parts that change at once
// How wide each part is that has room. Those at the end go first.
export function widths(room: number, most: number): number[] {
  for (let n = most; n > 1; n--) {
    const all = PARTS.slice(0, n).map((k) => WIDE[k]),
      least = all.reduce((s, [, l]) => s + l, 0),
      spare = all.reduce((s, [w, l]) => s + w - l, 0);
    if (least <= room) return all.map(([w, l]) => Math.floor(l + (w - l) * Math.min(1, (room - least) / spare)));
  }
  return [];
}
export function placeLine() {
  const cells = PARTS.map((id) => el('span', { className: id, hidden: true })),
    line = el('div', { id: 'places', role: 'group', ariaLabel: 'Where you are' }, ...cells),
    now = new Map<PartId, string>(),
    phone = matchMedia('(max-width:700px)');
  let shown = 0;
  document.getElementById('marks')?.after(line);
  // Between what stands beside it. Looked at when the window or one of those changes, never while riding.
  const beside = ['#map', '#by', '#corner', '#fly', '#help'].flatMap((q) => document.querySelector(q) ?? []);
  function fit() {
    line.hidden = ui.entering !== 'all' && ui.entering !== 'line';
    if (line.hidden) return;
    const { top, bottom } = line.getBoundingClientRect(),
      k = ui.scale;
    let from = GAP,
      to = innerWidth - GAP;
    for (const e of beside) {
      const b = e.getBoundingClientRect();
      if (!b.width || b.top > bottom + 2 || b.bottom < top - 2) continue;
      if (b.left + b.right < innerWidth) from = Math.max(from, b.right + GAP);
      else to = Math.min(to, b.left - GAP);
    }
    const all = widths((to - from) / k, phone.matches ? 2 : PARTS.length),
      wide = all.reduce((s, w) => s + w, 0) * k,
      middle = Math.max(from, Math.min(to - wide, (innerWidth - wide) / 2));
    shown = all.length;
    line.style.left = `${(phone.matches ? from : middle) / k}px`;
    cells.forEach((c, i) => {
      c.style.width = `${all.at(i) ?? 0}px`;
      c.classList.toggle('no', i >= shown);
    });
  }
  const watch = new ResizeObserver(fit);
  for (const e of beside) watch.observe(e);
  addEventListener('resize', fit);
  onConfig(fit);
  fit();
  const roll = (c: HTMLElement, text: string, wait: number) => {
    const old = [...c.children];
    for (const o of old) {
      o.className = 'out';
      o.ariaHidden = 'true';
    }
    c.style.setProperty('--wait', `${wait}ms`);
    if (text) {
      const b = el('b', { className: old.length ? 'in' : 'first', textContent: text });
      b.dataset.t = text; // once more in green, see place-look.ts
      c.append(b);
      c.hidden = false;
    }
    setTimeout(() => {
      for (const o of old) o.remove();
      if (!c.children.length) c.hidden = true;
    }, ROLL + wait);
  };
  return {
    // Whether there is room for this part.
    has: (id: PartId) => !line.hidden && PARTS.indexOf(id) < shown,
    show(parts: Record<PartId, Part>) {
      let wait = 0;
      PARTS.forEach((id, i) => {
        const { text, tip } = parts[id];
        if ((now.get(id) ?? '') === text) {
          // The price of a zip code can come later than its name.
          if (text && cells[i].dataset.tip !== tip) cells[i].title = cells[i].dataset.tip = tip;
          return;
        }
        now.set(id, text);
        cells[i].title = cells[i].dataset.tip = tip;
        roll(cells[i], text, wait);
        wait += NEXT;
      });
    },
  };
}
