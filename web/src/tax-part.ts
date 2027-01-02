// "Property tax" among the facts on the home card, and what a click on it opens: the value for tax and the tax of a year, each with its year.
import { el, opener } from './home-parts.ts';
// Both are null where the records say neither.
export function taxPart(taxes: string[]): [item: HTMLElement | null, list: HTMLElement | null] {
  if (!taxes.length) return [null, null];
  const list = el('ul', { id: 'hometax', className: 'src' }, ...taxes.map((textContent) => el('li', { textContent }))),
    button = el('button', { type: 'button', textContent: 'Property tax' });
  opener(button, list)(false);
  return [el('li', {}, button), list];
}
