// The button for sound, and the key V. Sound is off until someone wants it, and nothing of it is loaded before. Browsers only play something
// after a click or a key, so a choice from an earlier visit waits for the first one.
import { ui, setConfig, onConfig } from './config.ts';
import { timed } from './frames.ts';
import { $, must } from './page.ts';
import { say } from './share.ts';
import type { live } from './sound/live.ts';
type World = Parameters<typeof live>[1];
export function soundSwitch(world: World) {
  const b = must($('snd'), HTMLButtonElement, 'sound');
  let ctx: AudioContext | null = null,
    here: ReturnType<typeof live> | null = null,
    coming = false,
    was = ui.sound;
  function failed(e: unknown) {
    console.error(e);
    setConfig({ sound: false });
    say('The sound did not come. Reload the page and try again.');
  }
  // Has to run while a click or a key is handled: Safari lets nothing else start it.
  function wake() {
    if (!ui.sound || document.hidden || ctx?.state === 'running') return;
    try {
      ctx ??= new AudioContext();
    } catch (e) {
      failed(e);
      return;
    }
    const on = ctx;
    on.resume().catch(() => {}); // too early: the next click tries again
    if (here || coming) return;
    coming = true;
    import('./sound/live.ts')
      .then((m) => (here = m.live(on, world, ui)))
      .catch(failed)
      .finally(() => (coming = false));
  }
  for (const e of ['pointerup', 'click', 'keydown'] as const)
    addEventListener(e, wake, { capture: true, passive: true });
  function toggle() {
    setConfig({ sound: !ui.sound });
    say(
      ui.sound
        ? 'Sound on. Your browser makes it up from the map: it is not how the place really sounds.'
        : 'Sound off.',
    );
  }
  b.onclick = () => {
    toggle();
    b.blur();
  };
  onConfig((u) => {
    b.classList.toggle('cut', !u.sound);
    b.setAttribute('aria-pressed', String(u.sound));
    b.title = `Sound ${u.sound ? 'on' : 'off'} (V)`;
    here?.set(u);
    if (u.sound && !was) wake();
    was = u.sound;
  });
  return {
    toggle,
    step(dt: number) {
      const s = here;
      if (s && ui.sound)
        timed('sound', () => {
          s.step(dt);
        });
    },
    state: () => here?.state() ?? null, // for the tests
  };
}
