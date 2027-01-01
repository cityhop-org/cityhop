// Moving between cities: the view you leave blurs and melts into the one you arrive in. The last picture of the old city
// travels in sessionStorage, and index.html puts it on screen before anything else loads.
import { world } from './world.ts';
import { net } from './net.ts';
import { TOWNS, town } from './town.ts';
// Tests have no page.
const find = (id: string) =>
    typeof document !== 'undefined' && 'getElementById' in document ? document.getElementById(id) : null,
  box = find('hop'),
  KEY = 'city-ride-view',
  MOST = 15000;
let snap: (() => string) | null = null;
const clear = () => {
  bar?.classList.remove('on');
  box?.classList.add('gone');
  setTimeout(() => {
    if (box) box.style.backgroundImage = '';
  }, 900);
};
// takePicture() returns a JPEG data URL of the current view.
// A thin line and one line of numbers, only when the wait is long enough to wonder about.
const bar = find('load');
export const progress = ({ got, need }: { got: number; need: number }, bytes: number) => ({
  share: need ? Math.min(1, got / need) : 0,
  text: (need ? `${got} of ${need} squares · ` : '') + (bytes / 1e6).toFixed(2) + ' MB',
});
const tell = () => {
  if (!bar || bar.classList.contains('no')) return;
  const p = progress(world, net.bytes),
    line = bar.firstElementChild,
    words = bar.lastElementChild;
  if (line instanceof HTMLElement) line.style.transform = `scaleX(${Math.max(0.03, p.share)})`;
  if (words) words.textContent = TOWNS[town].name.split(' (')[0] + ' · ' + p.text;
};
export function arriveIn(takePicture: () => string) {
  snap = takePicture;
  const t0 = performance.now(),
    look = () => {
      tell();
      if (performance.now() - t0 > 350) bar?.classList.add('on');
      if (world.firstMs || performance.now() - t0 > MOST) requestAnimationFrame(() => requestAnimationFrame(clear));
      else setTimeout(look, 60);
    };
  look();
  addEventListener('pageshow', (e) => {
    if (e.persisted) clear();
  });
} // coming back with the Back button
export function hopTo(href: string) {
  let view = '';
  try {
    view = snap?.() || '';
    sessionStorage.setItem(KEY, view);
  } catch {
    // storage may be full or switched off: then there is no picture to melt from
  }
  if (box && view) {
    box.style.backgroundImage = `url(${view})`;
    box.classList.remove('gone', 'soft');
    box.getBoundingClientRect(); // without this the browser would skip the step before
    box.classList.add('soft');
  }
  setTimeout(
    () => {
      location.href = href;
    },
    view && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 320 : 0,
  );
}
// A place that has no map files yet. Better to say so than to load for ever.
export function notReady() {
  if (!bar) return;
  bar.classList.add('on', 'no');
  bar.lastElementChild?.replaceChildren(
    'This place is not ready yet. ',
    Object.assign(document.createElement('a'), { href: './', textContent: 'Go to New York' }),
  );
}
