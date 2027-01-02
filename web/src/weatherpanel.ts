// The panel for time and weather. Loaded with the first click on its button, and its styles with it.
import { rideOn } from './keys.ts';
import { ui, setConfig, onConfig, WEATHERS } from './config.ts';
import type { Weather } from './config.ts';
import type { Shown } from './sky.ts';
import { SIGNS, clockWords } from './skybutton.ts';
import type { there } from './there.ts';
const CSS = `
#weather{zoom:var(--k,1);position:fixed;z-index:2;left:calc(50% + min(270px,50vw - 372px));top:70px;transform:translateX(-100%);width:min(360px,calc(100vw - 24px));padding:0}#weather:not([hidden])~#compass{visibility:hidden}
#weather h2{padding:12px 44px 0 16px;font:600 13px/1.4 var(--ui);letter-spacing:0;text-transform:none;color:var(--muted);outline:0}#weather .x{width:40px;min-height:40px}
#weather .at{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:2px 16px 0}#weather output{font:600 26px/1.3 var(--data);letter-spacing:-.02em;font-variant-numeric:tabular-nums}#weather .at button{min-height:34px;padding:0 13px;letter-spacing:0;text-transform:none;font-size:13px}
#weather .day{padding:4px 16px 0}#weather input{display:block;height:34px;cursor:pointer;touch-action:none;background:linear-gradient(90deg,#1a2740 20%,#e39a68 26%,#9cc3e0 35%,#9cc3e0 65%,#e39a68 74%,#1a2740 80%) center/100% 6px no-repeat;border-radius:3px}#weather .hours{display:flex;justify-content:space-between;font-size:12px;line-height:1.3;color:var(--muted)}#weather .hours span:nth-child(2n+1){min-width:38px}#weather .hours span:last-child{text-align:right}#weather .hours span:nth-child(3){text-align:center}
#weather .kinds{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;padding:14px 16px 0}#weather .kinds button{display:grid;justify-items:center;gap:5px;min-height:58px;padding:9px 0 7px;border-color:var(--line);letter-spacing:0;text-transform:none;font-size:12.5px;line-height:1.2}#weather .kinds button:hover{border-color:var(--text)}#weather .kinds [aria-pressed=true]{background:var(--on);border-color:var(--on);color:var(--on-ink)}#weather svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
#weather .at [aria-pressed=true]{background:var(--on);border-color:var(--on);color:var(--on-ink)}#weather p{margin:0;padding:12px 16px 0;font-size:13px;line-height:1.45}#weather .src{padding:5px 16px 13px;font-size:12px;color:var(--muted)}#weather .src a{color:inherit}#weather .dusk{min-height:34px;margin:8px 16px 2px;padding:0 13px;letter-spacing:0;text-transform:none;font-size:13px}
@media(max-width:1090px){#weather{top:auto;bottom:70px;left:calc(50% - 20px);transform:translateX(-50%)}}
@media(max-width:700px){#weather{left:12px;right:12px;width:auto;transform:none}#weather:not([hidden])~:is(#fly,#foot,#corner){display:none}#weather .x{width:44px;min-height:44px}#weather .at button{min-height:40px;margin-right:0}#weather input{height:40px}}
`;
const el = <K extends keyof HTMLElementTagNameMap>(
  t: K,
  p: Partial<HTMLElementTagNameMap[K]> = {},
  ...k: (Node | string)[]
): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(t), p);
  e.append(...k);
  return e;
};
function sign(d: string) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
    p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', d);
  s.append(p);
  return s;
}
const NAMES: Record<Weather, string> = { clear: 'Clear', cloudy: 'Cloudy', rain: 'Rain', snow: 'Snow', fog: 'Fog' };
// What main.ts hands over. there: the real time and weather, once it is here.
export interface Clock {
  shown: () => Shown;
  show: (s: Shown) => void;
  traffic: () => string;
  there: () => ReturnType<typeof there> | null | undefined;
}
export function weatherPanel(button: HTMLElement, clock: Clock) {
  document.head.append(el('style', { textContent: CSS }));
  const time = el('output'),
    title = el('h2', { id: 'weathert', textContent: 'Time and weather', tabIndex: -1 }),
    said = el('p', { className: 'said' }),
    source = el('p', { className: 'src' }),
    again = el('button', {
      type: 'button',
      textContent: 'Time here now',
      title: 'The real time and weather there',
      onclick: () => {
        clock.there()?.press();
      },
    }),
    dusk = el('button', {
      type: 'button',
      className: 'dusk',
      textContent: 'See it at night',
      onclick: () => {
        clock.there()?.seeNight();
      },
    }),
    slider: HTMLInputElement = el('input', {
      type: 'range',
      min: '0',
      max: '23.75',
      step: '0.25',
      ariaLabel: 'Time of day',
      oninput: () => {
        const own = { hour: +slider.value, weather: clock.shown().weather };
        // From the first touch on it is theirs, so that the real time does not pull at the slider.
        if (ui.real) setConfig({ ...own, real: false });
        clock.show({ ...own, sun: own.hour });
        draw();
      },
      onchange: () => {
        setConfig({ hour: +slider.value });
      },
    }),
    kinds = WEATHERS.map((w): [Weather, HTMLElement] => [
      w,
      el(
        'button',
        {
          type: 'button',
          onclick: () => {
            setConfig({ hour: clock.shown().hour, weather: w, real: false });
          },
        },
        sign(SIGNS[w]),
        NAMES[w],
      ),
    ]),
    row = el('div', { className: 'kinds' }, ...kinds.map((k) => k[1]));
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Weather');
  const box = el(
    'aside',
    { id: 'weather', className: 'p', hidden: true },
    el('button', {
      type: 'button',
      className: 'x',
      textContent: '\u00d7',
      title: 'Close',
      ariaLabel: 'Close time and weather',
      onclick: () => {
        toggle(false);
      },
    }),
    title,
    el('div', { className: 'at' }, time, again),
    el(
      'div',
      { className: 'day' },
      slider,
      el(
        'div',
        { className: 'hours', ariaHidden: 'true' },
        ...['12 am', '6', 'noon', '6', '12'].map((t) => el('span', { textContent: t })),
      ),
    ),
    row,
    said,
    dusk,
    source,
  );
  box.setAttribute('aria-labelledby', 'weathert');
  document.getElementById('go')?.after(box);
  rideOn(box);
  // Escape closes it, and T closes what T opened.
  box.onkeydown = (e) => {
    if (e.key === 'Escape' || e.key.toLowerCase() === 't') {
      toggle(false);
      button.focus();
      e.stopPropagation();
    }
  };
  type Status = ReturnType<ReturnType<typeof there>['status']>;
  const OWN = 'Your own pick, not the weather there now.';
  function words(is: Status) {
    if (!is.real) return OWN;
    if (is.weather) return `Weather there now: ${is.weather}.`;
    return is.waiting
      ? 'Asking for the weather there.'
      : 'There is no weather report from there right now, so the sky is clear.';
  }
  // What the weather is there, and whose word that is. Theirs are the figures, the picture is ours: so it never looks as if they made it.
  function tellWeather() {
    const real = clock.there(),
      is = real?.status(),
      cars = clock.traffic();
    real?.onChange(draw);
    again.setAttribute('aria-pressed', String(!!is?.real));
    dusk.hidden = !is?.dark;
    said.replaceChildren(...(is?.dark ? [`${is.dark} `, el('br')] : []), is ? words(is) : OWN);
    const link = el('a', {
      href: 'https://www.weather.gov',
      target: '_blank',
      rel: 'noopener noreferrer',
      textContent: 'National Weather Service',
    });
    source.replaceChildren(
      ...(is?.real && is.weather ? ['Report: ', link, '. The picture of it is ours. '] : []),
      cars ? `${cars}.` : '',
    );
  }
  function draw() {
    if (box.hidden) return;
    const { hour, weather } = clock.shown(),
      words = clockWords(hour);
    time.textContent = words;
    slider.value = String(hour);
    slider.setAttribute('aria-valuetext', words);
    for (const [w, b] of kinds) b.setAttribute('aria-pressed', String(weather === w));
    tellWeather();
  }
  function toggle(open = box.hidden) {
    box.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) {
      draw();
      title.focus({ preventScroll: true });
    }
  }
  onConfig(draw);
  return { toggle };
}
