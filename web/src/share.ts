// A link to exactly where you are, looking the same way: ?town=nyc&spot=latitude,longitude,heading,height. Heading is in
// whole degrees, clockwise from north. Height is in metres above the ground, and left out when you stand on it.
import type { Point } from './types.ts';
import { CEILING } from './physics.ts';
const DEG = 180 / Math.PI;
export const spotLink = (id: string, [lat, lon]: Point, a = 0, z = 0) =>
  `?town=${id}&spot=${[lat.toFixed(6), lon.toFixed(6), ((Math.round(a * DEG) % 360) + 360) % 360, ...(z >= 1 ? [Math.round(z)] : [])].join(',')}`;
// The spot in the address bar, or null. Anyone can write anything there, so only plain numbers in range count.
export function sharedSpot(search: string) {
  const t = (new URLSearchParams(search).get('spot') || '').split(','),
    v = t.map(Number);
  if (t.length < 3 || t.length > 4 || !t.every((n) => /^-?\d{1,3}(\.\d{1,12})?$/.test(n))) return null;
  const [lat, lon, deg, z = 0] = v;
  return Math.abs(lat) <= 85 && Math.abs(lon) <= 180 && Math.abs(deg) <= 360 && z >= 0 && z <= CEILING
    ? { lat, lon, a: deg / DEG, z }
    : null;
}
// Phones have a share menu. Computers often have one too, but there people expect a copy.
const menu = () =>
  typeof navigator.share === 'function' &&
  typeof globalThis.matchMedia === 'function' &&
  matchMedia('(pointer:coarse)').matches;
// Hands a full link to the share menu or the clipboard. Says what happened: shared, closed, copied, or refused.
export async function send(url: string, title: string) {
  if (menu())
    try {
      await navigator.share({ title, url });
      return 'shared';
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return 'closed';
    }
  try {
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'refused';
  }
}
let timer = 0;
const message = () => document.getElementById('said'),
  hide = () => {
    clearTimeout(timer);
    message()?.classList.remove('on');
    message()?.replaceChildren();
  };
// A short message. With a link, it stays until closed: one to copy by hand, or with a label one to follow.
export function say(text: string, url?: string, label?: string, ms = 6000) {
  clearTimeout(timer);
  const box = message(),
    p = document.createElement('p');
  if (!box) return;
  p.textContent = text;
  box.replaceChildren(p);
  box.classList.add('on');
  if (!url) {
    timer = setTimeout(hide, ms);
    return;
  }
  if (label) {
    const a = document.createElement('a'),
      b = document.createElement('button');
    Object.assign(a, { href: url, textContent: label, target: '_blank', rel: 'noopener noreferrer' });
    Object.assign(b, { type: 'button', textContent: 'Close', onclick: hide });
    box.append(a, b);
    return;
  }
  const i = document.createElement('input'),
    b = document.createElement('button');
  Object.assign(i, {
    value: url,
    readOnly: true,
    onfocus: () => {
      i.select();
    },
    onkeydown: (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    },
  });
  i.setAttribute('aria-label', 'Link to this spot');
  Object.assign(b, { type: 'button', textContent: 'Close', onclick: hide });
  box.append(i, b);
  i.focus();
}
// A short message with a choice. Who does not care can leave it: it goes by itself.
export function offer(text: string, choices: [label: string, then: () => void][]) {
  say(text, undefined, undefined, 25e3);
  message()?.append(
    ...choices.map(([textContent, then]) =>
      Object.assign(document.createElement('button'), {
        type: 'button',
        textContent,
        onclick: () => {
          hide();
          then();
        },
      }),
    ),
  );
}
// Shares a link of this site, such as one from spotLink(), and tells the person how it went.
export async function share(link: string, title: string) {
  const url = new URL(link, location.origin + location.pathname).href,
    how = await send(url, title);
  if (how === 'copied') say('Link copied. It opens at this exact spot.');
  if (how === 'refused') say('Your browser did not let us copy. Copy the link from here:', url);
  return how;
}
// The button in the corner. link() returns the link to share right now.
export function shareButton(b: HTMLElement, link: () => string) {
  const label = b.lastElementChild;
  if (label) label.textContent = menu() ? 'Share' : 'Copy link';
  b.title = 'A link to this exact spot';
  b.setAttribute('aria-label', 'Copy link');
  b.hidden = false;
  b.onclick = () => {
    b.blur();
    void share(link(), document.title);
  };
}
