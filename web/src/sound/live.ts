// Sound while the game runs: the volume, silence in the background, and the small sounds of the interface. Loaded by sound-switch.ts.
import type { Config } from '../config.ts';
import type { World } from './ears.ts';
import { sound } from './sound.ts';
const GONE = 350; // ms until nothing is heard any more, and the audio can rest
const BUTTONS = 'button,select,summary,a[href],input[type=checkbox],[role=tab]';
export function live(ctx: AudioContext, world: World & { mph: () => number }, first: Config) {
  const s = sound(ctx, world);
  let ui = first,
    rest = 0;
  const wanted = () => ui.sound && !document.hidden;
  function set() {
    clearTimeout(rest);
    if (wanted()) {
      ctx.resume().catch(() => {}); // it waits for the next click then
      s.open(ui.volume);
      return;
    }
    s.close();
    rest = window.setTimeout(() => {
      if (!wanted()) void ctx.suspend();
    }, GONE);
  }
  set();
  document.addEventListener('visibilitychange', set);
  const may = () => wanted() && ui.clicks;
  document.addEventListener(
    'click',
    (e) => {
      if (may() && e.target instanceof Element && e.target.closest(BUTTONS)) s.tick();
    },
    true,
  );
  addEventListener('cityhop-saved', () => {
    if (may()) s.saved();
  });
  return {
    set(u: Config) {
      const other = u.sound !== ui.sound || u.volume !== ui.volume;
      ui = u;
      if (other) set();
    },
    step(dt: number) {
      if (wanted()) s.step(dt);
    },
    // For the tests.
    state: () => ({ ...s.levels(), audio: ctx.state }),
  };
}
