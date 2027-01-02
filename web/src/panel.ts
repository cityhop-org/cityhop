// What every panel beside the city and every large window share: the title, the way to close it, Escape, where the focus goes, and that only
// one panel is open at a time. What is in it, and how it looks, is up to each. Loaded with the first of them.
import type { Child } from './element.ts';
import { el } from './element.ts';
import { rideOn } from './keys.ts';
const NS = 'http://www.w3.org/2000/svg';
function cross() {
  const s = document.createElementNS(NS, 'svg'),
    p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', 'M4 4l16 16M20 4L4 20');
  s.append(p);
  return s;
}
// The X that closes something. what: as in "Close the filters".
export const shutter = (what: string, close: () => void) =>
  el(
    'button',
    { type: 'button', className: 'x shut', title: 'Close', ariaLabel: `Close ${what}`, onclick: close },
    cross(),
  );
// The same in the corner of a panel. It takes no room of its own and stays in sight when the panel is scrolled, so it comes first in there.
export const closer = (what: string, close: () => void) => el('div', { className: 'closer' }, shutter(what, close));
export interface Kind {
  id: string;
  title: string;
  what: string; // for the X, as in "Close the filters"
  button: HTMLElement; // what opens it
  className?: string;
  letter?: string; // the key that opens it, which closes it again from inside
  escape?: (on: EventTarget | null) => boolean; // true when Escape was for something in the panel
  changed?: (open: boolean) => void;
}
let front: (() => void) | null = null; // closes the one that is open
// A panel beside the city. children come below the title. toggle() opens or closes it, and toggle(true) or toggle(false) does one of them.
export function panel(kind: Kind, ...children: Child[]) {
  const { id, button, changed = () => {} } = kind,
    title = el('h2', { id: `${id}t`, textContent: kind.title, tabIndex: -1 }),
    shut = () => {
      toggle(false);
    },
    box = el(
      'aside',
      { id, className: ['p', kind.className].filter(Boolean).join(' '), hidden: true },
      closer(kind.what, shut),
      title,
      ...children,
    );
  box.setAttribute('aria-labelledby', title.id);
  document.getElementById('go')?.after(box);
  rideOn(box);
  box.addEventListener('keydown', (e) => {
    const escape = e.key === 'Escape';
    if (!(escape || e.key.toLowerCase() === kind.letter)) return;
    e.stopPropagation();
    if (escape && kind.escape?.(e.target)) return;
    shut();
    button.focus();
  });
  function toggle(open = box.hidden !== false) {
    if (open !== (box.hidden !== false)) return;
    if (open) front?.();
    front = open ? shut : null;
    box.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    changed(open);
    if (open) title.focus({ preventScroll: true });
  }
  return { box, title, toggle };
}
// A large window over the city, with its own way back. bar: what stands beside the title.
export function dialog(kind: Pick<Kind, 'id' | 'title'>, bar: Child[], ...children: Child[]) {
  const title = el('h2', { id: `${kind.id}t`, textContent: kind.title, tabIndex: -1 }),
    d: HTMLDialogElement = el(
      'dialog',
      {
        id: kind.id,
        onclick: (e) => {
          if (e.target === d) d.close();
        },
      },
      el(
        'header',
        {},
        title,
        ...bar,
        el('button', {
          type: 'button',
          textContent: 'Back to the ride',
          onclick: () => {
            d.close();
          },
        }),
      ),
      ...children,
    );
  d.setAttribute('aria-labelledby', title.id);
  document.body.append(d);
  const show = () => {
    if (!d.open) d.showModal();
    title.focus();
    d.scrollTop = 0;
  };
  return { d, show };
}
