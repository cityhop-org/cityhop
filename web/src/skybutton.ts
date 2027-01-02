// The button for time and weather: a sign for what is on now, and the time beside it. Its panel is weatherpanel.ts.
import type { Weather } from './config.ts';
const CLOUD =
  'M7.500 15.500h9.300a3.700 3.700 0 0 0 .6-7.350A5.600 5.600 0 0 0 6.700 7.700a3.950 3.950 0 0 0 .8 7.800z';
// Drawn with a line, in a field of 24 by 24.
export const SIGNS: Record<Weather | 'night', string> = {
  clear:
    'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M18.700 5.300l-1.400 1.400M6.700 17.300l-1.400 1.400',
  night: 'M20 14.300A8.300 8.300 0 0 1 9.700 4A8.300 8.300 0 1 0 20 14.300z',
  cloudy: 'M7.500 18.500h9.300a3.700 3.700 0 0 0 .6-7.350A5.600 5.600 0 0 0 6.700 10.700a3.950 3.950 0 0 0 .8 7.800z',
  rain: `${CLOUD}M8.500 18.500l-1 2.500M12.500 18.500l-1 2.500M16.500 18.500l-1 2.500`,
  snow: 'M12 3v18M4.200 7.500l15.600 9M19.800 7.500l-15.600 9M9.800 4.300L12 6.500l2.200-2.200M9.800 19.700L12 17.500l2.200 2.200',
  fog: 'M5 7h10M18 7h1M3.500 11h3M10 11h10.500M4.500 15h11M19 15h1M8 19h9',
};
// Hours as a number, 13.25, as people say it: 1:15 pm.
export function clockWords(h: number) {
  const all = Math.round(h * 60) % 1440,
    hour = Math.floor(all / 60);
  return `${((hour + 11) % 12) + 1}:${String(all % 60).padStart(2, '0')} ${hour < 12 ? 'am' : 'pm'}`;
}
export const isNight = (h: number) => h < 6 || h >= 18;
// sun: the hour the sun of the game stands at, which in real time is another one.
export function showSky(button: HTMLElement, hour: number, weather: Weather, sun = hour) {
  const time = clockWords(hour);
  button.querySelector('path')?.setAttribute('d', SIGNS[weather === 'clear' && isNight(sun) ? 'night' : weather]);
  button.lastElementChild?.replaceChildren(time);
  button.setAttribute('aria-label', `Time and weather: ${time}, ${weather}`);
}
