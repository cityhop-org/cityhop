// The one way to make a piece of the page: el('p', { className: 'src' }, 'Source: ', link). tests/js/shared.test.mjs keeps it the only one.
export type Child = Node | string | false | null | undefined;
// Children that are empty are left out, so a part that may be missing can be written as `part && el(...)`.
export const el = <K extends keyof HTMLElementTagNameMap>(
  t: K,
  p: Partial<HTMLElementTagNameMap[K]> = {},
  ...k: Child[]
): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(t), p);
  e.append(...k.flatMap((c) => (c ? [c] : [])));
  return e;
};
