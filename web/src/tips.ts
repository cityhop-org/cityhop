// The name of a button, in a small box beside it: for the mouse after a moment, for the keyboard at once. Any button or link with a title
// has one. The browser's own takes longer and never shows for the keyboard, so while ours is there the title is taken off.
// tests/smoke/tips.test.mjs fails for a button that is only a symbol and has none.
import { el } from './element.ts';
const WAIT = 350, // ms
  GAP = 8,
  CSS = `#tip{position:fixed;left:0;top:0;z-index:30;max-width:min(280px,calc(100vw - 16px));padding:7px 10px;border:1px solid var(--edge);border-radius:var(--r-in);background:var(--bg);color:var(--text);font:600 13px/1.35 var(--ui);pointer-events:none}#tip[hidden]{display:none}`;
export function tips() {
  const box = el('div', { id: 'tip', role: 'tooltip', hidden: true });
  document.head.append(el('style', { textContent: CSS }));
  document.body.append(box);
  let at: HTMLElement | null = null,
    words = '',
    timer = 0;
  // A button may get another title while ours is shown, such as "Gravity off" after a click.
  const take = () => {
    if (!at?.title) return;
    words = at.title;
    at.removeAttribute('title');
  };
  function hide() {
    clearTimeout(timer);
    box.hidden = true;
    if (!at) return;
    take();
    at.title = words;
    at.removeAttribute('aria-describedby');
    at = null;
  }
  function show() {
    if (!at?.isConnected || !at.getClientRects().length) {
      hide();
      return;
    }
    take();
    box.textContent = words;
    box.hidden = false;
    at.setAttribute('aria-describedby', 'tip');
    const b = at.getBoundingClientRect(),
      { width, height } = box.getBoundingClientRect(),
      x = Math.max(GAP, Math.min(innerWidth - width - GAP, b.left + (b.width - width) / 2)),
      y = b.bottom + GAP + height < innerHeight - GAP ? b.bottom + GAP : b.top - GAP - height;
    box.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  }
  function over(e: Event, wait: number) {
    const b = e.target instanceof Element ? e.target.closest('button[title],a[title],#places [title]') : null;
    if (e.target instanceof Node && at?.contains(e.target)) return;
    hide();
    if (!(b instanceof HTMLElement)) return;
    at = b;
    take();
    timer = window.setTimeout(show, wait);
  }
  // A finger has no "over": there the tap itself does it.
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'mouse') over(e, WAIT);
  });
  document.addEventListener('pointerleave', hide);
  document.addEventListener('focusin', (e) => {
    if (e.target instanceof Element && e.target.matches(':focus-visible')) over(e, 0);
  });
  document.addEventListener('focusout', hide);
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide();
  });
  // After the button did its work.
  document.addEventListener('click', () => {
    if (at && !box.hidden) setTimeout(show);
  });
}
