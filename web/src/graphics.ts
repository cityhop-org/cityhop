// The graphics setting: fetches what High and Ultra need when they are picked, and nothing before that. Normal is drawn by main.ts itself, and
// Low is what device.ts does for phones. When a higher one is too slow here, it offers once to go one step down.
import { ui, setConfig, onConfig } from './config.ts';
import { levelFor, light } from './device.ts';
import type { Level } from './device.ts';
import type * as Most from './fine/most/index.ts';
import type { Stage, fine } from './fine/index.ts';
import type { Look } from './fine/looks.ts';
import { frames, health } from './frames.ts';
import { offer, say } from './share.ts';
// Dots for each point of the screen on Normal, at most.
export const PIXELS = 1.75;
// Each with one sentence, for the window where they are picked.
const ALL: { id: Level; name: string; about: string }[] = [
  {
    id: 'low',
    name: 'Low',
    about: 'What this device can do: you see a little less far, so that its memory is enough.',
  },
  { id: 'normal', name: 'Normal', about: 'Starts fast and runs smoothly on almost every computer.' },
  {
    id: 'high',
    name: 'High',
    about: 'Shadows, reflections, a real sky and finer materials. Needs a strong computer.',
  },
  {
    id: 'ultra',
    name: 'Ultra',
    about: 'The same, sharper, and you see almost twice as far. Needs a very strong computer, and may be slow.',
  },
  {
    id: 'max',
    name: 'Max',
    about: 'Soft shadows, light that bounces, haze and real grass. Needs a strong graphics chip and may be slow.',
  },
];
// The ones this device has.
export const CHOICES = ALL.filter(({ id }) => levelFor(id, light) === id);
export const BELOW: Partial<Record<Level, Level>> = { max: 'ultra', ultra: 'high', high: 'normal' };
const nameOf = (id: Level) => ALL.find((l) => l.id === id)?.name ?? id;
// Whether a level has been slow for long enough to say so. typical: ms between two frames now, usual: on Normal, before. Some screens and
// batteries allow only 30 pictures a second, and then a lower level would not help.
export const SLOW = 22,
  LONG = 6; // looks in a row, one a second
export function watch(usual: number) {
  let n = 0;
  return (typical: number) => {
    n = typical > Math.max(SLOW, usual * 1.3) ? n + 1 : 0;
    return n >= LONG;
  };
}
// Ms between two frames, in the middle of the last second or two. health() looks back four seconds and more, and would still see what was before
// the last change.
const LAST = 60;
export function lately(f: Pick<typeof frames, 'gap' | 'at'> = frames) {
  const n = f.gap.length,
    last = Array.from({ length: LAST }, (_, i) => f.gap[(f.at - i + n) % n]).sort((a, b) => a - b);
  return last[LAST >> 1];
}
// Before it says so, High draws fewer dots, which nobody sees on a fine screen: a computer without a fan gets slower as it gets warm.
export const DOTS = [2, 1.75, 1.5];
const MISSED = 18.5, // ms between two frames: 60 a second was not held
  SOON = 3; // looks in a row
export function fewer(usual: number) {
  let n = 0;
  return (typical: number) => {
    n = typical > Math.max(MISSED, usual * 1.1) ? n + 1 : 0;
    if (n < SOON) return false;
    n = 0;
    return true;
  };
}
// Ultra needs less than Max, and a higher look comes with what the lower one has.
const ULTRA: readonly string[] = ['depth', 'seen', 'leaves'];
const parts = (look: Look) => {
  if (!look.extra.length) return null;
  return look.extra.every((e) => ULTRA.includes(e)) ? import('./fine/extra/index.ts') : import('./fine/most/index.ts');
};
export function graphics(stage: Stage) {
  const { R } = stage,
    told = new Set<Level>();
  let pose: Look | null = null;
  let now: ReturnType<typeof fine> | null = null,
    asked: Level | Look = 'normal',
    hidden = false,
    shot: ReturnType<(typeof Most)['picture']> | null = null,
    posing = false, // the ride stands still
    timer = 0;
  const standing = () => posing;
  function clear() {
    clearInterval(timer);
    now?.dispose();
    now = null;
    R.setPixelRatio(Math.min(devicePixelRatio, PIXELS));
  }
  // Looks once a second whether it is fast enough.
  function mind(level: Level, usual: number) {
    const slow = watch(usual),
      many = fewer(usual),
      below = BELOW[level];
    clearInterval(timer);
    const asks = !!below && !told.has(level) && !ui.patient;
    timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const typical = lately();
      if (level === 'high') {
        const ratio = R.getPixelRatio(),
          next = DOTS.find((d) => d < ratio);
        if (next) {
          if (many(typical)) R.setPixelRatio(next);
          return;
        }
      }
      if (!asks || !slow(typical)) return;
      clearInterval(timer);
      told.add(level);
      offer(`${nameOf(level)} graphics are slow here: ${Math.round(1000 / typical)} pictures a second.`, [
        [
          `Use ${nameOf(below)}`,
          () => {
            setConfig({ graphics: below });
          },
        ],
        [
          `Keep ${nameOf(level)}`,
          () => {
            setConfig({ patient: true });
          },
        ],
      ]);
    }, 1000);
  }
  async function bring(want: Level | Look) {
    if (want === asked) return;
    asked = want;
    const fresh = () => asked === want;
    if (want === 'normal' || want === 'low') {
      clear();
      return;
    }
    const usual = now ? 0 : health().typical,
      { fine, LOOKS } = await import('./fine/index.ts');
    if (!fresh()) return;
    const look = typeof want === 'string' ? LOOKS[want] : want;
    const extra = await parts(look);
    if (!fresh()) return;
    clear();
    const next = fine(stage, look, extra);
    try {
      await next.prepare();
    } catch (e) {
      next.dispose();
      throw e;
    }
    if (!fresh()) {
      next.dispose();
      return;
    }
    R.setPixelRatio(Math.min(devicePixelRatio * look.over, look.pixels));
    next.begin();
    now = next;
    if (typeof want === 'string') mind(want, usual);
  }
  // A look by itself is for tools/graphics.mjs, which tries its parts one by one.
  const go = (want: Level | Look) =>
    bring(want).catch((e: unknown) => {
      console.error(e);
      if (asked !== want) return;
      asked = 'normal';
      clear();
      say('The higher graphics did not come. Reload the page to try again.');
    });
  const follow = () => {
    if (!posing) void go(hidden ? 'normal' : levelFor(ui.graphics, light));
  };
  function drop() {
    shot?.dispose();
    shot = null;
  }
  onConfig(follow);
  return {
    // false when Normal has to draw it.
    draw() {
      if (!now) return false;
      if (shot) shot.step();
      else now.draw();
      return true;
    },
    go,
    posing: standing,
    // One picture as good as it can be, see most/picture.ts. It takes the highest look, whatever is picked, and goes back to that in ride().
    async shoot(rider: boolean) {
      posing = true;
      drop();
      stage.own.visible = rider;
      const [{ LOOKS }, { picture }] = await Promise.all([import('./fine/index.ts'), import('./fine/most/index.ts')]);
      pose ??= { ...LOOKS.max, pixels: 4, over: Math.max(1, 2 / devicePixelRatio) };
      await bring(pose);
      const city = now;
      if (city && standing())
        shot = picture(stage, (n) => {
          city.draw(n);
        });
    },
    // How far it is, from 0 to 1.
    taken: () => shot?.done ?? 0,
    keep(then: (b: Blob) => void) {
      shot?.show();
      R.domElement.toBlob((b) => {
        if (b) then(b);
      });
    },
    ride() {
      posing = false;
      drop();
      stage.own.visible = true;
      follow();
    },
    ready: () => now !== null,
    // The X-ray view has colours with a meaning, so they stay plain.
    hide(yes: boolean) {
      hidden = yes;
      follow();
    },
  };
}
