// The large message in the upper middle when you come into a city, a county or a state: two brackets open, the name, what it lies in, one
// fact, and it folds away. All of its movement is in place-look.ts, as transforms and opacity, so that no frame has any work with it.
import type { Message } from './crossing.ts';
import { el } from './element.ts';
const GAP = 14,
  STAYS = 3600; // ms, as in place-look.ts
type Rect = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;
// Where a box of this size covers nothing: in the middle if it can, else beside what is there. null when there is no such place.
export function roomFor(w: number, h: number, W: number, H: number, taken: Rect[]): [x: number, y: number] | null {
  const free = (x: number, y: number) =>
      !taken.some((t) => t.left < x + w + GAP && t.right > x - GAP && t.top < y + h + GAP && t.bottom > y - GAP),
    rows = Array.from({ length: 60 }, (_, i) => Math.round(H * 0.12) + i * 8).filter((y) => y + h < H * 0.5),
    middle = Math.round((W - w) / 2),
    y = rows.find((r) => free(middle, r));
  if (y !== undefined) return [middle, y];
  for (const r of rows)
    for (let off = 16; middle - off > GAP; off += 16)
      for (const x of [middle - off, middle + off]) if (free(x, r)) return [x, r];
  return null;
}
// Everything that stands on the page now, but for the city itself and what lies all over it.
const standing = (but: Element) =>
  [...document.body.children].flatMap((e) => {
    if (e === but || e instanceof HTMLCanvasElement || ['marks', 'hop', 'load', 'places'].includes(e.id)) return [];
    const b = e.getBoundingClientRect(),
      s = getComputedStyle(e);
    return b.width > 1 && b.height > 1 && s.visibility !== 'hidden' && Number(s.opacity) > 0.05 ? [b] : [];
  });
export function arrival() {
  let timer = 0;
  const box = el('div', { id: 'arrival', ariaHidden: 'true', hidden: true });
  document.getElementById('marks')?.after(box);
  const hide = () => {
    clearTimeout(timer);
    box.hidden = true;
    box.replaceChildren();
  };
  return {
    hide,
    show({ name, place }: Message, fact: string) {
      hide();
      if (document.querySelector('dialog[open]')) return;
      // New pieces each time, so that all movement begins at its beginning.
      box.append(
        el('i', { className: 'back' }),
        el('i', { className: 'left' }),
        el('i', { className: 'right' }),
        el('div', { className: 'name', textContent: name }),
      );
      if (place) box.append(el('div', { className: 'place', textContent: place }));
      if (fact) box.append(el('div', { className: 'fact', textContent: fact }));
      box.hidden = false;
      const at = roomFor(box.offsetWidth, box.offsetHeight, innerWidth, innerHeight, standing(box));
      if (!at) {
        hide();
        return;
      }
      box.style.transform = `translate(${at[0]}px,${at[1]}px)`;
      timer = window.setTimeout(hide, STAYS);
    },
  };
}
