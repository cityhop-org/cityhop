// Says "still here" to our own Worker about once a minute while someone is looking, so that "Live numbers" can show how many people are online.
// No cookie, no name and no number for this page: it says whether this is its first time, and once for each state it comes to, which one. The
// answer says when to do it again, see worker/people.ts. It comes some seconds after the first picture, and when it fails three times in a row
// this page leaves it. Nothing else in the game knows about it.
import { now } from './county.ts';
import { VERSION } from './project.ts';
import { between, fields, parsed } from './read.ts';
import { town } from './town.ts';
const FIRST = 2e3, // ms until the first time. This file itself comes 8 seconds after the first picture
  AGAIN = 60e3, // when one failed
  TRIES = 3,
  IDLE = 15 * 60e3, // a page that nobody has touched for so long is not someone who is here
  DAY = 86_400;
const isAnswer = fields({ again: between(30, DAY + 3600) });
export interface Page {
  visible: () => boolean;
  state: () => string; // two digits, or '' in a town of one's own
  send: (body: string) => Promise<unknown>; // what came back. Fails when nothing did
}
export function checkIn(page: Page) {
  const told = new Set(['']);
  let due = Date.now() + FIRST,
    touched = Date.now(),
    timer: ReturnType<typeof setTimeout> | undefined,
    first = true,
    busy = false,
    failed = 0;
  const here = () => page.visible() && Date.now() - touched < IDLE;
  // When the page came to the front, or went to the back.
  const look = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!busy && failed < TRIES && here()) timer = setTimeout(() => void go(), Math.max(0, due - Date.now()));
  };
  async function go() {
    timer = undefined;
    if (!here()) return;
    busy = true;
    const state = page.state();
    try {
      const x = await page.send(JSON.stringify(told.has(state) ? { first } : { first, state }));
      if (!isAnswer(x)) throw Error('not an answer we know');
      told.add(state);
      first = false;
      failed = 0;
      due = Date.now() + x.again * 1000;
    } catch {
      failed++;
      due = Date.now() + AGAIN * failed;
    }
    busy = false;
    look();
  }
  look();
  return {
    look,
    touch: () => {
      touched = Date.now();
      if (timer === undefined) look();
    },
  };
}
const stateNow = () => now.county?.slice(0, 2) ?? (town === 'nyc' ? '36' : '');
async function send(body: string): Promise<unknown> {
  const r = await fetch('us/here', {
    method: 'POST',
    body,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw Error(String(r.status));
  return parsed(await r.text());
}
// Only the published game counts, and not when a program drives the browser. Tests ask for it with ?count, in the address the page was opened with.
export function countMe() {
  const asked = /[?&]count\b/.test(location.search + (performance.getEntriesByType('navigation')[0]?.name ?? ''));
  if (!asked && (!VERSION.commit || navigator.webdriver)) return;
  const c = checkIn({ visible: () => document.visibilityState === 'visible', state: stateNow, send });
  document.addEventListener('visibilitychange', c.look);
  for (const e of ['pointermove', 'pointerdown', 'keydown', 'wheel'])
    addEventListener(e, c.touch, { passive: true, capture: true });
}
