// Gravity and walls, two switches that are easy to reach: a small button each, F and R, and a few words about what changed. Gravity is a
// matter of the ride: the bunny and the rocket can do without, the others say why not. Walls are the same for every ride.
import type { Spot } from './types.ts';
import { inside } from './buildings/footprint.ts';
import { ui, setConfig, onConfig } from './config.ts';
import type { Kind } from './physics.ts';
import { kind, me, solid } from './rider.ts';
import { say } from './share.ts';
import { around, STEP } from './walls.ts';
import { tiles } from './world.ts';
const NS = 'http://www.w3.org/2000/svg',
  PULL = 'M5 20v-9a7 7 0 0 1 14 0v9h-4.500v-9a2.500 2.500 0 0 0-5 0v9zM5 16h4.500M14.500 16H19', // a magnet
  WALL = 'M4 5h16v14H4zM4 9.700h16M4 14.300h16M12 5v4.700M8 9.700v4.600M16 9.700v4.600M12 14.300V19',
  STRUCK = 'M3 3l18 18';
// Not in style.css, so that it does not count for the start.
const CSS = `
.pull{display:flex;border-right:1px solid var(--line-strong)}.pull button{display:grid;place-items:center;width:42px;min-height:40px;padding:0;border:0;border-radius:0;background:none}.pull button+button{border-left:1px solid var(--line)}.pull button:focus-visible{background:var(--on);color:var(--on-ink)}#corner .pull svg{fill:none;stroke:currentColor;stroke-width:1.800;stroke-linecap:round;stroke-linejoin:round}.pull .cut,.pull [aria-disabled=true]{color:var(--muted)}.pull .cut path:last-child{stroke:var(--warn)}.pull button:not(.cut) path:last-child{display:none}.pull [aria-disabled=true] svg{opacity:.5}
/* A finger leaves no mark behind. */@media(hover:hover){.pull button:is(:hover,.cut:hover){background:var(--on);color:var(--on-ink)}}
/* On a phone they stand above the buttons for up and down. */@media(max-width:700px){.pull{position:fixed;right:12px;bottom:247px;border:1px solid var(--edge);background:var(--panel)}.pull button{width:44px;min-height:44px}}
`;
function button(what: string, click: () => void) {
  const b = document.createElement('button'),
    s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  for (const d of [what, STRUCK]) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    s.append(p);
  }
  b.type = 'button';
  b.append(s);
  b.onclick = () => {
    click();
    b.blur();
  };
  return b;
}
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
export function switches(corner: HTMLElement, arrive: (spot: Spot) => string | undefined) {
  document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
  const box = document.createElement('div'),
    which = () => FREE[kind()];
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
  const down = button(PULL, gravity),
    wall = button(WALL, walls);
  box.className = 'pull';
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Gravity and walls');
  box.append(down, wall);
  corner.prepend(box);
  corner.hidden = false;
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
