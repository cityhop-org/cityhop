// A trip by car in words. Only words, so it can be tested without a browser.
import type { Drive } from './drive.ts';
import type { Point } from './types.ts';
export interface Rush {
  name: string;
  usual: number;
  bad: number;
  when: string;
}
// What is known of one trip. undefined: still asking. null: it cannot be known here.
export interface Trip {
  drive: Drive | null | undefined;
  rush: Rush | null;
}
const HERE = 100; // metres
const minutes = (seconds: number) => Math.max(1, Math.round(seconds / 60));
// 19 min, 1 h 20
export function lasting(min: number) {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60),
    rest = min % 60;
  return rest ? `${h} h ${rest}` : `${h} h`;
}
// The same for two, as short as it goes: 21–29 min, 49–79 min, 1h40–2h05.
export function between(low: number, high: number) {
  const short = (min: number) => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`;
  if (low === high) return lasting(low);
  return high < 100 ? `${low}–${high} min` : `${short(low)}–${short(high)}`;
}
// big: what stands at the end of the row. more: below the name.
export function wordsOf({ drive, rush }: Trip): { big: string; more: string } {
  if (drive === undefined) return { big: '\u2026', more: '' };
  if (!drive) return { big: '\u2013', more: 'No road data here yet' };
  if (drive.seconds === undefined)
    return { big: '\u2013', more: drive.far ? 'Too far to work out here' : 'No way by road' };
  if (drive.metres < HERE) return { big: 'here', more: '' };
  const times = (n: number) => minutes(drive.seconds * n);
  return {
    big: lasting(times(1)),
    more: rush ? `Rush hour ${between(times(rush.usual), times(rush.bad))}` : '',
  };
}
export const ABOUT =
  'The quickest way on the streets of the map, without traffic and without looking for a parking space. Streets without a speed limit on the map get a usual one.';
export const aboutRush = ({ name, when }: Rush) =>
  `Rush hour is an average for all of ${name.replace(/, [A-Z]{2}$/, '')}, weekdays 6 to 9 and 4 to 7: a usual day, and a bad one. Federal Highway Administration, ${when}.`;
export const PRIVATE =
  'Your places stay in this browser. A click on a trip opens Google Maps with live traffic, which then learns both.';
// Live traffic is for Google Maps to say. The link needs no key, and nothing is sent before someone clicks it.
export function mapLink(from: Point, to: Point) {
  const at = (p: Point) => p.map((v) => v.toFixed(5)).join(',');
  return `https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', origin: at(from), destination: at(to), travelmode: 'driving' }).toString()}`;
}
