// The card of a home that is far away is one line: its name, how far it is, and the way back. A click on the name opens the card where the
// rider is, and so does coming near again.
import type { Home, Rider, Spot } from './types.ts';
import { ui } from './config.ts';
import { countyAt } from './county.ts';
import { toLatLon } from './geo.ts';
import { el } from './home-parts.ts';
import { hopTo } from './hop.ts';
import { rideOn } from './keys.ts';
import { onStreet } from './nearby.ts';
import type { Go } from './nearby.ts';
import { away } from './searchbox.ts';
import { say, spotLink } from './share.ts';
import { FIRST, town, TOWNS } from './town.ts';
import { shutter } from './panel.ts';
const LOOK = `
#homefar{zoom:var(--k,1);right:16px;top:70px;width:max-content;max-width:340px;padding:0;display:flex;font-size:14px}#homefar[hidden]{display:none}#homefar button{min-height:44px;padding:0 12px;border:0;border-radius:0;background:none;color:var(--text);font:14px/1.3 var(--ui);letter-spacing:0;text-transform:none}#homefar .what{display:flex;flex:1;min-width:0;align-items:center;gap:8px;padding-left:16px;text-align:left}#homefar b{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}#homefar span{flex:none;color:var(--muted);font-size:13px}#homefar .back{flex:none;border-left:1px solid var(--line);font-weight:600}#homefar .shut{position:static;flex:none;padding:0;border-left:1px solid var(--line)}#homefar button:focus-visible{background:var(--on);color:var(--on-ink)}#homefar button:focus-visible span{color:inherit}@media(hover:hover){#homefar button:hover{background:var(--on);color:var(--on-ink)}#homefar button:hover span{color:inherit}}#homefar :focus-visible{outline-offset:-2px}
@media(min-width:1200px){#homefar{max-width:440px}}@media(min-width:1091px){body:has(#layered:not([hidden])) #homefar{right:352px}}@media(max-width:1090px){body:has(#layered:not([hidden])) #homefar{display:none}}@media(max-width:700px){#homefar{left:12px;right:12px;top:90px;width:auto;max-width:none}}
`;
// Metres. Someone high up sees farther, so there it takes longer. SPARE: how much farther than they ever were since the card opened, for a
// card that was opened from far off.
const FAR = 400,
  NEAR = 250,
  SPARE = 300;
export const folds = (folded: boolean, far: number, closest: number, height: number) =>
  folded ? far > NEAR + 2 * height : far > Math.max(FAR + 3 * height, closest + SPARE);
// fold(true) puts the card away and fold(false) brings it back. close() is the end of both.
export function farAway(
  card: HTMLElement,
  { me, go, fold, close }: { me: Rider; go: Go; fold: (yes: boolean) => void; close: () => void },
) {
  let home: Home | null = null,
    stand: Spot = [0, 0],
    county = '',
    closest = Infinity,
    folded = false;
  const name = el('b'),
    far = el('span'),
    line = el('aside', { id: 'homefar', className: 'p', hidden: true, ariaLabel: 'The home you looked at' }),
    press = (className: string, onclick: () => void, p: Partial<HTMLButtonElement>, ...k: Node[]) =>
      el('button', { type: 'button', className, onclick, ...p }, ...k),
    distance = () => (home ? Math.hypot(home.at[0] - me.x, home.at[1] - me.y) : 0);
  function set(yes: boolean) {
    folded = yes;
    line.hidden = !yes;
    fold(yes);
  }
  function here() {
    closest = distance();
    set(false);
  }
  function back() {
    if (!home) return;
    const bad = go(stand);
    if (!bad) {
      set(false);
      closest = 0;
    } else if (TOWNS[town].local) say(bad);
    // Its county is not part of this page any more. New York has no county code of its own.
    else hopTo(spotLink(county || FIRST, toLatLon(stand[0], stand[1]), stand[2]));
  }
  line.append(
    press('what', here, { title: 'Open its card here' }, name, far),
    press('back', back, { textContent: 'Go back' }),
    shutter('this home', close),
  );
  rideOn(line);
  document.head.append(el('style', { textContent: LOOK }));
  card.after(line);
  return {
    folded: () => folded,
    // A card was opened, or closed: then there is no home.
    watch(q: Home | null) {
      home = q;
      folded = false;
      line.hidden = true;
      // Now, and not with the next picture: by then someone may have jumped far away, and it would count as having been there all along.
      closest = distance();
      if (!q) return;
      // The street in front of it, found while its square is here.
      stand = onStreet(...q.at) ?? [...q.at];
      county = countyAt(...q.at);
    },
    // Once a frame.
    move() {
      if (!home) return;
      const d = distance();
      closest = Math.min(closest, d);
      if (folds(folded, d, closest, me.z) !== folded) {
        // "On or near West Street" is long for one line.
        if (!folded)
          name.textContent = (card.querySelector('h2')?.textContent ?? 'This home').replace(/^On or near /, 'Near ');
        set(!folded);
      }
      if (!folded) return;
      const text = away(d, ui.units === 'mph');
      if (far.textContent !== text) far.textContent = text;
    },
  };
}
