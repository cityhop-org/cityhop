// What tells the borders apart, in the city, on the small map, on the signs and beside the switches: a pattern first, and a colour.
import type { Kind } from './areas.ts';
export const COLOURS: Record<Kind, string> = {
  counties: '#5df0b4',
  districts: '#a8f7d5',
  highs: '#a8f7d5',
  uppers: '#d9fff0',
  middles: '#d9fff0',
  firsts: '#d9fff0',
  cities: '#ffffff',
  zips: '#c3f5e2',
};
// Lengths of ink and gap in pixels. A dot is ink without length, with round ends.
export const DASHES: Record<Kind, number[]> = {
  counties: [],
  districts: [11, 4, 3, 4],
  highs: [11, 4, 3, 4],
  uppers: [3, 4],
  middles: [3, 4],
  firsts: [3, 4],
  cities: [8, 5],
  zips: [0.1, 5],
};
const NS = 'http://www.w3.org/2000/svg';
// A piece of the line as a small picture.
export function sample(kind: Kind) {
  const svg = document.createElementNS(NS, 'svg'),
    line = document.createElementNS(NS, 'line');
  for (const [k, v] of [
    ['x1', '0'],
    ['x2', '100%'],
    ['y1', '2'],
    ['y2', '2'],
    ['stroke-dasharray', DASHES[kind].join(' ') || 'none'],
    ['stroke-linecap', kind === 'zips' ? 'round' : 'butt'],
  ])
    line.setAttribute(k, v);
  svg.append(line);
  return svg;
}
