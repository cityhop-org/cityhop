// Gravity and walls, two switches that are easy to reach: a small button each, F and R, and a few words about what changed. Gravity is a
// matter of the ride: the bunny and the rocket can do without, the others say why not. Walls are the same for every ride.
import type { Spot } from './types.ts';
import { inside } from './buildings/footprint.ts';
import { ui, setConfig, onConfig } from './config.ts';
import type { Kind } from './physics.ts';
import { $, must } from './page.ts';
import { kind, me, solid } from './rider.ts';
import { say } from './share.ts';
import { around, STEP } from './walls.ts';
import { tiles } from './world.ts';
// What only matters once they work is here and not in style.css, so that it does not count for the start.
const CSS = `
#pull button:focus-visible{background:var(--on);color:var(--on-ink)}#pull .cut,#pull [aria-disabled=true]{color:var(--muted)}#pull .cut:not(#snd) path:last-child{stroke:var(--warn)}#pull [aria-disabled=true] svg{opacity:.5}
/* On a phone. */@media(max-width:700px){#corner #pull{position:fixed;right:12px;bottom:247px;border:1px solid var(--edge);background:var(--panel)}#pull button{width:44px;min-height:44px}#pull button:last-child{border-right:0}#corner #pull svg{width:20px;height:20px;fill:none}}
/* A finger leaves no mark behind. */@media(hover:hover){#pull button:is(:hover,.cut:hover){background:var(--on);color:var(--on-ink)}}
`;
const touch = () => matchMedia('(pointer:coarse)').matches;
// Which setting switches gravity off for a ride. The others keep it.
export const FREE: Partial<Record<Kind, 'float' | 'hover'>> = { bunny: 'float', rocket: 'hover' };
export const whyNot = (k: Kind) =>
  k === 'bird'
    ? 'The falcon has wings, so gravity stays on. Switch it off with the bunny or the rocket.'
    : 'This ride needs the ground, so gravity stays on. Switch it off with the bunny or the rocket.';
// Whether the rider is inside a building that is higher than they are.
const within = () => {
  const feet = (me.h ?? 0) + me.z;
  return around(tiles, me.x, me.y, me.x, me.y).some(
    (b) => b.top > feet + STEP && !(b.low && b.low > feet) && inside(b.P, me.x, me.y),
  );
};
export function switches(arrive: (spot: Spot) => string | undefined) {
  document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
  const which = () => FREE[kind()];
  function gravity() {
    const free = which();
    if (!free) {
      say(whyNot(kind()));
      return;
    }
    setConfig(free === 'float' ? { float: !ui.float } : { hover: !ui.hover });
    const how = touch() ? 'Hold Up or Down to fly.' : 'Space goes up, C goes down.';
    say(ui[free] ? `Gravity off. ${how}` : 'Gravity on.');
  }
  let asked = false, // walls were switched on just now, so their message is still to come
    leaving = false;
  function walls() {
    setConfig({ walls: !ui.walls });
    asked = ui.walls;
    if (!ui.walls) say('Walls off. You go right through buildings.');
    else if (!look()) {
      asked = false;
      say('Walls on. Buildings are solid.');
    }
  }
  // Says whether someone is being brought out.
  function look() {
    if (leaving) return true;
    if (!solid() || !within()) return false;
    leaving = true;
    import('./way-out.ts')
      .then(({ wayOut }) => {
        // They may have left by themselves while the file came.
        const spot = solid() && within() ? wayOut(me.x, me.y) : null;
        if (spot && !arrive(spot))
          say(`${asked ? 'Walls on. ' : ''}You were inside a building, so now you are beside it.`);
        else if (asked) say('Walls on. Buildings are solid.');
        asked = leaving = false;
      })
      .catch((e: unknown) => {
        console.warn('No way out of this building, they can still walk', e);
        setTimeout(() => (leaving = false), 5000);
      });
    return true;
  }
  const down = must($('grav'), HTMLButtonElement, 'gravity'),
    wall = must($('wall'), HTMLButtonElement, 'walls');
  for (const [b, click] of [
    [down, gravity],
    [wall, walls],
  ] as const)
    b.onclick = () => {
      click();
      b.blur();
    };
  // At the top beside the menu. On a phone above the buttons for up and down, where the thumb is, and there as a part of the corner: every
  // panel that takes the lower half of a phone hides that.
  const phone = matchMedia('(max-width:700px)'),
    place = () => {
      $(phone.matches ? 'corner' : 'set').prepend($('pull'));
    };
  place();
  phone.addEventListener('change', place);
  const show = (b: HTMLButtonElement, name: string, key: string, on: boolean) => {
    b.classList.toggle('cut', !on);
    b.setAttribute('aria-label', name);
    b.setAttribute('aria-pressed', String(on));
    b.title = `${name} ${on ? 'on' : 'off'} (${key})`;
  };
  function draw() {
    const free = which();
    show(down, 'Gravity', 'F', !free || !ui[free]);
    down.setAttribute('aria-disabled', String(!free));
    show(wall, 'Walls', 'R', ui.walls);
  }
  onConfig(draw);
  return { gravity, walls, look, draw };
}
