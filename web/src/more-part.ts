// "More" at the end of the facts on the home card, and what a click on it opens: what has no room above, such as the value for tax.
import { el, opener } from './home-parts.ts';
// Both are null where there is nothing more to say.
export function morePart(lines: string[]): [item: HTMLElement | null, list: HTMLElement | null] {
  if (!lines.length) return [null, null];
  const list = el('ul', { id: 'homemore', className: 'src' }, ...lines.map((textContent) => el('li', { textContent }))),
    button = el('button', { type: 'button', textContent: 'More', title: 'Stories, property tax' });
  opener(button, list)(false);
  return [el('li', {}, button), list];
}
