// What can show over the homes, one at a time: its name, its colors and what a value says. Only words and numbers, no page and no drawing:
// home-lens.ts finds the value of each home, paint.ts colors it and filterpanel.ts offers the choice. About homes and places only. Nothing about
// who lives there may ever be one of these, nor a filter.
import type { Config, Show } from './config.ts';
import { AGES, money } from './filter.ts';
// From light to dark in one hue, which people who are color-blind can tell apart too. The lightest still stands out from a white wall.
const BLUES: [color: string, ink: string][] = [
  ['#84b9f3', '#0a0a0a'],
  ['#519ced', '#0a0a0a'],
  ['#2370cd', '#fff'],
  ['#15509f', '#fff'],
  ['#0a2c5c', '#fff'],
];
// For areas, where no color is more than another. Any two of them can be told apart, also by people who are color-blind.
export const AREAS: [color: string, ink: string][] = [
  ['#257de0', '#fff'],
  ['#f47230', '#0a0a0a'],
  ['#00b894', '#0a0a0a'],
  ['#a8306a', '#fff'],
];
export interface Step {
  color: string;
  ink: string;
  text: string;
}
export interface Scale {
  kind: 'scale';
  below: number[]; // where each step but the last ends
  steps: Step[];
}
export interface Lens {
  id: Show;
  name: string; // as a choice: "Year built"
  over: string; // above the legend, in a few words
  scale: Scale | null; // null: names of areas, or nothing
  guess: string; // why it is no exact fact about the home, '' when it is one
}
const scale = (below: number[], texts: string[]): Scale => ({
  kind: 'scale',
  below,
  steps: texts.map((text, i) => ({ color: BLUES[i][0], ink: BLUES[i][1], text })),
});
const MINUTES = scale([10, 20, 30, 45], ['Under 10 min', '10 to 19', '20 to 29', '30 to 44', '45 and more']);
const ZONE = 'Borders change and are drawn a little simpler. Ask the school before you decide';
export const LENSES: Lens[] = [
  { id: 'sold', name: 'Sold price and when', over: 'Sold', scale: null, guess: '' },
  {
    id: 'year',
    name: 'Year built',
    over: 'Year built',
    scale: scale([1940, 1970, 2000, 2015], ['Before 1940', '1940 to 1969', '1970 to 1999', '2000 to 2014', '2015 on']),
    guess: '',
  },
  {
    id: 'size',
    name: 'Size',
    over: 'Size in sq ft',
    scale: scale(
      [1000, 1500, 2200, 3200],
      ['Under 1,000', '1,000 to 1,499', '1,500 to 2,199', '2,200 to 3,199', '3,200 on'],
    ),
    guess: '',
  },
  {
    id: 'typical',
    name: 'Typical price of the area',
    over: 'Typical price, by zip code',
    scale: scale(
      [300, 500, 750, 1250],
      [`Under ${money(300)}`, '$300K to $499K', '$500K to $749K', '$750K to $1.2M', `${money(1250)} on`],
    ),
    guess: 'The middle of all homes in the zip code, not the price of this home',
  },
  { id: 'firsts', name: 'Elementary', over: 'Elementary school zone', scale: null, guess: ZONE },
  { id: 'middles', name: 'Middle', over: 'Middle school zone', scale: null, guess: ZONE },
  { id: 'uppers', name: 'High', over: 'High school zone', scale: null, guess: ZONE },
  { id: 'districts', name: 'School district', over: 'School district', scale: null, guess: ZONE },
  {
    id: 'work',
    name: 'Minutes to work',
    over: 'Minutes by car',
    scale: MINUTES,
    guess: 'By car on the streets of the map, without traffic, to within a minute or two',
  },
  {
    id: 'second',
    name: 'Minutes to your other place',
    over: 'Minutes by car',
    scale: MINUTES,
    guess: 'By car on the streets of the map, without traffic, to within a minute or two',
  },
  { id: 'none', name: 'Nothing', over: '', scale: null, guess: '' },
];
const byId = new Map(LENSES.map((l) => [l.id, l]));
export const lensOf = (id: Show): Lens => byId.get(id) ?? LENSES[0];
export const stepOf = ({ below }: Scale, v: number) => {
  const n = below.findIndex((b) => v < b);
  return n < 0 ? below.length : n;
};
// What shows now. Who switched the homes sold off before there was a choice still sees none.
export const showing = ({ show, listings }: Pick<Config, 'show' | 'listings'>): Show =>
  show === 'sold' && !listings ? 'none' : show;
// One of the four colors for each area, so that two beside each other never share one. near: whether two of them touch.
export function spread<A>(all: A[], near: (a: A, b: A) => boolean): Map<A, number> {
  const out = new Map<A, number>();
  for (const a of all) {
    const taken = [0, 0, 0, 0];
    for (const [b, n] of out) if (near(a, b)) taken[n]++;
    out.set(a, taken.indexOf(Math.min(...taken)));
  }
  return out;
}
export const SOLD_COLORS = AGES.map(([, color]) => color);
