// The real time and the real weather at the place someone looks at. Comes after the first picture and changes what shows until they pick
// something by hand. The time needs nothing from outside: the county says its zone. The weather is asked from our own Worker, for the nearest
// corner of a grid of 0.1 degree and never for the spot itself, see worker/weather.ts.
import type { Shown } from './sky.ts';
import { ui, setConfig, onConfig, WEATHERS } from './config.ts';
import { now, onEnter } from './county.ts';
import { toLatLon } from './geo.ts';
import { $ } from './page.ts';
import { fields, isNumber, isString, maybe, oneOf, orNull } from './read.ts';
import type { Of } from './read.ts';
import { me } from './rider.ts';
import { say } from './share.ts';
import { clockWords } from './skybutton.ts';
import { hourIn, zoneOf } from './zones.ts';
const isReport = fields({
  kind: orNull(oneOf(...WEATHERS)),
  at: maybe(isString),
  station: maybe(isString),
  c: maybe(isNumber),
});
export type Report = Of<typeof isReport>;
const LOOK = 20e3, // ms between looks at the clock
  KEEP = 20 * 60e3, // ms until the weather is asked again
  FAR = 25e3, // metres to ride until it is asked for another place
  GLIDE = 1500; // ms from one light to the next
// Where the sun of the game has to stand. It rises at 6 and sets at 18, the real one does not: so the hours in between are made longer or
// shorter. 12 is when the real one is highest. Good to a few minutes.
export function sunHour(lat: number, lon: number, at: Date) {
  const rad = Math.PI / 180,
    day = (at.getTime() - Date.UTC(at.getUTCFullYear(), 0, 1)) / 864e5,
    b = ((2 * Math.PI) / 365) * (day - 80),
    tilt = 23.44 * rad * Math.sin(b),
    late = (9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b)) / 60,
    utc = at.getUTCHours() + at.getUTCMinutes() / 60,
    sinceNoon = ((((utc + lon / 15 + late - 12 + 12) % 24) + 24) % 24) - 12,
    cos = (Math.sin(-0.83 * rad) - Math.sin(lat * rad) * Math.sin(tilt)) / (Math.cos(lat * rad) * Math.cos(tilt)),
    half = Math.min(11.9, Math.max(0.1, Math.acos(Math.max(-1, Math.min(1, cos))) / rad / 15)),
    far = Math.abs(sinceNoon),
    step = far < half ? (far / half) * 6 : 6 + ((far - half) / (12 - half)) * 6;
  return 12 + Math.sign(sinceNoon) * step;
}
// After dusk and before dawn: what is left of the light then is the street's own.
export const isDark = (sun: number) => sun < 5.5 || sun > 18.5;
// The address of the question: one place for everybody within a few miles.
export const question = (lat: number, lon: number) => `us/weather/${lat.toFixed(1)},${lon.toFixed(1)}.json`;
// The report in one line. zone: of the place, so the time is that of the clocks there.
export function inWords(r: Report, zone: string, metric: boolean) {
  const { kind, at, c, station } = r,
    warm = c === undefined ? '' : `, ${metric ? `${Math.round(c)}\u00b0C` : `${Math.round(c * 1.8 + 32)}\u00b0F`}`,
    when = at ? clockWords(hourIn(zone, new Date(at))) : '';
  return `${kind ?? ''}${warm}${when && (station ? `, at ${when} in ${station}` : `, by the forecast for ${when}`)}`;
}
// What main.ts hands over: what is on the screen, and a way to change it.
export interface Screen {
  shown: () => Shown;
  show: (s: Shown) => void;
}
export function there({ shown, show }: Screen) {
  // Tests and pictures always have the same hour and clear weather. They ask for the real ones with ?real, in the
  // address the page was opened with: it is tidied up by now.
  let on = !navigator.webdriver || /[?&]real\b/.test(performance.getEntriesByType('navigation')[0]?.name ?? ''),
    night = false, // someone wants to see it dark
    told = false,
    failed = false, // then we do not ask again by ourselves
    asked: { x: number; y: number; at: number } | null = null,
    report: Report | null = null,
    glide = 0,
    tell = () => {
      // nobody has the panel open yet
    };
  const clock = () => {
    const at = new Date(),
      hour = hourIn(zoneOf(now.county), at),
      sun = sunHour(...toLatLon(me.x, me.y), at),
      dark = isDark(sun);
    return { hour, sun, held: dark && !night };
  };
  // Goes to another hour slowly, so that the light does not jump.
  function goTo(to: Shown) {
    const from = shown(),
      start = performance.now(),
      mine = ++glide,
      still = Math.abs(to.sun - from.sun) < 0.1 || matchMedia('(prefers-reduced-motion: reduce)').matches;
    const step = () => {
      if (mine !== glide || !ui.real) return;
      const k = still ? 1 : Math.min(1, (performance.now() - start) / GLIDE),
        mix = (a: number, b: number) => a + (b - a) * k * k * (3 - 2 * k);
      show(k === 1 ? to : { hour: mix(from.hour, to.hour), sun: mix(from.sun, to.sun), weather: to.weather });
      if (k < 1) requestAnimationFrame(step);
      else tell();
    };
    step();
  }
  function offer(hour: number) {
    if (told || $('said').classList.contains('on')) return;
    told = true;
    say(`It\u2019s ${clockWords(hour)} there. You see it by day.`, undefined, undefined, 12e3);
    const b = document.createElement('button');
    Object.assign(b, { type: 'button', textContent: 'See it at night', onclick: seeNight });
    $('said').append(b);
  }
  function look() {
    if (!on || !ui.real) return;
    const { hour, sun, held } = clock();
    goTo({ hour: held ? 13 : hour, sun: held ? 13 : sun, weather: report?.kind ?? 'clear' });
    if (held) offer(hour);
    void ask();
  }
  async function ask() {
    if (failed || (asked && performance.now() - asked.at < KEEP && Math.hypot(me.x - asked.x, me.y - asked.y) < FAR))
      return;
    asked = { x: me.x, y: me.y, at: performance.now() };
    const mine = asked;
    let answer: unknown = null;
    try {
      const r = await fetch(question(...toLatLon(me.x, me.y)), { signal: AbortSignal.timeout(8000) });
      answer = r.ok ? await r.json() : null;
    } catch {
      // no network, or too slow: the same as no answer
    }
    if (mine !== asked) return;
    report = isReport(answer) ? answer : null;
    failed = !report;
    if (report?.kind && !$('credit').textContent.includes('Weather:'))
      $('credit').append(' Weather: National Weather Service.');
    look();
    tell();
  }
  function seeNight() {
    night = true;
    $('said').classList.remove('on');
    look();
    tell();
  }
  look();
  setInterval(look, LOOK);
  onEnter(look);
  let was = ui.real;
  onConfig((u) => {
    if (u.real && !was) look();
    was = u.real;
  });
  return {
    onChange: (f: () => void) => (tell = f),
    seeNight,
    // Someone asks for it by hand: then it is the real hour, also at night.
    press() {
      on = night = true;
      failed = false;
      if (!ui.real) setConfig({ real: true });
      else look();
      tell();
    },
    // What the panel says.
    status() {
      const { hour, held } = clock(),
        real = on && ui.real;
      return {
        real,
        dark: real && held ? `It\u2019s ${clockWords(hour)} and dark there. You see it by day.` : '',
        weather: report?.kind ? inWords(report, zoneOf(now.county), ui.units !== 'mph') : '',
        waiting: !!asked && !report && !failed,
      };
    },
  };
}
