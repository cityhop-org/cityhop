// The small pieces the home card is made of.
export type Child = Node | string | false | null | undefined;
// Children that are empty are left out.
const full = (k: Child[]) => k.flatMap((c) => (c ? [c] : []));
export const el = <K extends keyof HTMLElementTagNameMap>(
  t: K,
  p: Partial<HTMLElementTagNameMap[K]> = {},
  ...k: Child[]
): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(t), p);
  e.append(...full(k));
  return e;
};
export const away = (textContent: string, href: string, p: Partial<HTMLAnchorElement> = {}) =>
  el('a', { textContent, href, target: '_blank', rel: 'noopener noreferrer', ...p });
// A button that opens and closes something further down.
export function opener(button: HTMLButtonElement, part: HTMLElement, changed: (open: boolean) => void = () => {}) {
  const set = (open: boolean) => {
    part.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    changed(open);
  };
  button.setAttribute('aria-controls', part.id);
  button.onclick = () => {
    set(part.hidden !== false);
  };
  return set;
}
let count = 0,
  last: ((open: boolean) => void) | null = null;
// The ~ that says: this is an estimate. A click shows why, and closes the one that was open. what: the words it stands behind. said: what the
// button says instead of ~, where there is room for words.
export function estimate(
  what: string,
  why: string | undefined,
  said = '',
): [mark: HTMLElement | null, note: HTMLElement | null] {
  if (!why) return [null, null];
  const note = el('p', { className: 'why', id: `why${++count}`, textContent: why, hidden: true }),
    mark = el('button', { type: 'button', className: 'est', textContent: said || '~', title: 'Why an estimate?' });
  if (!said) mark.setAttribute('aria-label', `${what} is an estimate. Why?`);
  const set = opener(mark, note, (open) => {
    if (!open) return;
    if (last !== set) last?.(false);
    last = set;
  });
  set(false);
  return [mark, note];
}
